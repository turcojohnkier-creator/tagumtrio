function normalizeBaseUrl(value) {
  if (!value) return '/api'
  return String(value).replace(/\/$/, '')
}

const BASE_API_URL = normalizeBaseUrl(import.meta.env.VITE_API_URL || '/api')
const AUTH_TOKEN_KEY = 'triops-auth-token'
const AUTH_SESSION_KEY = 'triops-auth-session'

function normalizeIdentifier(value) {
  return String(value || '').trim().toLowerCase()
}

// "Remember me" decides which Storage a session lives in: localStorage persists
// across browser restarts and is shared by every tab; sessionStorage is wiped
// when the tab closes and is never visible to other tabs. Reads check
// sessionStorage first so a not-remembered login in this tab takes precedence
// over a remembered login sitting in localStorage from another session.
function pickStorage(remember) {
  if (typeof window === 'undefined') return null
  return remember ? window.localStorage : window.sessionStorage
}

function findStorageWithKey(key) {
  if (typeof window === 'undefined') return null
  if (window.sessionStorage.getItem(key) !== null) return window.sessionStorage
  if (window.localStorage.getItem(key) !== null) return window.localStorage
  return null
}

export function setAuthToken(token, remember = true) {
  if (typeof window === 'undefined') return
  if (token) {
    pickStorage(remember).setItem(AUTH_TOKEN_KEY, token)
    return
  }
  window.localStorage.removeItem(AUTH_TOKEN_KEY)
  window.sessionStorage.removeItem(AUTH_TOKEN_KEY)
}

export function clearAuthToken() {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(AUTH_TOKEN_KEY)
  window.localStorage.removeItem(AUTH_SESSION_KEY)
  window.sessionStorage.removeItem(AUTH_TOKEN_KEY)
  window.sessionStorage.removeItem(AUTH_SESSION_KEY)
}

export function hasAuthToken() {
  return Boolean(findStorageWithKey(AUTH_TOKEN_KEY))
}

function getAuthHeaders() {
  const storage = findStorageWithKey(AUTH_TOKEN_KEY)
  const token = storage ? storage.getItem(AUTH_TOKEN_KEY) : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

const DEFAULT_TIMEOUT_MS = 20000
const MAX_RETRIES = 2
const RETRY_BASE_DELAY_MS = 1000

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function apiRequest(path, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...fetchOptions } = options

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    let res
    try {
      res = await fetch(`${BASE_API_URL}${path}`, {
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
          ...(fetchOptions.headers || {}),
        },
        ...fetchOptions,
        signal: controller.signal,
      })
    } catch (error) {
      clearTimeout(timeoutId)
      const isTimeout = error?.name === 'AbortError'
      if (attempt < MAX_RETRIES) {
        await wait(RETRY_BASE_DELAY_MS * (attempt + 1))
        continue
      }
      const networkError = new Error(
        isTimeout
          ? 'Request timed out. Check your connection and try again.'
          : 'Network error. Check backend server and CORS settings.'
      )
      networkError.code = isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR'
      throw networkError
    }
    clearTimeout(timeoutId)

    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      const apiError = new Error(payload?.detail || payload?.message || res.statusText || 'API request failed.')
      apiError.status = res.status

      if (res.status === 401 && typeof window !== 'undefined') {
        clearAuthToken()
        window.dispatchEvent(new Event('triops-auth-unauthorized'))
      }

      // Real response from the server — not a connectivity problem, so never retry.
      throw apiError
    }

    if (res.status === 204) {
      return null
    }

    return resolveReportPhotoUrls(await res.json())
  }
}

// Report photos come back as "/api/v1/daily-reports/<id>/photos/<hash>".
// Like resolveAvatarUrl: point them at the API host, since the frontend and
// backend are on different domains in production.
const REPORT_PHOTO_PATH = /^\/api\/v1\/daily-reports\/[^/]+\/photos\/[0-9a-f]+$/
function resolveReportPhotoUrls(value) {
  if (typeof value === 'string') {
    return REPORT_PHOTO_PATH.test(value) ? `${BASE_API_URL}${value.slice(4)}` : value
  }
  if (Array.isArray(value)) return value.map(resolveReportPhotoUrls)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value)) out[key] = resolveReportPhotoUrls(value[key])
    return out
  }
  return value
}

function persistSession(user, token, remember = true) {
  if (typeof window === 'undefined') return
  pickStorage(remember).setItem(AUTH_SESSION_KEY, JSON.stringify({ user, token }))
  setAuthToken(token, remember)
}

export async function loginApi({ identifier, password, remember = true }) {
  const result = await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: normalizeIdentifier(identifier), password }),
  })
  persistSession(result.user, result.access_token || result.accessToken, remember)
  return result
}

