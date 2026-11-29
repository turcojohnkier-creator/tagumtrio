// Printed payslip — mirrors the company's paper (Excel) payslip.

export const COMPANY = {
  name: 'TAGUM TRIO LUMBER CORPORATION',
  address: 'Purok Nagkaisa, Brgy La Paz, Carmen Davao Del Norte',
  contact: 'CONTACT NUMBER: (0966) 612 1275',
}

// Printed at the bottom of every payslip.
export const PAYSLIP_SIGNATORY = {
  name: 'Rhejane J. Austral',
  title: 'Admin Staff',
}

// Pay weeks run Thursday through Wednesday (0 = Sunday … 6 = Saturday).
export const PAY_WEEK_START_DAY = 4

// Company-wide insurance: HR sets one weekly amount each for every employee.
export const INSURANCE_ROWS = [
  { key: 'sss', label: 'SSS', name: 'SSS' },
  { key: 'phic', label: 'PHIC', name: 'PhilHealth' },
  { key: 'pagibig', label: 'PAG-IBIG', name: 'Pag-IBIG' },
]

// Per-employee lines: HR types them for each employee and pay week.
export const EMPLOYEE_DEDUCTION_ROWS = [
  { key: 'cashAdvance', label: 'CASH ADVANCE' },
  { key: 'other', label: 'OTHER DEDUCTION' },
  { key: 'sssLoan', label: 'SSS LOAN' },
  { key: 'pagibigLoan', label: 'PAG-IBIG LOAN' },
]

// Every deduction line on the printed slip, in the paper slip's order.
export const DEDUCTION_ROWS = [...INSURANCE_ROWS, ...EMPLOYEE_DEDUCTION_ROWS]
