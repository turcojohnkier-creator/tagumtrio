from datetime import datetime
from pydantic import BaseModel, Field


class LeaveRequestCreate(BaseModel):
    employee_id: int = Field(..., alias="employeeId")
    employee_name: str = Field(..., alias="employeeName")
    leave_type: str = Field(..., alias="leaveType")
    start_date: str | None = Field(default=None, alias="startDate")
    end_date: str | None = Field(default=None, alias="endDate")
    reason: str | None = None


class LeaveRequestApprove(BaseModel):
    note: str | None = None


class LeaveRequestPublic(BaseModel):
    id: str
    employee_id: int = Field(..., alias="employeeId")
    employee_name: str = Field(..., alias="employeeName")
    leave_type: str = Field(..., alias="leaveType")
    start_date: str | None = Field(default=None, alias="startDate")
    end_date: str | None = Field(default=None, alias="endDate")
    reason: str | None = None
    status: str
    requested_at: datetime = Field(..., alias="requestedAt")
    approved_by: int | None = Field(default=None, alias="approvedBy")
    approved_at: datetime | None = Field(default=None, alias="approvedAt")
    note: str | None = None
    history: list[dict] = Field(default_factory=list)

    class Config:
        from_attributes = True


class LeavePolicy(BaseModel):
    """Company-wide leave allowance, set by HR."""
    monthly_leave_days: int = Field(..., alias="monthlyLeaveDays")
    max_days_per_request: int = Field(..., alias="maxDaysPerRequest")

    class Config:
        populate_by_name = True


class LeavePolicyUpdate(BaseModel):
    monthly_leave_days: int = Field(..., alias="monthlyLeaveDays", ge=0, le=31)

    class Config:
        populate_by_name = True


class LeaveBalance(BaseModel):
    """One employee's leave days for one month ("YYYY-MM", Philippine time)."""
    employee_id: int = Field(..., alias="employeeId")
    month: str
    # What the employee gets that month: HR's number for them, else the default.
    monthly_leave_days: int = Field(..., alias="monthlyLeaveDays")
    default_days: int = Field(..., alias="defaultDays")
    is_custom: bool = Field(..., alias="isCustom")
    used_days: int = Field(..., alias="usedDays")
    remaining_days: int = Field(..., alias="remainingDays")

    class Config:
        populate_by_name = True


class LeaveAllowanceUpdate(BaseModel):
    """HR's leave days for one employee for one month. null = company default."""
    days: int | None = Field(default=None, ge=0, le=31)
