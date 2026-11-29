import { useEffect, useState } from 'react'
import { fetchLeavePolicyApi } from '../../lib/api'
import { DEFAULT_LEAVE_POLICY } from '../../lib/leave'
import useLiveRefresh from './useLiveRefresh'

/**
 * The company-wide leave allowance HR sets: { monthlyLeaveDays, maxDaysPerRequest }.
 * Starts from the default (2 a month) until the server answers, and reloads
 * when HR changes it (the "leave_policy_updated" notification).
 */
export default function useLeavePolicy() {
  const [policy, setPolicy] = useState(DEFAULT_LEAVE_POLICY)
  const [loaded, setLoaded] = useState(false)

  function load() {
    return fetchLeavePolicyApi()
      .then((result) => {
        setPolicy({
          monthlyLeaveDays: Number(result?.monthlyLeaveDays ?? DEFAULT_LEAVE_POLICY.monthlyLeaveDays),
          maxDaysPerRequest: Number(result?.maxDaysPerRequest ?? DEFAULT_LEAVE_POLICY.maxDaysPerRequest),
        })
      })
      .catch(() => {})
      .finally(() => setLoaded(true))
  }

  useEffect(() => {
    load()
  }, [])

  useLiveRefresh(load, { types: ['leave_policy_updated'], intervalMs: 120000 })

  return { ...policy, loaded, reload: load, setPolicy }
}
