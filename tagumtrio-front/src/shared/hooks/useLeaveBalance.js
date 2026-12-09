import { useCallback, useEffect, useState } from 'react'
import { fetchLeaveBalanceApi } from '../../lib/api'
import useLiveRefresh from './useLiveRefresh'

/**
 * One employee's leave days for one month ("YYYY-MM"):
 * { monthlyLeaveDays, defaultDays, isCustom, usedDays, remainingDays }.
 * `balance` is null until the server answers (or if it can't). Reloads when HR
 * changes the employee's days or the company-wide allowance.
 */
export default function useLeaveBalance(employeeId, month) {
  // Tagged with what it was loaded for, so a switch never shows the old month.
  const [state, setState] = useState({ key: null, balance: null })
  const key = `${employeeId ?? ''}|${month ?? ''}`
  const enabled = employeeId != null && employeeId !== '' && Boolean(month)

  const load = useCallback(() => {
    if (!enabled) return Promise.resolve()
    return fetchLeaveBalanceApi({ employeeId, month })
      .then((result) => setState({ key, balance: result || null }))
      .catch(() => setState((current) => (current.key === key ? current : { key, balance: null })))
  }, [employeeId, month, key, enabled])

  useEffect(() => {
    load()
  }, [load])

  useLiveRefresh(load, { types: ['leave_allowance_updated', 'leave_policy_updated'], intervalMs: 120000, enabled })

  const setBalance = useCallback((balance) => setState({ key, balance }), [key])
  const loaded = state.key === key

  return { balance: loaded ? state.balance : null, loaded, reload: load, setBalance }
}
