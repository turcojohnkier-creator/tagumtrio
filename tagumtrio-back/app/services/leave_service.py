from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import logging
import uuid

from sqlalchemy.orm import Session

from app.models.leave_allowance import LeaveAllowance
from app.models.leave_request import LeaveRequest
from app.schemas.leave_request import LeaveBalance, LeaveRequestCreate, LeaveRequestPublic
from app.services.notification_service import create_notification, notify_role
from app.services.settings_service import get_monthly_leave_days

logger = logging.getLogger(__name__)

# A leave request goes Employee -> HR -> GM -> HR -> Employee:
#   pending_hr  : filed, HR checks it (forward to GM, or reject)
#   pending_gm  : HR forwarded it, the GM approves or rejects
#   gm_approved : the GM approved, HR grants the leave to the employee
#   approved    : granted (final)
#   rejected    : rejected by HR or the GM, the reason is in `note`
PENDING_HR = "pending_hr"
PENDING_GM = "pending_gm"
GM_APPROVED = "gm_approved"
APPROVED = "approved"
REJECTED = "rejected"

_STATUS_WORDS = {
    PENDING_HR: "still with HR",
    PENDING_GM: "already with the GM",
    GM_APPROVED: "already approved by the GM",
    APPROVED: "already granted",
    REJECTED: "already rejected",
}


def _to_public(row: LeaveRequest) -> LeaveRequestPublic:
    # Convert to a plain dict to avoid attribute/alias mismatches in Pydantic.
    return LeaveRequestPublic.model_validate({
        "id": row.id,
        "employeeId": row.employee_id,
        "employeeName": row.employee_name,
        "leaveType": row.leave_type,
        "startDate": row.start_date,
        "endDate": row.end_date,
        "reason": row.reason,
        "status": PENDING_HR if row.status == "pending" else row.status,
        "requestedAt": row.requested_at,
        "approvedBy": row.approved_by,
        "approvedAt": row.approved_at,
        "note": row.note,
        "history": list(row.history or []),
    })


def list_leave_requests(db: Session, employee_id: int | None = None, status: str | None = None) -> list[LeaveRequestPublic]:
    query = db.query(LeaveRequest)
    if employee_id is not None:
        query = query.filter(LeaveRequest.employee_id == employee_id)
    if status:
        query = query.filter(LeaveRequest.status == status)
    rows = query.order_by(LeaveRequest.requested_at.desc()).all()
    return [_to_public(row) for row in rows]


# Each leave day uses one "attempt". HR sets how many a month (see
# settings_service.get_monthly_leave_days, default 2), and one request covers
# at most 2 consecutive days.
MAX_DAYS_PER_REQUEST = 2


