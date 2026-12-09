from datetime import datetime

from sqlalchemy import DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from app.db import Base


class LeaveAllowance(Base):
    """HR's leave allowance for one employee for one month ("YYYY-MM", Manila
    time). Without a row the employee gets the company-wide number from
    settings_service.get_monthly_leave_days."""

    __tablename__ = "leave_allowances"
    __table_args__ = (UniqueConstraint("employee_id", "month", name="uq_leave_allowance_employee_month"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    employee_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    month: Mapped[str] = mapped_column(String(7), nullable=False, index=True)
    days: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_by: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
