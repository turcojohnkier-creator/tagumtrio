from __future__ import annotations

from datetime import date

from sqlalchemy.orm import Session
from app.models.payroll_deduction import PayrollDeduction
from app.models.payroll_payment import PayrollPayment
from app.schemas.payroll import PayrollDeductionPublic, PayrollDeductionUpdate, PayrollPaymentPublic

# Pay weeks run Thursday through Wednesday (Python: Monday = 0, Thursday = 3).
PAY_WEEK_START_WEEKDAY = 3

# Per-employee deduction lines (insurance is company-wide, in settings_service).
DEDUCTION_FIELDS = ("cash_advance", "other", "sss_loan", "pagibig_loan")


def list_payroll_payments(db: Session) -> list[PayrollPaymentPublic]:
    rows = db.query(PayrollPayment).order_by(PayrollPayment.created_at.desc()).all()
    return [PayrollPaymentPublic.model_validate(r, from_attributes=True) for r in rows]


def parse_week_start(value: str) -> str:
    """Return `value` if it's a "YYYY-MM-DD" Thursday (a pay week's first day)."""
    try:
        day = date.fromisoformat(str(value))
    except ValueError as exc:
        raise ValueError("The pay week must be a date like 2026-11-26.") from exc
    if day.weekday() != PAY_WEEK_START_WEEKDAY:
        raise ValueError("The pay week must start on a Thursday.")
    return day.isoformat()


def list_payroll_deductions(
    db: Session, employee_id: int | None = None, week_start: str | None = None
) -> list[PayrollDeductionPublic]:
    query = db.query(PayrollDeduction)
    if employee_id is not None:
        query = query.filter(PayrollDeduction.employee_id == employee_id)
    if week_start:
        query = query.filter(PayrollDeduction.week_start == week_start)
    rows = query.order_by(PayrollDeduction.week_start.desc(), PayrollDeduction.employee_id).all()
    return [PayrollDeductionPublic.model_validate(r, from_attributes=True) for r in rows]


def save_payroll_deduction(
    db: Session, employee_id: int, week_start: str, payload: PayrollDeductionUpdate, updated_by: int | None
) -> PayrollDeductionPublic:
    """Create or replace one employee's deductions for one pay week."""
    row = (
        db.query(PayrollDeduction)
        .filter(PayrollDeduction.employee_id == employee_id, PayrollDeduction.week_start == week_start)
        .first()
    )
    if row is None:
        row = PayrollDeduction(employee_id=employee_id, week_start=week_start)
    for field in DEDUCTION_FIELDS:
        setattr(row, field, round(float(getattr(payload, field) or 0), 2))
    note = (payload.note or "").strip()
    row.note = note or None
    row.updated_by = updated_by
    db.add(row)
    db.commit()
    db.refresh(row)
    return PayrollDeductionPublic.model_validate(row, from_attributes=True)

