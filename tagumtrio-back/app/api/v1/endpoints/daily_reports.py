from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status as http_status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.deps import get_current_user
from app.models.daily_report import DailyReport
from app.models.report_photo import ReportPhoto
from app.services.report_photos import decode_data_url, find_photo
from app.schemas.daily_report import DailyReportCreate, DailyReportPublic, DailyReportResubmit, DailyReportReturn, DailyReportUpdate
from app.services.daily_report_service import (
    GM_SUBMITTABLE_FROM,
    HISTORY_ROLES,
    PRODUCTION_VISIBLE_STATUSES,
    RETURN_RULES,
    approve_daily_report,
    for_viewer,
    return_daily_report,
    create_daily_report,
    list_daily_reports,
    list_daily_reports_for_employee,
    list_report_history,
    mark_viewed_by_production,
    resubmit_daily_report,
    update_daily_report,
)

router = APIRouter(prefix="/daily-reports", tags=["daily-reports"])

VERIFICATION_STATUSES = {"leadman_verified", "rejected"}
PRODUCTION_INCHARGE_STATUSES = {"compiled", "gm_submitted"}


@router.post("", response_model=DailyReportPublic)
def post_daily_report(payload: DailyReportCreate, db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    # any authenticated leadman/production/hr can submit
    if current_user.role not in {"leadman", "production_incharge", "hr", "admin", "gm"}:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return for_viewer(create_daily_report(db, payload, current_user), current_user)


@router.get("", response_model=list[DailyReportPublic])
def get_daily_reports(
    department: str | None = Query(default=None),
    report_date: str | None = Query(default=None, alias="reportDate"),
    target_department: str | None = Query(default=None, alias="targetDepartment"),
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user),
):
    # Production in-charge only ever sees reports the next leadman has verified;
    # ones still waiting for (or rejected at) that step stay out of their UI.
    if current_user.role == "production_incharge":
        return for_viewer(list_daily_reports(
            db,
            department=department,
            report_date=report_date,
            target_department=target_department,
            statuses=PRODUCTION_VISIBLE_STATUSES,
        ), current_user)

    # hr/admin/gm list all; leadman constrained by department(s)
    if current_user.role in {"hr", "admin", "gm"}:
        return for_viewer(list_daily_reports(db, department=department, report_date=report_date, target_department=target_department), current_user)

    if current_user.role == 'leadman':
        allowed_departments = [d for d in (current_user.departments or []) if d] or ([current_user.department] if current_user.department else [])

        # Incoming-for-verification queue: reports targeting one of this leadman's departments.
        if target_department:
            if target_department not in allowed_departments:
                raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
            return list_daily_reports(db, report_date=report_date, target_department=target_department)

        if department and department in allowed_departments:
            return list_daily_reports(db, department=department, report_date=report_date)
        if len(allowed_departments) == 1:
            return list_daily_reports(db, department=allowed_departments[0], report_date=report_date)
        return list_daily_reports(db, department=allowed_departments, report_date=report_date)

    if current_user.role == 'employee':
        return for_viewer(list_daily_reports_for_employee(db, current_user.id), current_user)

    raise HTTPException(status_code=403, detail="Insufficient permissions")


@router.get("/history", response_model=list[DailyReportPublic])
def get_report_history(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user),
):
    # Each role sees the reports it personally took part in (see list_report_history).
    if current_user.role not in HISTORY_ROLES:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    return for_viewer(list_report_history(db, current_user, limit=limit), current_user)


@router.patch("/{report_id}", response_model=DailyReportPublic)
def patch_daily_report(report_id: str, payload: DailyReportUpdate, db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    allowed_roles = {"leadman", "production_incharge", "hr", "admin", "gm"}
    if current_user.role not in allowed_roles:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")

    if payload.status in VERIFICATION_STATUSES:
        record = db.query(DailyReport).filter(DailyReport.id == report_id).first()
        if record is None:
            raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="Daily report not found")
        allowed_departments = current_user.departments or ([current_user.department] if current_user.department else [])
        if current_user.role != "leadman" or record.target_department not in allowed_departments:
            raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Only the target department's leadman can verify or reject this report")
        # New reports from a leadman who also runs the next department skip this
        # step (see _route_new_submission). This guard covers ones that were
        # already queued before that: rejecting back to themselves makes no sense.
        if payload.status == "rejected" and record.submitted_by is not None and record.submitted_by == current_user.id:
            raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="You can't reject a report you submitted yourself. Verify it instead.")

    if payload.status in PRODUCTION_INCHARGE_STATUSES and current_user.role != "production_incharge":
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Only production in-charge can advance a report to this stage")

    if payload.status == "gm_submitted":
        record = db.query(DailyReport).filter(DailyReport.id == report_id).first()
        if record is None:
            raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="Daily report not found")
        # Sent up for the first time (compiled) or resent after a GM return.
        if record.status not in GM_SUBMITTABLE_FROM:
            raise HTTPException(status_code=http_status.HTTP_400_BAD_REQUEST, detail="Only compiled or GM-returned reports can be sent to the GM")

    try:
        return for_viewer(update_daily_report(db, report_id, payload, actor_id=current_user.id, actor_name=current_user.name), current_user)
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch("/{report_id}/resubmit", response_model=DailyReportPublic)
def patch_resubmit_daily_report(report_id: str, payload: DailyReportResubmit, db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    if current_user.role != "leadman":
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    try:
        return for_viewer(resubmit_daily_report(db, report_id, payload, current_user), current_user)
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.patch("/{report_id}/return", response_model=DailyReportPublic)
def patch_return_daily_report(report_id: str, payload: DailyReportReturn, db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    # GM returns to production in-charge; production in-charge returns to the leadman.
    if current_user.role not in RETURN_RULES:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Only the GM or production in-charge can return a report")
    try:
        return for_viewer(return_daily_report(db, report_id, payload.reason, current_user), current_user)
    except LookupError as exc:
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.patch("/{report_id}/viewed", response_model=DailyReportPublic)
def patch_viewed_daily_report(report_id: str, db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    # Production in-charge opened the report: "Ready to view" -> "Verified".
    if current_user.role != "production_incharge":
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    try:
        return for_viewer(mark_viewed_by_production(db, report_id, current_user), current_user)
    except LookupError as exc:
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch("/{report_id}/approve", response_model=DailyReportPublic)
def patch_approve_daily_report(report_id: str, db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    if current_user.role != "gm":
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    try:
        return for_viewer(approve_daily_report(db, report_id, current_user.id), current_user)
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


# Public on purpose, like the avatar endpoint: <img> can't send the bearer
# token. The URL can't be guessed: it needs the report id plus a 128-bit
# content hash, and only ever appears inside an authenticated report response.
@router.get("/{report_id}/photos/{photo_hash}")
def get_report_photo(report_id: str, photo_hash: str, db: Session = Depends(get_db)):
    wanted = photo_hash.lower()
    photo = db.get(ReportPhoto, wanted)
    if photo is not None:
        mime, data = photo.mime, photo.data
    else:
        # Report saved before photos had their own table and not converted yet.
        record = db.query(DailyReport).filter(DailyReport.id == report_id).first()
        data_url = find_photo(record.entries if record else None, wanted)
        decoded = decode_data_url(data_url) if data_url else None
        if decoded is None:
            raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="Photo not found.")
        mime, data = decoded
    return Response(content=data, media_type=mime,
                    headers={"Cache-Control": "public, max-age=31536000, immutable"})
