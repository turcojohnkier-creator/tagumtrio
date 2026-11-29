import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, ReceiptText, Search, ShieldCheck } from 'lucide-react'
import { useAppData } from '../../../context/app-data-context'
import { useDialog } from '../../../context/dialog-context'
import { EMPLOYEE_DEDUCTION_ROWS, INSURANCE_ROWS, PAY_WEEK_START_DAY } from '../../../constants/payslip'
import { fetchInsuranceApi, fetchPayrollDeductionsApi, savePayrollDeductionApi, updateInsuranceApi } from '../../../lib/api'
import { addDays, formatPayPeriod, startOfPayWeek, toManilaDateKey } from '../../../lib/datetime'
import { formatEmployeeId } from '../../../lib/employeeId'
import { formatPayAmount, insuranceForWeek, sumDeductions } from '../../../lib/payslip'
import PageHeader from '../../../shared/ui/PageHeader'
import Card, { SectionTitle } from '../../../shared/ui/Card'
import Button from '../../../shared/ui/Button'
import EmptyState from '../../../shared/ui/EmptyState'

const MAX_AMOUNT = 1000000
const AMOUNT_RE = /^\d+(\.\d{0,2})?$/

const amountInputClass = 'h-9 w-24 rounded-lg border bg-white px-2 text-right text-sm tabular-nums text-zinc-900 outline-none focus:ring-2 disabled:bg-zinc-50'

function amountBorder(valid) {
  return valid ? 'border-zinc-200 focus:border-emerald-500 focus:ring-emerald-500/20' : 'border-rose-400 focus:ring-rose-500/20'
}

// A saved amount as the input shows it: blank for 0 so the row reads clean.
function amountText(value) {
  const number = Number(value || 0)
  return number === 0 ? '' : String(number)
}

function isValidAmount(text) {
  const trimmed = String(text ?? '').trim()
  if (trimmed === '') return true
  return AMOUNT_RE.test(trimmed) && Number(trimmed) <= MAX_AMOUNT
}

function toAmounts(values, rows) {
  const amounts = {}
  rows.forEach(({ key }) => {
    amounts[key] = Number(String(values[key] ?? '').trim() || 0)
  })
  return amounts
}

// One employee's row: what HR is typing, falling back to what's saved.
function rowValues(record, draft) {
  const values = {}
  EMPLOYEE_DEDUCTION_ROWS.forEach(({ key }) => {
    values[key] = draft?.[key] ?? amountText(record?.[key])
  })
  values.note = draft?.note ?? (record?.note || '')
  return values
}

function isRowChanged(record, values) {
  const amounts = toAmounts(values, EMPLOYEE_DEDUCTION_ROWS)
  const amountChanged = EMPLOYEE_DEDUCTION_ROWS.some(({ key }) => amounts[key] !== Number(record?.[key] || 0))
  return amountChanged || values.note.trim() !== (record?.note || '')
}

/**
 * Company-wide SSS / PhilHealth / Pag-IBIG: one amount each, deducted from
 * every employee's payslip from the selected pay week until HR changes it.
 * Remounted per week (key={weekStart}), so a draft never leaks across weeks.
 */
