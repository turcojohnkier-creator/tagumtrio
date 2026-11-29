from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models.app_setting import AppSetting

# GM switch: when False, attendance ignores the time in / time out windows
# (demo mode) and stays open all day.
ATTENDANCE_SCHEDULE_ENABLED = "attendance_schedule_enabled"

# HR setting: how many leave days each employee gets per month.
MONTHLY_LEAVE_DAYS = "monthly_leave_days"
DEFAULT_MONTHLY_LEAVE_DAYS = 2
MAX_MONTHLY_LEAVE_DAYS = 31


# HR setting: company-wide SSS / PHIC / Pag-IBIG amounts deducted from every
# weekly payslip. Stored as versions [{effectiveFrom, sss, phic, pagibig}] so a
# change only affects pay weeks from its effectiveFrom on, never older slips.
INSURANCE_DEDUCTIONS = "insurance_deductions"
INSURANCE_FIELDS = ("sss", "phic", "pagibig")


def get_setting(db: Session, key: str, default: Any = None) -> Any:
    row = db.get(AppSetting, key)
    return default if row is None or row.value is None else row.value


def set_setting(db: Session, key: str, value: Any, updated_by: int | None = None) -> Any:
    row = db.get(AppSetting, key)
    if row is None:
        row = AppSetting(key=key)
    row.value = value
    row.updated_by = updated_by
    db.add(row)
    db.commit()
    return value


def is_attendance_schedule_enabled(db: Session) -> bool:
    return bool(get_setting(db, ATTENDANCE_SCHEDULE_ENABLED, True))


def get_monthly_leave_days(db: Session) -> int:
    value = get_setting(db, MONTHLY_LEAVE_DAYS, DEFAULT_MONTHLY_LEAVE_DAYS)
    try:
        days = int(value)
    except (TypeError, ValueError):
        return DEFAULT_MONTHLY_LEAVE_DAYS
    return max(0, min(MAX_MONTHLY_LEAVE_DAYS, days))


def get_insurance_history(db: Session) -> list[dict]:
    value = get_setting(db, INSURANCE_DEDUCTIONS, [])
    history = []
    for item in value if isinstance(value, list) else []:
        if not isinstance(item, dict) or not item.get("effectiveFrom"):
            continue
        version = {"effectiveFrom": str(item["effectiveFrom"])}
        for field in INSURANCE_FIELDS:
            try:
                version[field] = max(0.0, float(item.get(field) or 0))
            except (TypeError, ValueError):
                version[field] = 0.0
        history.append(version)
    return sorted(history, key=lambda item: item["effectiveFrom"])


def set_insurance(db: Session, effective_from: str, amounts: dict, updated_by: int | None = None) -> list[dict]:
    """Save the amounts that apply from `effective_from` (replacing any version
    that starts that same week). Later versions keep applying from their own week."""
    version = {"effectiveFrom": effective_from}
    for field in INSURANCE_FIELDS:
        version[field] = round(float(amounts.get(field) or 0), 2)
    history = [item for item in get_insurance_history(db) if item["effectiveFrom"] != effective_from]
    history.append(version)
    history.sort(key=lambda item: item["effectiveFrom"])
    set_setting(db, INSURANCE_DEDUCTIONS, history, updated_by=updated_by)
    return history
