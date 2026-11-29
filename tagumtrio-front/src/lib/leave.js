import { addDays, formatDateKey, parseDateKey } from './datetime'

// Mirrors app/services/leave_service.py: every leave day uses one "attempt".
// HR sets how many a month (useLeavePolicy loads it; 2 until it answers), and
// one request covers at most 2 consecutive days.
export const MAX_DAYS_PER_REQUEST = 2
export const MAX_MONTHLY_LEAVE_DAYS = 31
export const DEFAULT_LEAVE_POLICY = { monthlyLeaveDays: 2, maxDaysPerRequest: MAX_DAYS_PER_REQUEST }

// A leave request goes Employee -> HR -> GM -> HR -> Employee
// (mirrors the statuses in app/services/leave_service.py).
export const LEAVE_STATUS = {
  PENDING_HR: 'pending_hr', // filed, HR checks it
  PENDING_GM: 'pending_gm', // HR forwarded it, the GM decides
  GM_APPROVED: 'gm_approved', // the GM approved, HR grants it
  APPROVED: 'approved', // granted (final)
  REJECTED: 'rejected', // by HR or the GM
}

export const IN_PROGRESS_STATUSES = [LEAVE_STATUS.PENDING_HR, LEAVE_STATUS.PENDING_GM, LEAVE_STATUS.GM_APPROVED]

// Requests filed before the HR step existed were plain "pending"; they start with HR.
export function normalizeLeaveStatus(status) {
  const value = String(status || '').trim().toLowerCase()
  return value === 'pending' ? LEAVE_STATUS.PENDING_HR : value
}

export function isLeaveInProgress(status) {
  return IN_PROGRESS_STATUSES.includes(normalizeLeaveStatus(status))
}

export function getLeaveStatusLabel(status) {
  switch (normalizeLeaveStatus(status)) {
    case LEAVE_STATUS.PENDING_HR: return 'With HR'
    case LEAVE_STATUS.PENDING_GM: return 'With the GM'
    case LEAVE_STATUS.GM_APPROVED: return 'Approved by GM, HR is finalizing'
    case LEAVE_STATUS.APPROVED: return 'Leave granted'
    case LEAVE_STATUS.REJECTED: return 'Rejected'
    default: return status || 'Unknown'
  }
}

export function getLeaveStatusVariant(status) {
  switch (normalizeLeaveStatus(status)) {
    case LEAVE_STATUS.PENDING_HR:
    case LEAVE_STATUS.PENDING_GM:
      return 'warning'
    case LEAVE_STATUS.GM_APPROVED:
      return 'info'
    case LEAVE_STATUS.APPROVED:
      return 'success'
    case LEAVE_STATUS.REJECTED:
      return 'danger'
    default:
      return 'neutral'
  }
}

// Steps recorded on a request: {step, byRole, byId, byName, at, note}, oldest first.
export function getLeaveHistory(request) {
  return Array.isArray(request?.history) ? request.history : []
}

// Who rejected it: 'gm', 'hr', or null when unknown (older requests).
export function getRejectedByRole(request) {
  const entry = [...getLeaveHistory(request)].reverse().find((item) => item?.step === 'rejected')
  return entry?.byRole || null
}

// "Dec 1" or "Dec 1 – Dec 2" from the YYYY-MM-DD dates on a request.
export function formatLeaveRange(request) {
  const startKey = request?.startDate || request?.start_date
  const endKey = request?.endDate || request?.end_date || startKey
  if (!startKey) return ''
  const fmt = (key) => formatDateKey(key, 'monthDay')
  return endKey && endKey !== startKey ? `${fmt(startKey)} – ${fmt(endKey)}` : fmt(startKey)
}

// Calendar days a request covers (inclusive). Missing/odd dates count as 1.
export function leaveDays(startDate, endDate) {
  const start = parseDateKey(startDate)
  const end = parseDateKey(endDate) || start
  if (!start || !end || end < start) return 1
  return Math.round((end - start) / 86400000) + 1
}

// The latest end date allowed for a given start: start + 1 day, or the start
// itself when only one leave day is left this month.
export function maxEndDate(startDate, remainingDays, maxPerRequest = MAX_DAYS_PER_REQUEST) {
  if (!startDate) return ''
  const span = Math.min(maxPerRequest, Math.max(1, remainingDays))
  return addDays(startDate, span - 1) || startDate
}
