import { useCallback, useEffect, useState } from 'react'
import { fetchInsuranceApi, fetchPayrollDeductionsApi, fetchReportHistoryApi } from '../../../lib/api'
import { groupPayslipWeeks, withDeductions } from '../../../lib/payslip'
import useLiveRefresh from '../../../shared/hooks/useLiveRefresh'

function orNull(promise) {
  return promise.catch((error) => {
    console.error('Unable to load payslip deductions', error)
    return null
  })
}

// Reports, the company-wide insurance and the employee's own deductions. A
// failed deductions call shouldn't hide the payslips, so it falls back to
// "no deductions" and reports the problem.
async function loadPayslipWeeks(employeeId) {
  const [reports, deductions, insurance] = await Promise.all([
    fetchReportHistoryApi({ limit: 500 }),
    orNull(fetchPayrollDeductionsApi({ employeeId })),
    orNull(fetchInsuranceApi()),
  ])
  return {
    weeks: withDeductions(groupPayslipWeeks(reports, employeeId), deductions || [], insurance?.history || []),
    deductionsError: deductions === null || insurance === null ? 'Some deductions could not be loaded, so they are not shown yet.' : '',
  }
}

/**
 * The signed-in employee's pay weeks (Thursday–Wednesday), newest first, built
 * from their GM-approved report entries, each with that week's deductions
 * (company-wide insurance + their own cash advance / loans / other) as
 * `deduction`, `totalDeductions` and `net`. The history and deductions
 * endpoints return only the employee's own rows, so coworkers' pay never
 * reaches the browser.
 *
 * Reloads by itself when the GM releases new pay or HR changes insurance or
 * deductions (all send payslip_released).
 */
export default function usePayslipWeeks(employeeId) {
  const [weeks, setWeeks] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deductionsError, setDeductionsError] = useState('')

  const load = useCallback(async () => {
    if (employeeId == null) return
    try {
      const result = await loadPayslipWeeks(employeeId)
      setWeeks(result.weeks)
      setDeductionsError(result.deductionsError)
      setError('')
    } catch (err) {
      setError(err?.message || 'Unable to load your payslips.')
    } finally {
      setLoading(false)
    }
  }, [employeeId])

  useEffect(() => {
    if (employeeId == null) return undefined
    let cancelled = false
    loadPayslipWeeks(employeeId)
      .then((result) => {
        if (cancelled) return
        setWeeks(result.weeks)
        setDeductionsError(result.deductionsError)
      })
      .catch((err) => { if (!cancelled) setError(err?.message || 'Unable to load your payslips.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [employeeId])

  useLiveRefresh(load, { types: ['payslip_released'], intervalMs: 60000, enabled: employeeId != null })

  return { weeks, loading, error, deductionsError }
}