def _parse_day(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def leave_days(start_date: str | None, end_date: str | None) -> int:
    """Calendar days a request covers (inclusive). Missing/odd dates count as 1."""
    start = _parse_day(start_date)
    end = _parse_day(end_date) or start
    if start is None or end is None or end < start:
        return 1
    return (end - start).days + 1


# The company runs on Philippine time (UTC+8, no DST).
MANILA = timezone(timedelta(hours=8))


def _start_of_manila_month(now: datetime) -> datetime:
    """Midnight on the 1st of the current month in Philippine time, so the
    monthly allowance resets at 12:00 AM PHT rather than 8:00 AM (UTC midnight)."""
    local = now.astimezone(MANILA)
    return local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def manila_month_key(now: datetime | None = None) -> str:
    """The current month in Philippine time, as "YYYY-MM"."""
    return _start_of_manila_month(now or datetime.now(timezone.utc)).strftime("%Y-%m")


def _month_bounds(month: str) -> tuple[datetime, datetime]:
    """[start, end) of a "YYYY-MM" month in Philippine time."""
    year, mon = (int(part) for part in month.split("-"))
    start = datetime(year, mon, 1, tzinfo=MANILA)
    end = datetime(year + (mon == 12), 1 if mon == 12 else mon + 1, 1, tzinfo=MANILA)
    return start, end


def get_allowance_for(db: Session, employee_id: int, month: str) -> tuple[int, bool]:
    """(leave days the employee gets that month, whether HR set it for them).
    Without HR's own number for that month it's the company-wide allowance."""
    row = (
        db.query(LeaveAllowance)
        .filter(LeaveAllowance.employee_id == int(employee_id), LeaveAllowance.month == month)
        .first()
    )
    if row is not None:
        return max(0, int(row.days)), True
    return get_monthly_leave_days(db), False


def used_leave_days(db: Session, employee_id: int, month: str) -> int:
    """Days held by requests filed in that month. Days are held from the moment
    a request is filed (at every review step); a rejection gives them back."""
    start, end = _month_bounds(month)
    rows = (
        db.query(LeaveRequest)
        .filter(
            LeaveRequest.employee_id == int(employee_id),
            LeaveRequest.requested_at >= start,
            LeaveRequest.requested_at < end,
            LeaveRequest.status != REJECTED,
        )
        .all()
    )
    return sum(leave_days(row.start_date, row.end_date) for row in rows)


def get_leave_balance(db: Session, employee_id: int, month: str) -> LeaveBalance:
    days, is_custom = get_allowance_for(db, employee_id, month)
    used = used_leave_days(db, employee_id, month)
    return LeaveBalance(
        employeeId=int(employee_id),
        month=month,
        monthlyLeaveDays=days,
        defaultDays=get_monthly_leave_days(db),
        isCustom=is_custom,
        usedDays=used,
        remainingDays=max(0, days - used),
    )


def set_leave_allowance(db: Session, employee_id: int, month: str, days: int | None, updated_by: int | None = None) -> LeaveBalance:
    """HR sets the employee's leave days for one month. None puts them back on
    the company-wide allowance."""
    row = (
        db.query(LeaveAllowance)
        .filter(LeaveAllowance.employee_id == int(employee_id), LeaveAllowance.month == month)
        .first()
    )
    if days is None:
        if row is not None:
            db.delete(row)
    else:
        if row is None:
            row = LeaveAllowance(employee_id=int(employee_id), month=month)
        row.days = int(days)
        row.updated_by = updated_by
        db.add(row)
    db.commit()

    balance = get_leave_balance(db, employee_id, month)
    # The number is already saved; a notification failure shouldn't undo that.
    try:
        count = balance.monthly_leave_days
        month_name = _month_bounds(month)[0].strftime("%B %Y")
        create_notification(
            db,
            int(employee_id),
            "leave_allowance_updated",
            "Leave days updated",
            f"HR set your leave days for {month_name} to {count} day{'' if count == 1 else 's'}.",
            "/app/portal/leaves",
        )
    except Exception:
        db.rollback()
        logger.exception("Could not notify employee %s about their leave days", employee_id)
    return balance


def _format_range(record: LeaveRequest) -> str:
    start = _parse_day(record.start_date)
    end = _parse_day(record.end_date) or start
    if start is None:
        return ""
    if end is None or end == start:
        return f" on {start.strftime('%b %d')}"
    return f" from {start.strftime('%b %d')} to {end.strftime('%b %d')}"


def create_leave_request(db: Session, payload: LeaveRequestCreate) -> LeaveRequestPublic:
    now = datetime.now(timezone.utc)

    start = _parse_day(payload.start_date)
    if start is None:
        raise ValueError("Please choose the first day of your leave.")
    # A one-day leave may leave the end date empty.
    end = _parse_day(payload.end_date) or start
    if end < start:
        raise ValueError("The last day of leave can't be before the first day.")
    requested_days = (end - start).days + 1
    if requested_days > MAX_DAYS_PER_REQUEST:
        raise ValueError(f"A leave request can cover at most {MAX_DAYS_PER_REQUEST} consecutive days.")

    # The employee's allowance this month: HR's number for them, or the
    # company-wide one. Requests filed this month count against it.
    month = manila_month_key(now)
    monthly_days, _ = get_allowance_for(db, int(payload.employee_id), month)
    if monthly_days <= 0:
        raise ValueError("Leave requests are currently not available this month.")
    used_days = used_leave_days(db, int(payload.employee_id), month)
    remaining = monthly_days - used_days
    if remaining <= 0:
        raise ValueError(f"You've used all {monthly_days} leave day{'' if monthly_days == 1 else 's'} for this month.")
    if requested_days > remaining:
        raise ValueError(f"You only have {remaining} leave day left this month. Choose a single day.")

    record = LeaveRequest(
        id=_make_record_id("LEAVE"),
        employee_id=int(payload.employee_id),
        employee_name=payload.employee_name,
        leave_type=payload.leave_type,
        start_date=start.isoformat(),
        end_date=end.isoformat(),
        reason=payload.reason,
        status=PENDING_HR,
        requested_at=now,
        history=[{
            "step": "filed",
            "byRole": "employee",
            "byId": int(payload.employee_id),
            "byName": payload.employee_name,
            "at": now.isoformat(),
            "note": None,
        }],
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    # HR checks every request first, then passes it to the GM.
    notify_role(
        db,
        "hr",
        "leave_request_new",
        "New leave request",
        f"{record.employee_name} requested {record.leave_type} leave{_format_range(record)}.",
        "/app/requests",
    )
    return _to_public(record)


class LeaveRequestNotFound(ValueError):
    pass


def _get_in_status(db: Session, request_id: str, *allowed: str) -> LeaveRequest:
    """Load a request that is at one of the expected steps. Each step can only
    happen once and in order, so anything else is refused."""
    record = db.get(LeaveRequest, request_id)
    if record is None:
        raise LeaveRequestNotFound("Leave request not found.")
    current = PENDING_HR if record.status == "pending" else record.status
    if current not in allowed:
        raise ValueError(f"This leave request is {_STATUS_WORDS.get(current, current)}.")
    return record


def _advance(db: Session, record: LeaveRequest, status: str, step: str, actor, note: str | None) -> None:
    now = datetime.now(timezone.utc)
    record.status = status
    record.history = list(record.history or []) + [{
        "step": step,
        "byRole": actor.role,
        "byId": actor.id,
        "byName": actor.name,
        "at": now.isoformat(),
        "note": note,
    }]
    db.add(record)
    db.commit()
    db.refresh(record)


def forward_leave_request(db: Session, request_id: str, actor, note: str | None = None) -> LeaveRequestPublic:
    """HR checked the request and passes it to the GM."""
    record = _get_in_status(db, request_id, PENDING_HR)
    _advance(db, record, PENDING_GM, "forwarded", actor, note)
    notify_role(
        db,
        "gm",
        "leave_request_forwarded",
        "Leave request for approval",
        f"HR forwarded {record.employee_name}'s {record.leave_type} leave{_format_range(record)}.",
        "/app/requests",
    )
    return _to_public(record)


def approve_leave_request(db: Session, request_id: str, actor, note: str | None = None) -> LeaveRequestPublic:
    """The GM approved. HR still has to grant the leave to the employee."""
    record = _get_in_status(db, request_id, PENDING_GM)
    record.approved_by = actor.id
    record.approved_at = datetime.now(timezone.utc)
    _advance(db, record, GM_APPROVED, "gm_approved", actor, note)
    notify_role(
        db,
        "hr",
        "leave_request_gm_approved",
        "GM approved a leave request",
        f"The GM approved {record.employee_name}'s {record.leave_type} leave. Grant it to the employee.",
        "/app/requests",
    )
    return _to_public(record)


def grant_leave_request(db: Session, request_id: str, actor, note: str | None = None) -> LeaveRequestPublic:
    """HR gives the employee permission for the leave the GM approved."""
    record = _get_in_status(db, request_id, GM_APPROVED)
    _advance(db, record, APPROVED, "granted", actor, note)
    create_notification(
        db,
        record.employee_id,
        "leave_request_status",
        "Leave request approved",
        f"Your {record.leave_type} leave{_format_range(record)} was approved.",
        "/app/portal/leaves",
    )
    return _to_public(record)


def reject_leave_request(db: Session, request_id: str, actor, note: str | None = None) -> LeaveRequestPublic:
    """HR rejects at the first check; the GM rejects a forwarded request.
    Either way the employee is told right away and gets the days back."""
    stage = PENDING_GM if actor.role == "gm" else PENDING_HR
    record = _get_in_status(db, request_id, stage)
    record.note = note
    if actor.role == "gm":
        record.approved_by = actor.id
        record.approved_at = datetime.now(timezone.utc)
    _advance(db, record, REJECTED, "rejected", actor, note)

    who = "the GM" if actor.role == "gm" else "HR"
    create_notification(
        db,
        record.employee_id,
        "leave_request_status",
        "Leave request rejected",
        f"Your {record.leave_type} leave request was rejected by {who}.",
        "/app/portal/leaves",
    )
    if actor.role == "gm":
        notify_role(
            db,
            "hr",
            "leave_request_gm_rejected",
            "GM rejected a leave request",
            f"The GM rejected {record.employee_name}'s {record.leave_type} leave. The employee has been told.",
            "/app/requests",
        )
    return _to_public(record)


def _make_record_id(prefix: str) -> str:
    token = uuid.uuid4().hex[:10].upper()
    return f"{prefix}-{token}"
