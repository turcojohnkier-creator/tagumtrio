from datetime import datetime

from sqlalchemy import DateTime, Float, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.db import Base


class PayrollDeduction(Base):
    """Per-employee deductions HR types for one pay week: cash advance, loans
    and other. (SSS / PHIC / Pag-IBIG are company-wide — see settings_service.)
    Nothing here is computed. `week_start` is the pay
    week's Thursday ("YYYY-MM-DD") — pay weeks run Thursday through Wednesday.
    """

    __tablename__ = "payroll_deductions"
    __table_args__ = (UniqueConstraint("employee_id", "week_start", name="uq_payroll_deduction_employee_week"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    week_start: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    cash_advance: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    other: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    sss_loan: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    pagibig_loan: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