// Keep the cached session in sync after the user changes their own profile
// (e.g. a new profile picture), without touching the token or where it lives.
export function updateStoredSessionUser(user) {
  const storage = findStorageWithKey(AUTH_SESSION_KEY)
  if (!storage) return
  try {
    const parsed = JSON.parse(storage.getItem(AUTH_SESSION_KEY)) || {}
    storage.setItem(AUTH_SESSION_KEY, JSON.stringify({ ...parsed, user: { ...(parsed.user || {}), ...user } }))
  } catch {
    // ignore a corrupt session entry; the next login rewrites it
  }
}

// The backend returns avatar paths like "/api/v1/users/5/avatar?v=...".
// Point them at the configured API host (the frontend and backend are on
// different domains in production).
export function resolveAvatarUrl(path) {
  if (!path) return null
  if (/^(https?:|data:|blob:)/i.test(path)) return path
  if (path.startsWith('/api/')) return `${BASE_API_URL}${path.slice(4)}`
  return path
}

export async function uploadAvatarApi(dataUrl) {
  return apiRequest('/v1/me/avatar', {
    method: 'PUT',
    body: JSON.stringify({ image: dataUrl }),
    timeoutMs: 45000,
  })
}

export async function deleteAvatarApi() {
  return apiRequest('/v1/me/avatar', { method: 'DELETE' })
}

export async function meApi() {
  return apiRequest('/auth/me')
}

