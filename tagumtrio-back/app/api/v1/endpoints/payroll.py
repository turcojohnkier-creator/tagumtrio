from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.deps import get_current_user
from app.models.user import User
from app.schemas.payroll import InsurancePolicy, InsuranceUpdate, PayrollDeductionPublic, PayrollDeductionUpdate
from app.services.notification_service import create_notification, notify_role
from app.services.payroll_service import (
    list_payroll_deductions,
    list_payroll_payments,
    parse_week_start,
    save_payroll_deduction,
)
from app.services.settings_service import get_insurance_history, set_insurance

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/payroll", tags=["payroll"])


@router.get("/payments")
def get_payments(db: Session = Depends(get_db), current_user = Depends(get_current_user)):
    if current_user.role not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    return list_payroll_payments(db)


@router.get("/insurance", response_model=InsurancePolicy)
def get_insurance(db: Session = Depends(get_db), _current_user = Depends(get_current_user)) -> InsurancePolicy:
    """Company-wide SSS / PHIC / Pag-IBIG amounts (everyone can read them;
    employees need them for their payslip)."""
    return InsurancePolicy(history=get_insurance_history(db))


@router.put("/insurance", response_model=InsurancePolicy)
def put_insurance(payload: InsuranceUpdate, db: Session = Depends(get_db), current_user = Depends(get_current_user)) -> InsurancePolicy:
    """HR sets the SSS / PHIC / Pag-IBIG deducted from every employee's weekly
    payslip, from the pay week `effectiveFrom` on."""
    if current_user.role not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can change insurance deductions")
    try:
        effective_from = parse_week_start(payload.effectiveFrom)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    history = set_insurance(db, effective_from, payload.model_dump(), updated_by=current_user.id)

    # Already saved; a notification failure shouldn't undo that. payslip_released
    # also makes employees' open payslip pages reload.
    try:
        notify_role(
            db,
            "employee",
            "payslip_released",
            "Insurance deductions updated",
            f"SSS ₱{payload.sss:,.2f}, PhilHealth ₱{payload.phic:,.2f} and Pag-IBIG ₱{payload.pagibig:,.2f} "
            f"are now deducted from your weekly payslip, starting the pay week of {effective_from}.",
            "/app/portal/payslips",
            dedupe=True,
        )
    except Exception:
        db.rollback()
        logger.exception("Could not notify employees about the new insurance deductions")
    return InsurancePolicy(history=history)


@router.get("/deductions", response_model=list[PayrollDeductionPublic])
def get_deductions(
    db: Session = Depends(get_db),
    employee_id: int | None = Query(default=None, alias="employeeId"),
    week_start: str | None = Query(default=None, alias="weekStart"),
    current_user = Depends(get_current_user),
) -> list[PayrollDeductionPublic]:
    """Payslip deductions. Employees only ever get their own."""
    if current_user.role not in {"hr", "admin", "gm"}:
        employee_id = current_user.id
    if week_start:
        try:
            week_start = parse_week_start(week_start)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    return list_payroll_deductions(db, employee_id=employee_id, week_start=week_start)


@router.put("/deductions/{employee_id}/{week_start}", response_model=PayrollDeductionPublic)
def put_deduction(
    employee_id: int,
    week_start: str,
    payload: PayrollDeductionUpdate,
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user),
) -> PayrollDeductionPublic:
    """HR types one employee's cash advance / loans / other for one pay week."""
    if current_user.role not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can change payslip deductions")
    try:
        week_start = parse_week_start(week_start)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if db.get(User, employee_id) is None:
        raise HTTPException(status_code=404, detail="Employee not found")

    saved = save_payroll_deduction(db, employee_id, week_start, payload, updated_by=current_user.id)

    # The deductions are already saved; a notification failure shouldn't undo that.
    # payslip_released also makes the employee's open payslip page reload.
    try:
        create_notification(
            db,
            employee_id,
            "payslip_released",
            "Payslip deductions updated",
            f"HR updated the deductions on your payslip for the pay week starting {week_start}.",
            "/app/portal/payslips",
            dedupe=True,
        )
    except Exception:
        db.rollback()
        logger.exception("Could not notify employee %s about payslip deductions", employee_id)
    return saved
