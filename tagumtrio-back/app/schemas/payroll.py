from datetime import datetime
from pydantic import AliasChoices, BaseModel, ConfigDict, Field


class PayrollPaymentCreate(BaseModel):
    employeeId: int = Field(..., alias='employeeId')
    period: str
    amount: float


class PayrollPaymentPublic(BaseModel):
    # Reads the ORM's snake_case columns (or camelCase input) and outputs
    # camelCase, which is what the frontend expects.
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    employeeId: int = Field(..., validation_alias=AliasChoices('employee_id', 'employeeId'))
    period: str
    amount: float
    releasedAt: datetime | None = Field(default=None, validation_alias=AliasChoices('released_at', 'releasedAt'))
    releasedBy: int | None = Field(default=None, validation_alias=AliasChoices('released_by', 'releasedBy'))


# Payslip deductions. SSS / PHIC / Pag-IBIG are one company-wide amount each;
# cash advance, loans and other are typed per employee and pay week.
_MAX_DEDUCTION = 1_000_000


class InsuranceAmounts(BaseModel):
    sss: float = Field(default=0, ge=0, le=_MAX_DEDUCTION)
    phic: float = Field(default=0, ge=0, le=_MAX_DEDUCTION)
    pagibig: float = Field(default=0, ge=0, le=_MAX_DEDUCTION)


class InsuranceVersion(InsuranceAmounts):
    # First pay week (a Thursday, "YYYY-MM-DD") these amounts apply to; they
    # stay in effect until a later version starts.
    effectiveFrom: str


class InsuranceUpdate(InsuranceAmounts):
    effectiveFrom: str


class InsurancePolicy(BaseModel):
    history: list[InsuranceVersion] = []


class PayrollDeductionUpdate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    cash_advance: float = Field(default=0, ge=0, le=_MAX_DEDUCTION, alias='cashAdvance')
    other: float = Field(default=0, ge=0, le=_MAX_DEDUCTION)
    sss_loan: float = Field(default=0, ge=0, le=_MAX_DEDUCTION, alias='sssLoan')
    pagibig_loan: float = Field(default=0, ge=0, le=_MAX_DEDUCTION, alias='pagibigLoan')
    note: str | None = Field(default=None, max_length=255)


class PayrollDeductionPublic(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    employeeId: int = Field(..., validation_alias=AliasChoices('employee_id', 'employeeId'))
    weekStart: str = Field(..., validation_alias=AliasChoices('week_start', 'weekStart'))
    cashAdvance: float = Field(default=0, validation_alias=AliasChoices('cash_advance', 'cashAdvance'))
    other: float = 0
    sssLoan: float = Field(default=0, validation_alias=AliasChoices('sss_loan', 'sssLoan'))
    pagibigLoan: float = Field(default=0, validation_alias=AliasChoices('pagibig_loan', 'pagibigLoan'))
    note: str | None = None
    updatedAt: datetime | None = Field(default=None, validation_alias=AliasChoices('updated_at', 'updatedAt'))