export async function changePasswordApi({ currentPassword, newPassword }) {
  return apiRequest('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  })
}

export async function fetchEmployeesApi() {
  return apiRequest('/v1/employees')
}

export async function createEmployeeAccountApi(payload) {
  return apiRequest('/v1/employees', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchEmployeesByDepartmentApi(department) {
  const q = department ? `?department=${encodeURIComponent(department)}` : ''
  try {
    return await apiRequest(`/v1/employees${q}`)
  } catch {
    return []
  }
}


export async function fetchDailyReportsApi(params = {}) {
  const query = new URLSearchParams()
  if (params.department) query.set('department', params.department)
  if (params.reportDate) query.set('reportDate', params.reportDate)
  if (params.targetDepartment) query.set('targetDepartment', params.targetDepartment)

  try {
    return await apiRequest(`/v1/daily-reports${query.toString() ? `?${query.toString()}` : ''}`)
  } catch {
    if (typeof window === 'undefined') return []
    return []
  }
}

export async function submitDailyReportApi(payload) {
  return apiRequest('/v1/daily-reports', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 45000,
  })
}

export async function updateDailyReportApi(reportId, payload) {
  return apiRequest(`/v1/daily-reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function resubmitDailyReportApi(reportId, payload) {
  return apiRequest(`/v1/daily-reports/${encodeURIComponent(reportId)}/resubmit`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
    timeoutMs: 45000,
  })
}

// Reports the signed-in user personally took part in (scoped by role on the backend).
export async function fetchReportHistoryApi(params = {}) {
  const query = new URLSearchParams()
  if (params.limit) query.set('limit', String(params.limit))
  return apiRequest(`/v1/daily-reports/history${query.toString() ? `?${query.toString()}` : ''}`)
}

// GM -> production in-charge, or production in-charge -> leadman. Reason required.
export async function returnDailyReportApi(reportId, reason) {
  return apiRequest(`/v1/daily-reports/${encodeURIComponent(reportId)}/return`, {
    method: 'PATCH',
    body: JSON.stringify({ reason }),
  })
}

export async function approveDailyReportApi(reportId) {
  return apiRequest(`/v1/daily-reports/${encodeURIComponent(reportId)}/approve`, {
    method: 'PATCH',
  })
}

// Production in-charge opened a leadman-verified report ("Ready to view" -> "Verified").
export async function markReportViewedApi(reportId) {
  return apiRequest(`/v1/daily-reports/${encodeURIComponent(reportId)}/viewed`, {
    method: 'PATCH',
  })
}

export async function fetchPayrollPaymentsApi() {
  return apiRequest('/v1/payroll/payments')
}

// Company-wide SSS / PHIC / Pag-IBIG: { history: [{ effectiveFrom, sss, phic, pagibig }] }.
// Each version applies from its pay week (a Thursday) until the next one. HR edits it.
export async function fetchInsuranceApi() {
  return apiRequest('/v1/payroll/insurance')
}

export async function updateInsuranceApi({ effectiveFrom, sss, phic, pagibig }) {
  return apiRequest('/v1/payroll/insurance', {
    method: 'PUT',
    body: JSON.stringify({ effectiveFrom, sss, phic, pagibig }),
  })
}

// Per-employee deductions (cash advance, loans, other) HR types per pay week
// (weekStart = the week's Thursday, "YYYY-MM-DD"). Employees only get their own.
export async function fetchPayrollDeductionsApi({ employeeId, weekStart } = {}) {
  const query = new URLSearchParams()
  if (employeeId != null) query.set('employeeId', String(employeeId))
  if (weekStart) query.set('weekStart', weekStart)
  const suffix = query.toString() ? `?${query}` : ''
  return apiRequest(`/v1/payroll/deductions${suffix}`)
}

// amounts: { cashAdvance, other, sssLoan, pagibigLoan, note }
export async function savePayrollDeductionApi(employeeId, weekStart, amounts) {
  return apiRequest(`/v1/payroll/deductions/${encodeURIComponent(employeeId)}/${encodeURIComponent(weekStart)}`, {
    method: 'PUT',
    body: JSON.stringify(amounts),
  })
}

export async function fetchProductionApi() {
  return []
}

export async function createProductionApi(payload) {
  return payload
}

export async function bulkUploadScansApi(scans) {
  return { accepted: scans.map((scan) => scan.id), rejected: [] }
}

export async function submitLeaveRequestApi(payload) {
  return apiRequest('/v1/leave-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchLeaveRequestsApi() {
  return apiRequest('/v1/leave-requests')
}

// Company-wide leave allowance: { monthlyLeaveDays, maxDaysPerRequest }. HR edits it.
export async function fetchLeavePolicyApi() {
  return apiRequest('/v1/leave-requests/policy')
}

export async function updateLeavePolicyApi(monthlyLeaveDays) {
  return apiRequest('/v1/leave-requests/policy', {
    method: 'PUT',
    body: JSON.stringify({ monthlyLeaveDays }),
  })
}

// One employee's leave days for a month ("YYYY-MM", default this month):
// { employeeId, month, monthlyLeaveDays, defaultDays, isCustom, usedDays, remainingDays }.
// Employees always get their own.
export async function fetchLeaveBalanceApi({ employeeId, month } = {}) {
  const query = new URLSearchParams()
  if (employeeId != null) query.set('employeeId', String(employeeId))
  if (month) query.set('month', month)
  const suffix = query.toString() ? `?${query}` : ''
  return apiRequest(`/v1/leave-requests/balance${suffix}`)
}

// HR sets one employee's leave days for a whole month. days = null goes back
// to the company-wide allowance.
export async function saveLeaveAllowanceApi(employeeId, month, days) {
  return apiRequest(`/v1/leave-requests/allowances/${encodeURIComponent(employeeId)}/${encodeURIComponent(month)}`, {
    method: 'PUT',
    body: JSON.stringify({ days }),
  })
}

// Leave steps: HR forwards -> GM approves -> HR grants. HR or the GM can reject.
// The backend records the signed-in user as the one who did the step.
function leaveStepApi(step) {
  return (requestId, payload = {}) => apiRequest(`/v1/leave-requests/${encodeURIComponent(requestId)}/${step}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export const forwardLeaveRequestApi = leaveStepApi('forward')
export const approveLeaveRequestApi = leaveStepApi('approve')
export const grantLeaveRequestApi = leaveStepApi('grant')
export const rejectLeaveRequestApi = leaveStepApi('reject')

export async function updateEmployeeApi(employeeId, payload) {
  return apiRequest(`/v1/employees/${encodeURIComponent(employeeId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

// Attendance: who is present for the current work session. Omit `department`
// to get every department at once (GM overview).
export async function fetchCurrentAttendanceApi(department) {
  const q = department ? `?department=${encodeURIComponent(department)}` : ''
  return apiRequest(`/v1/attendance/current${q}`)
}

export async function setAttendanceApi(employeeId, present) {
  return apiRequest(`/v1/attendance/current/${encodeURIComponent(employeeId)}`, {
    method: 'PUT',
    body: JSON.stringify({ present: Boolean(present) }),
  })
}

// GM switch: enabled=false turns off the time in / time out windows (demo mode).
export async function setAttendanceScheduleApi(enabled) {
  return apiRequest('/v1/attendance/schedule', {
    method: 'PUT',
    body: JSON.stringify({ enabled: Boolean(enabled) }),
  })
}

// Announcements API
export async function fetchAnnouncementsApi() {
  return apiRequest('/v1/announcements')
}

export async function createAnnouncementApi(payload) {
  return apiRequest('/v1/announcements', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateAnnouncementApi(id, payload) {
  return apiRequest(`/v1/announcements/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function deleteAnnouncementApi(id) {
  return apiRequest(`/v1/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// Schedules API removed (not used). Frontend no longer calls /v1/schedules.

// Piece rates API
export async function fetchRatesApi() {
  return apiRequest('/v1/rates')
}

export async function createRateApi(payload) {
  return apiRequest('/v1/rates', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateRateApi(id, payload) {
  return apiRequest(`/v1/rates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function deleteRateApi(id) {
  return apiRequest(`/v1/rates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

// Notifications API
export async function fetchNotificationUnreadCountsApi() {
  return apiRequest('/v1/notifications/unread-counts')
}

export async function fetchNotificationsApi(unreadOnly = false, limit = null) {
  const params = new URLSearchParams()
  if (unreadOnly) params.set('unread', 'true')
  if (limit) params.set('limit', String(limit))
  const q = params.toString() ? `?${params}` : ''
  return apiRequest(`/v1/notifications${q}`)
}

export async function markNotificationReadApi(id) {
  return apiRequest(`/v1/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  })
}

// Omit `type` to mark every unread notification read.
export async function markNotificationsReadByTypeApi(type) {
  const q = type ? `?type=${encodeURIComponent(type)}` : ''
  return apiRequest(`/v1/notifications/read-all${q}`, {
    method: 'PATCH',
  })
}

// One poll for the bell, toasts and nav red dots: { unreadCounts, recent }.
export async function fetchNotificationSummaryApi(limit = 20) {
  return apiRequest(`/v1/notifications/summary?limit=${encodeURIComponent(limit)}`, { timeoutMs: 15000 })
}

// Database backup / restore (GM only). Not via apiRequest: the download is a
// file, not JSON, and a restore must never be retried automatically.
async function backupFetch(path, options = {}) {
  const res = await fetch(`${BASE_API_URL}${path}`, {
    ...options,
    headers: { ...getAuthHeaders(), ...(options.headers || {}) },
  })
  if (!res.ok) {
    const payload = await res.json().catch(() => null)
    if (res.status === 401 && typeof window !== 'undefined') {
      clearAuthToken()
      window.dispatchEvent(new Event('triops-auth-unauthorized'))
    }
    const error = new Error(payload?.detail || res.statusText || 'Request failed.')
    error.status = res.status
    throw error
  }
  return res
}

export async function downloadDatabaseBackupApi() {
  const res = await backupFetch('/v1/backup')
  return res.blob()
}

// Replaces the whole database with the uploaded backup file.
export async function restoreDatabaseApi(file) {
  const res = await backupFetch('/v1/backup/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/gzip' },
    body: file,
  })
  return res.json()
}

// Translate API
//
// The backend tries Google, then MyMemory. On Render all of them can fail at
// once: Google blocks/rate-limits datacenter IPs and MyMemory's free quota is
// per IP, shared with every other app on that IP. So if the backend gives up,
// the browser asks Google itself, from the user's own connection (Google
// allows this: it answers with Access-Control-Allow-Origin: *).
const BROWSER_TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single'
// Keep each request URL short: a Chinese character is 9 characters once encoded.
const BROWSER_CHUNK_CHARS = 600

function splitForBrowserTranslate(text) {
  const pieces = text.split(/(?<=[.!?;\n。！？；])/)
  const chunks = []
  let current = ''
  pieces.forEach((piece) => {
    if (current && (current + piece).length > BROWSER_CHUNK_CHARS) {
      chunks.push(current)
      current = ''
    }
    // A single piece longer than a chunk (no punctuation) is cut hard.
    while (piece.length > BROWSER_CHUNK_CHARS) {
      chunks.push(piece.slice(0, BROWSER_CHUNK_CHARS))
      piece = piece.slice(BROWSER_CHUNK_CHARS)
    }
    current += piece
  })
  if (current) chunks.push(current)
  return chunks
}

async function translateInBrowser(text, target) {
  const parts = []
  for (const chunk of splitForBrowserTranslate(text)) {
    const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: target, dt: 't', q: chunk })
    const res = await fetch(`${BROWSER_TRANSLATE_URL}?${params}`)
    if (!res.ok) throw new Error(`Browser translate failed: HTTP ${res.status}`)
    const data = await res.json()
    parts.push((data?.[0] || []).map((segment) => segment?.[0] || '').join(''))
  }
  const translated = parts.join('')
  if (!translated) throw new Error('Browser translate returned nothing')
  return translated
}

export async function translateTextApi(text, target = 'en') {
  try {
    return await apiRequest('/v1/translate', {
      method: 'POST',
      body: JSON.stringify({ text, target }),
    })
  } catch (serverError) {
    try {
      return { translated: await translateInBrowser(String(text || ''), target) }
    } catch (browserError) {
      console.warn('Translation failed on the server and in the browser', serverError, browserError)
      throw serverError
    }
  }
}