function InsuranceCard({ weekStart, history, loaded, loadError, onSaved, dialog }) {
  const inEffect = insuranceForWeek(history, weekStart)
  const since = (history || [])
    .map((version) => version.effectiveFrom)
    .filter((key) => key && key <= weekStart)
    .sort()
    .pop()
  const [draft, setDraft] = useState({})
  const [saving, setSaving] = useState(false)

  const values = {}
  INSURANCE_ROWS.forEach(({ key }) => { values[key] = draft[key] ?? amountText(inEffect[key]) })
  const allValid = INSURANCE_ROWS.every(({ key }) => isValidAmount(values[key]))
  const amounts = toAmounts(values, INSURANCE_ROWS)
  const changed = allValid && INSURANCE_ROWS.some(({ key }) => amounts[key] !== inEffect[key])

  async function handleSave(event) {
    event.preventDefault()
    if (!changed || saving) return
    setSaving(true)
    try {
      const result = await updateInsuranceApi({ effectiveFrom: weekStart, ...amounts })
      onSaved(Array.isArray(result?.history) ? result.history : [])
      setDraft({})
      dialog.success({
        title: 'Insurance deductions saved',
        message: `Every employee's payslip now deducts SSS ₱${formatPayAmount(amounts.sss)}, PhilHealth ₱${formatPayAmount(amounts.phic)} and Pag-IBIG ₱${formatPayAmount(amounts.pagibig)}, starting the pay week of ${formatPayPeriod(weekStart)}.`,
      })
    } catch (error) {
      dialog.error({ title: 'Could not save insurance deductions', message: error?.message || 'Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  let status = 'Not set yet for this week, so payslips show "-" for SSS, PHIC and PAG-IBIG.'
  if (!allValid) status = 'Enter amounts like 150 or 150.50.'
  else if (since) status = `In effect since the pay week of ${formatPayPeriod(since)}.`

  return (
    <Card>
      <SectionTitle
        icon={ShieldCheck}
        hint="One amount each for all employees, deducted from every weekly payslip. Saving applies from this pay week until you change it again. Earlier weeks keep their amounts."
      >
        Insurance (all employees)
      </SectionTitle>
      {loadError ? (
        <p className="text-sm text-rose-600">{loadError}</p>
      ) : (
        <>
          <form onSubmit={handleSave} className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
            {INSURANCE_ROWS.map((row) => {
              const valid = isValidAmount(values[row.key])
              return (
                <div key={row.key}>
                  <label htmlFor={`insurance-${row.key}`} className="text-sm text-zinc-700">{row.name}</label>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="text-sm text-zinc-500">₱</span>
                    <input
                      id={`insurance-${row.key}`}
                      type="text"
                      inputMode="decimal"
                      value={values[row.key]}
                      placeholder="0.00"
                      disabled={!loaded || saving}
                      aria-invalid={!valid}
                      onChange={(event) => setDraft((current) => ({ ...current, [row.key]: event.target.value.replace(/,/g, '') }))}
                      className={`${amountInputClass} ${amountBorder(valid)}`}
                    />
                  </div>
                </div>
              )
            })}
            <Button type="submit" disabled={!loaded || !changed || saving} className="w-full sm:w-auto">
              {saving ? 'Saving…' : 'Save for all employees'}
            </Button>
          </form>
          <p className={`mt-3 text-xs ${allValid ? 'text-zinc-500' : 'text-rose-600'}`}>{status}</p>
        </>
      )}
    </Card>
  )
}

/**
 * Payslip deductions for one pay week (Thu–Wed): the company-wide insurance
 * (SSS / PhilHealth / Pag-IBIG) and each employee's own cash advance, loans
 * and other deductions. They print on that week's payslip and reduce net pay.
 */
export default function PayslipDeductions() {
  const { employees = [], employeesLoading } = useAppData()
  const dialog = useDialog()
  const currentWeek = useMemo(() => startOfPayWeek(toManilaDateKey(), PAY_WEEK_START_DAY), [])
  const [weekStart, setWeekStart] = useState(currentWeek)
  const [records, setRecords] = useState({}) // employeeId -> saved record for weekStart
  const [drafts, setDrafts] = useState({}) // employeeId -> { field: text }
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [savingId, setSavingId] = useState(null)
  const [searchText, setSearchText] = useState('')
  const [insuranceHistory, setInsuranceHistory] = useState([])
  const [insuranceLoaded, setInsuranceLoaded] = useState(false)
  const [insuranceError, setInsuranceError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchInsuranceApi()
      .then((result) => {
        if (cancelled) return
        setInsuranceHistory(Array.isArray(result?.history) ? result.history : [])
        setInsuranceLoaded(true)
      })
      .catch((error) => { if (!cancelled) setInsuranceError(error?.message || 'Unable to load the insurance amounts.') })
    return () => { cancelled = true }
  }, [])

  // Load the saved per-employee deductions whenever the week changes (or on
  // "Try again"). Handlers set `loading` before changing week/reloadKey.
  useEffect(() => {
    let cancelled = false
    fetchPayrollDeductionsApi({ weekStart })
      .then((list) => {
        if (cancelled) return
        const byEmployee = {}
        ;(Array.isArray(list) ? list : []).forEach((item) => { byEmployee[String(item.employeeId)] = item })
        setRecords(byEmployee)
        setLoadError('')
      })
      .catch((error) => {
        if (cancelled) return
        setRecords({})
        setLoadError(error?.message || 'Unable to load deductions for this week.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [weekStart, reloadKey])

  const retryLoad = useCallback(() => {
    setLoading(true)
    setLoadError('')
    setReloadKey((key) => key + 1)
  }, [])

  const weekInsurance = insuranceForWeek(insuranceHistory, weekStart)
  const weekInsuranceTotal = sumDeductions(weekInsurance)

  // Only rank-and-file employees get payslips.
  const payrollEmployees = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return (Array.isArray(employees) ? employees : [])
      .filter((emp) => String(emp.role || '').toLowerCase() === 'employee' && emp.is_active !== false)
      .filter((emp) => {
        if (!query) return true
        const id = String(emp.employeeId ?? '')
        return [id, formatEmployeeId(id), emp.employeeName || emp.name || '', emp.department || '']
          .some((field) => String(field).toLowerCase().includes(query))
      })
      .sort((a, b) => String(a.employeeName || a.name || '').localeCompare(String(b.employeeName || b.name || '')))
  }, [employees, searchText])

  const unsavedCount = Object.entries(drafts)
    .filter(([id, draft]) => isRowChanged(records[id], rowValues(records[id], draft)))
    .length

  async function changeWeek(nextWeek) {
    if (!nextWeek || nextWeek === weekStart) return
    if (unsavedCount > 0) {
      const confirmed = await dialog.confirm({
        kicker: 'Unsaved changes',
        title: 'Leave this week without saving?',
        message: `${unsavedCount} employee${unsavedCount === 1 ? ' has' : 's have'} deductions you typed but didn't save. They will be discarded.`,
        confirmText: 'Discard changes',
      })
      if (!confirmed) return
    }
    setDrafts({})
    setRecords({})
    setLoading(true)
    setWeekStart(nextWeek)
  }

  function updateDraft(employeeId, field, value) {
    setDrafts((current) => ({ ...current, [employeeId]: { ...current[employeeId], [field]: value } }))
  }

  async function handleSave(employee) {
    const id = String(employee.employeeId)
    const values = rowValues(records[id], drafts[id])
    setSavingId(id)
    try {
      const saved = await savePayrollDeductionApi(id, weekStart, {
        ...toAmounts(values, EMPLOYEE_DEDUCTION_ROWS),
        note: values.note.trim() || null,
      })
      setRecords((current) => ({ ...current, [id]: saved }))
      setDrafts((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
    } catch (error) {
      dialog.error({ title: 'Could not save deductions', message: error?.message || 'Please try again.' })
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        tone="brand"
        title="Payslip Deductions"
        description="SSS, PhilHealth and Pag-IBIG are set once for all employees. Cash advance, loans and other deductions are typed per employee for each pay week. Everything prints on that week's payslip and is subtracted from the gross pay."
      />

      <Card className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => changeWeek(addDays(weekStart, -7))} aria-label="Previous pay week">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Pay week (Thu–Wed)</p>
            <p className="font-semibold text-zinc-900">{formatPayPeriod(weekStart)}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => changeWeek(addDays(weekStart, 7))} aria-label="Next pay week">
            <ChevronRight className="h-4 w-4" />
          </Button>
          {weekStart !== currentWeek ? (
            <Button variant="outline" size="sm" onClick={() => changeWeek(currentWeek)}>This week</Button>
          ) : null}
        </div>
        <div className="relative w-full lg:max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search by name, ID, or department..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2.5 pl-10 pr-4 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          />
        </div>
      </Card>

      <InsuranceCard
        key={weekStart}
        weekStart={weekStart}
        history={insuranceHistory}
        loaded={insuranceLoaded}
        loadError={insuranceError}
        onSaved={setInsuranceHistory}
        dialog={dialog}
      />

      <div>
        <h2 className="font-heading text-base font-semibold text-zinc-900">Cash advance and loans (per employee)</h2>
        <p className="mt-1 text-sm text-zinc-500">
          Blank means none. Total deductions include this week&apos;s insurance (₱{formatPayAmount(weekInsuranceTotal)}).
          Deductions only show on a payslip when the employee has GM-approved work that week.
          {unsavedCount > 0 ? <span className="ml-1 font-medium text-amber-700">{unsavedCount} unsaved.</span> : null}
        </p>
      </div>

      {loadError ? (
        <EmptyState icon={ReceiptText} title="Unable to load deductions" description={loadError} action={<Button size="sm" onClick={retryLoad}>Try again</Button>} />
      ) : loading || (employeesLoading && payrollEmployees.length === 0) ? (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-6 text-sm text-zinc-500">Loading deductions…</div>
      ) : payrollEmployees.length === 0 ? (
        <EmptyState icon={ReceiptText} title="No employees" description={searchText ? 'No employee matches your search.' : 'There are no active employee accounts.'} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-emerald-50/70 text-emerald-800">
              <tr>
                <th className="sticky left-0 z-10 bg-emerald-50 px-4 py-3 font-medium">Employee</th>
                {EMPLOYEE_DEDUCTION_ROWS.map((row) => (
                  <th key={row.key} className="whitespace-nowrap px-2 py-3 text-right font-medium">{row.label}</th>
                ))}
                <th className="px-2 py-3 font-medium">Note</th>
                <th className="whitespace-nowrap px-2 py-3 text-right font-medium">Total deductions</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {payrollEmployees.map((emp) => {
                const id = String(emp.employeeId)
                const record = records[id]
                const values = rowValues(record, drafts[id])
                const allValid = EMPLOYEE_DEDUCTION_ROWS.every(({ key }) => isValidAmount(values[key]))
                const changed = allValid && isRowChanged(record, values)
                const saving = savingId === id
                const total = allValid ? sumDeductions({ ...toAmounts(values, EMPLOYEE_DEDUCTION_ROWS), ...weekInsurance }) : null
                return (
                  <tr key={id} className={changed ? 'bg-amber-50/40' : undefined}>
                    <td className="sticky left-0 z-10 bg-white px-4 py-3">
                      <p className="whitespace-nowrap font-medium text-zinc-900">{emp.employeeName || emp.name || '-'}</p>
                      <p className="whitespace-nowrap text-xs text-zinc-500">{formatEmployeeId(id)} · {emp.department || 'Unassigned'}</p>
                    </td>
                    {EMPLOYEE_DEDUCTION_ROWS.map((row) => {
                      const valid = isValidAmount(values[row.key])
                      return (
                        <td key={row.key} className="px-2 py-3 text-right">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={values[row.key]}
                            placeholder="-"
                            disabled={saving}
                            aria-label={`${row.label} for ${emp.employeeName || emp.name}`}
                            aria-invalid={!valid}
                            onChange={(event) => updateDraft(id, row.key, event.target.value.replace(/,/g, ''))}
                            className={`${amountInputClass} ${amountBorder(valid)}`}
                          />
                        </td>
                      )
                    })}
                    <td className="px-2 py-3">
                      <input
                        type="text"
                        value={values.note}
                        maxLength={255}
                        disabled={saving}
                        placeholder="Optional"
                        aria-label={`Note for ${emp.employeeName || emp.name}`}
                        onChange={(event) => updateDraft(id, 'note', event.target.value)}
                        className="h-9 w-40 rounded-lg border border-zinc-200 bg-white px-2 text-sm text-zinc-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-zinc-50"
                      />
                    </td>
                    <td className="whitespace-nowrap px-2 py-3 text-right font-semibold tabular-nums text-zinc-900">
                      {total === null ? <span className="text-xs font-normal text-rose-600">Check amounts</span> : `₱${formatPayAmount(total)}`}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" disabled={!changed || saving} onClick={() => handleSave(emp)}>
                        {saving ? 'Saving…' : 'Save'}
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
