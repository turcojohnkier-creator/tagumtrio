from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status as http_status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.deps import get_current_user
from app.models.user import User
from app.schemas.leave_request import (
    LeaveAllowanceUpdate,
    LeaveBalance,
    LeavePolicy,
    LeavePolicyUpdate,
    LeaveRequestApprove,
    LeaveRequestCreate,
    LeaveRequestPublic,
)
from app.services.leave_service import (
    MAX_DAYS_PER_REQUEST,
    LeaveRequestNotFound,
    approve_leave_request,
    create_leave_request,
    forward_leave_request,
    get_leave_balance,
    grant_leave_request,
    list_leave_requests,
    manila_month_key,
    reject_leave_request,
    set_leave_allowance,
)
from app.services.notification_service import notify_role
from app.services.settings_service import MONTHLY_LEAVE_DAYS, get_monthly_leave_days, set_setting

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/leave-requests", tags=["leave-requests"])


@router.get("", response_model=list[LeaveRequestPublic])
def get_leave_requests(
    db: Session = Depends(get_db),
    employee_id: int | None = Query(default=None, alias="employeeId"),
    status: str | None = Query(default=None),
    _current_user = Depends(get_current_user),
) -> list[LeaveRequestPublic]:
    current_user = _current_user
    if current_user.role == "employee":
        employee_id = current_user.id
    return list_leave_requests(db, employee_id=employee_id, status=status)


def _policy(db: Session) -> LeavePolicy:
    return LeavePolicy(monthlyLeaveDays=get_monthly_leave_days(db), maxDaysPerRequest=MAX_DAYS_PER_REQUEST)


@router.get("/policy", response_model=LeavePolicy)
def get_leave_policy(db: Session = Depends(get_db), _current_user=Depends(get_current_user)) -> LeavePolicy:
    """How many leave days each employee gets per month (everyone can read it)."""
    return _policy(db)


@router.put("/policy", response_model=LeavePolicy)
def update_leave_policy(payload: LeavePolicyUpdate, db: Session = Depends(get_db), current_user=Depends(get_current_user)) -> LeavePolicy:
    """HR sets the monthly leave allowance for all employees."""
    if current_user.role not in {"hr", "admin"}:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Only HR can change the leave allowance")
    previous = get_monthly_leave_days(db)
    set_setting(db, MONTHLY_LEAVE_DAYS, payload.monthly_leave_days, updated_by=current_user.id)
    days = payload.monthly_leave_days
    if days != previous:
        # The new number is already saved; a notification failure shouldn't undo that.
        try:
            notify_role(
                db,
                "employee",
                "leave_policy_updated",
                "Leave allowance updated",
                f"You now get {days} leave day{'' if days == 1 else 's'} per month.",
                "/app/portal/leaves",
            )
        except Exception:
            db.rollback()
            logger.exception("Could not notify employees about the new leave allowance")
    return _policy(db)


_MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"


@router.get("/balance", response_model=LeaveBalance)
def get_balance(
    db: Session = Depends(get_db),
    employee_id: int | None = Query(default=None, alias="employeeId"),
    month: str | None = Query(default=None, pattern=_MONTH_PATTERN),
    current_user=Depends(get_current_user),
) -> LeaveBalance:
    """One employee's leave days for a month (default: this month). Employees
    only ever get their own."""
    if current_user.role == "employee" or employee_id is None:
        employee_id = current_user.id
    return get_leave_balance(db, employee_id, month or manila_month_key())


@router.put("/allowances/{employee_id}/{month}", response_model=LeaveBalance)
def put_allowance(
    employee_id: int,
    payload: LeaveAllowanceUpdate,
    month: str = Path(..., pattern=_MONTH_PATTERN),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
) -> LeaveBalance:
    """HR sets one employee's leave days for a whole month (null = company default)."""
    if current_user.role not in {"hr", "admin"}:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Only HR can change an employee's leave days")
    employee = db.get(User, employee_id)
    if employee is None or str(employee.role or "").lower() != "employee":
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail="Employee not found")
    return set_leave_allowance(db, employee_id, month, payload.days, updated_by=current_user.id)


@router.post("", response_model=LeaveRequestPublic)
def post_leave_request(payload: LeaveRequestCreate, db: Session = Depends(get_db), current_user = Depends(get_current_user)) -> LeaveRequestPublic:
    if current_user.role not in {"employee", "hr", "admin"}:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
    try:
        return create_leave_request(db, payload)
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


# Leave goes Employee -> HR -> GM -> HR. Each step is done by one role, and the
# signed-in user is recorded as the one who did it.
def _decide(decide, allowed_roles: set[str], request_id: str, payload: LeaveRequestApprove, db: Session, current_user) -> LeaveRequestPublic:
    if current_user.role not in allowed_roles:
        raise HTTPException(status_code=http_status.HTTP_403_FORBIDDEN, detail="You can't do this step of a leave request")
    try:
        return decide(db, request_id, current_user, note=payload.note)
    except LeaveRequestNotFound as exc:
        raise HTTPException(status_code=http_status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=http_status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.patch("/{request_id}/forward", response_model=LeaveRequestPublic)
def forward_leave_request_endpoint(request_id: str, payload: LeaveRequestApprove, db: Session = Depends(get_db), current_user = Depends(get_current_user)) -> LeaveRequestPublic:
    """HR checked the request and passes it to the GM."""
    return _decide(forward_leave_request, {"hr"}, request_id, payload, db, current_user)


@router.patch("/{request_id}/approve", response_model=LeaveRequestPublic)
def approve_leave_request_endpoint(request_id: str, payload: LeaveRequestApprove, db: Session = Depends(get_db), current_user = Depends(get_current_user)) -> LeaveRequestPublic:
    """The GM approves a request HR forwarded."""
    return _decide(approve_leave_request, {"gm"}, request_id, payload, db, current_user)


@router.patch("/{request_id}/grant", response_model=LeaveRequestPublic)
def grant_leave_request_endpoint(request_id: str, payload: LeaveRequestApprove, db: Session = Depends(get_db), current_user = Depends(get_current_user)) -> LeaveRequestPublic:
    """HR grants the leave the GM approved, which tells the employee."""
    return _decide(grant_leave_request, {"hr"}, request_id, payload, db, current_user)


@router.patch("/{request_id}/reject", response_model=LeaveRequestPublic)
def reject_leave_request_endpoint(request_id: str, payload: LeaveRequestApprove, db: Session = Depends(get_db), current_user = Depends(get_current_user)) -> LeaveRequestPublic:
    """HR rejects at its first check; the GM rejects a forwarded request."""
    return _decide(reject_leave_request, {"hr", "gm"}, request_id, payload, db, current_user)
