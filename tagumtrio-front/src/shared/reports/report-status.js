import { extractNote } from './report-entry-utils'

export function normalizeStatus(value) {
  return String(value || '').trim().toLowerCase()
}

// Every time a report was sent back, oldest first:
// {byRole, byId, byName, reason, at}. byRole is 'gm' or 'production_incharge'
// for a return, or 'leadman' (plus byDepartment) for a rejection by the next
// department's leadman. Kept across resubmits.
export function getReturnHistory(report) {
  return Array.isArray(report?.returnHistory) ? report.returnHistory : []
}

export function getLatestReturn(report) {
  const history = getReturnHistory(report)
  return history.length ? history[history.length - 1] : null
}

export function returnLabel(entry, t) {
  if (entry?.byRole === 'gm') return t('report.return.by_gm', 'Returned by GM')
  if (entry?.byRole === 'production_incharge') return t('report.return.by_production_incharge', 'Returned by Production In-Charge')
  if (entry?.byRole === 'leadman') {
    return entry.byDepartment
      ? t('report.return.by_leadman', 'Rejected by {department}').replace('{department}', entry.byDepartment)
      : t('report.return.by_leadman_unknown', 'Rejected by leadman')
  }
  return t('report.return.by_unknown', 'Returned')
}

const SENT_BACK_STATUSES = ['rejected', 'returned', 'gm_returned']

// Sent back at some point, fixed by the leadman and now back in the flow.
export function isResubmitted(report) {
  return getReturnHistory(report).length > 0 && !SENT_BACK_STATUSES.includes(normalizeStatus(report?.status))
}

// Why a report was sent back, as { label, reason, at }, or null if it wasn't.
export function getReturnReason(report, t) {
  const status = normalizeStatus(report?.status)
  if (status === 'rejected') {
    const entry = getLatestReturn(report)
    if (entry?.byRole === 'leadman') {
      return { label: returnLabel(entry, t), reason: entry.reason || t('report.return.no_reason', 'No reason was given.'), at: entry.at }
    }
    // Rejected before rejections were kept in returnHistory: the reason is
    // only in the summary.
    return {
      label: report?.targetDepartment ? `Rejected by ${report.targetDepartment}` : 'Rejected',
      reason: extractNote(report?.summary) || 'No reason was given.',
      at: report?.verifiedAt || report?.createdAt || null,
    }
  }
  if (status === 'returned' || status === 'gm_returned') {
    const entry = getLatestReturn(report)
    return entry ? { label: returnLabel(entry, t), reason: entry.reason, at: entry.at } : null
  }
  return null
}

// Success message after a leadman (re)submits a report. A leadman who also
// handles the next department skips that verification step: the backend marks
// the report verified and sends it straight to production in-charge.
export function submissionMessage(report, nextDepartment) {
  const next = nextDepartment || report?.targetDepartment
  if (next && normalizeStatus(report?.status) === 'leadman_verified') {
    return `You also handle ${next}, so the report was marked verified and sent straight to the Production In-Charge.`
  }
  if (next) return `The report was sent to ${next} for verification.`
  return 'The report was sent to the Production In-Charge.'
}

// Unique names of the leadmen who submitted these reports, e.g. for a bundle card.
export function getSubmitterNames(reports = []) {
  return Array.from(new Set(
    reports.map((report) => String(report?.submittedByName || '').trim()).filter(Boolean)
  ))
}

export function getStatusLabel(status) {
  switch (normalizeStatus(status)) {
    case 'submitted':
      return 'Awaiting leadman verification'
    case 'leadman_verified':
      return 'Leadman verified'
    case 'compiled':
      return 'Compiled'
    case 'gm_submitted':
      return 'Pending GM approval'
    case 'approved':
      return 'Approved — payroll released'
    case 'rejected':
      return 'Rejected'
    case 'gm_returned':
      return 'Returned by GM'
    case 'returned':
      return 'Returned by Production In-Charge'
    case 'mixed':
      return 'Mixed statuses'
    default:
      return status || 'Unknown'
  }
}

export function getStatusVariant(status) {
  switch (normalizeStatus(status)) {
    case 'submitted':
      return 'warning'
    case 'leadman_verified':
    case 'compiled':
    case 'approved':
      return 'success'
    case 'gm_submitted':
      return 'info'
    case 'rejected':
    case 'gm_returned':
    case 'returned':
      return 'danger'
    default:
      return 'neutral'
  }
}
