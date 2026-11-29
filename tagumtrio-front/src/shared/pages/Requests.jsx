import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { BadgeCheck, CheckCircle, Send, XCircle } from 'lucide-react'
import { motion } from 'framer-motion'
import { useAppData } from '../../context/app-data-context'
import { useAuth } from '../../context/auth-context'
import { useDialog } from '../../context/dialog-context'
import PageHeader from '../ui/PageHeader'
import Card from '../ui/Card'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import EmptyState from '../ui/EmptyState'
import Avatar from '../ui/Avatar'
import ProfileLink from '../profile/ProfileLink'
import ReturnReasonModal from '../reports/ReturnReasonModal'
import {
  LEAVE_STATUS,
  formatLeaveRange,
  getLeaveHistory,
  getLeaveStatusLabel,
  getLeaveStatusVariant,
  leaveDays,
  normalizeLeaveStatus,
} from '../../lib/leave'

const { PENDING_HR, PENDING_GM, GM_APPROVED, APPROVED, REJECTED } = LEAVE_STATUS

// Leave goes Employee -> HR -> GM -> HR -> Employee. Each role gets the tabs
// for its own steps; `action` is what that role can do to requests in the tab.
const TABS_BY_ROLE = {
  hr: [
    { key: 'new', label: 'New', statuses: [PENDING_HR], action: 'screen', empty: 'No new leave requests' },
    { key: 'grant', label: 'Ready to grant', statuses: [GM_APPROVED], action: 'grant', empty: 'Nothing waiting to be granted' },
    { key: 'with_gm', label: 'With GM', statuses: [PENDING_GM], empty: 'No requests waiting for the GM' },
    { key: 'granted', label: 'Granted', statuses: [APPROVED], empty: 'No granted leaves yet' },
    { key: 'rejected', label: 'Rejected', statuses: [REJECTED], empty: 'No rejected requests' },
  ],
  gm: [
    { key: 'waiting', label: 'Waiting for you', statuses: [PENDING_GM], action: 'decide', empty: 'No leave requests waiting for you' },
    { key: 'approved', label: 'Approved', statuses: [GM_APPROVED, APPROVED], empty: 'No approved requests yet' },
    { key: 'rejected', label: 'Rejected', statuses: [REJECTED], empty: 'No rejected requests' },
  ],
}

// The badges each role watches; opening the page clears them.
const SEEN_TYPES_BY_ROLE = {
  hr: ['leave_request_new', 'leave_request_gm_approved', 'leave_request_gm_rejected'],
  gm: ['leave_request_forwarded'],
}

const STEP_WORDS = {
  forwarded: 'Forwarded by',
  gm_approved: 'Approved by',
  granted: 'Granted by',
  rejected: 'Rejected by',
}

function roleWord(role) {
  if (role === 'gm') return 'GM'
  if (role === 'hr') return 'HR'
  return role || ''
}

export default function Requests() {
  const {
    leaveRequests = [],
    forwardLeaveRequest,
    approveLeaveRequest,
    grantLeaveRequest,
    rejectLeaveRequest,
    formatDateTime,
    markNotificationsSeen,
    getAvatarFor,
  } = useAppData()
  const { user, t } = useAuth()
  const dialog = useDialog()

  const role = user?.role
  const tabs = TABS_BY_ROLE[role] || []
  const [tabKey, setTabKey] = useState(tabs[0]?.key)
  const [rejectTarget, setRejectTarget] = useState(null)
  const [rejecting, setRejecting] = useState(false)
  const activeTab = tabs.find((tab) => tab.key === tabKey) || tabs[0]

  useEffect(() => {
    ;(SEEN_TYPES_BY_ROLE[role] || []).forEach((type) => markNotificationsSeen(type))
  }, [role])

  const countsByTab = useMemo(() => {
    const list = Array.isArray(leaveRequests) ? leaveRequests : []
    return Object.fromEntries(tabs.map((tab) => [
      tab.key,
      list.filter((req) => tab.statuses.includes(normalizeLeaveStatus(req.status))),
    ]))
  }, [leaveRequests, role])

  if (!tabs.length) {
    return <Navigate to={role === 'hr' ? '/app/hr' : '/app'} replace />
  }

  const filteredRequests = countsByTab[activeTab.key] || []

  function requestName(req) {
    return req.employeeName || req.employee_name
  }

  function leaveTypeLabel(req) {
    const type = req.leaveType || req.leave_type
    if (!type) return type
    return t(`leave.type_${String(type).toLowerCase()}`, type)
  }

  function whenLabel(req) {
    const range = formatLeaveRange(req)
    if (!range) return null
    const days = leaveDays(req.startDate || req.start_date, req.endDate || req.end_date)
    return `${range} · ${days === 1 ? t('requests.one_day') : `${days} ${t('requests.days')}`}`
  }

  // "Forwarded by HR (Ana) Nov 29 · Approved by GM (Ben) Nov 30"
  function trailLabel(req) {
    return getLeaveHistory(req)
      .filter((entry) => STEP_WORDS[entry?.step])
      .map((entry) => {
        const who = entry.byName ? `${roleWord(entry.byRole)} (${entry.byName})` : roleWord(entry.byRole)
        return `${STEP_WORDS[entry.step]} ${who}${entry.at && formatDateTime ? ` · ${formatDateTime(entry.at)}` : ''}`
      })
  }

  async function runStep({ req, action, title, message, confirmText, doneTitle, doneMessage, failTitle }) {
    const confirmed = await dialog.confirm({
      kicker: t('ui.confirm_action'),
      title,
      message,
      confirmText,
      cancelText: t('requests.no'),
    })
    if (!confirmed) return
    try {
      await action(req.id)
      dialog.success({ kicker: t('ui.success'), title: doneTitle, message: doneMessage })
    } catch (e) {
      console.error(e)
      dialog.error({ kicker: t('ui.error'), title: failTitle, message: e?.message || t('requests.approve_failed_msg') })
    }
  }

  function handleForward(req) {
    const name = requestName(req)
    return runStep({
      req,
      action: forwardLeaveRequest,
      title: t('requests.forward_confirm_title', 'Send to the GM?'),
      message: t('requests.forward_confirm_msg', 'Forward {name}\'s leave request to the GM for approval?').replace('{name}', name),
      confirmText: t('requests.yes_forward', 'Yes, send to GM'),
      doneTitle: t('requests.forwarded_title', 'Sent to the GM'),
      doneMessage: t('requests.forwarded_msg', '{name}\'s leave request is now with the GM.').replace('{name}', name),
      failTitle: t('requests.forward_failed_title', 'Could not forward'),
    })
  }

  function handleApprove(req) {
    const name = requestName(req)
    return runStep({
      req,
      action: approveLeaveRequest,
      title: t('requests.approve_confirm_title'),
      message: t('requests.approve_confirm_msg').replace('{name}', name),
      confirmText: t('requests.yes_approve'),
      doneTitle: t('requests.approved_title'),
      doneMessage: t('requests.gm_approved_msg', 'Approved. HR will now grant {name}\'s leave.').replace('{name}', name),
      failTitle: t('requests.approve_failed_title'),
    })
  }

  function handleGrant(req) {
    const name = requestName(req)
    return runStep({
      req,
      action: grantLeaveRequest,
      title: t('requests.grant_confirm_title', 'Grant this leave?'),
      message: t('requests.grant_confirm_msg', 'The GM approved this. Give {name} permission for the leave?').replace('{name}', name),
      confirmText: t('requests.yes_grant', 'Yes, grant leave'),
      doneTitle: t('requests.granted_title', 'Leave granted'),
      doneMessage: t('requests.granted_msg', '{name} has been told their leave is approved.').replace('{name}', name),
      failTitle: t('requests.grant_failed_title', 'Could not grant leave'),
    })
  }

  // The reason modal doubles as the confirmation step; a reason is required.
  async function handleReject(req, reason) {
    setRejecting(true)
    try {
      await rejectLeaveRequest(req.id, reason)
      setRejectTarget(null)
      dialog.success({
        kicker: t('ui.success'),
        title: t('requests.rejected_title'),
        message: t('requests.rejected_msg').replace('{name}', requestName(req)),
      })
    } catch (e) {
      console.error(e)
      dialog.error({
        kicker: t('ui.error'),
        title: t('requests.reject_failed_title'),
        message: e?.message || t('requests.reject_failed_msg'),
      })
    } finally {
      setRejecting(false)
    }
  }

  function renderActions(req) {
    if (activeTab.action === 'screen') {
      return (
        <>
          <Button variant="successOutline" size="sm" onClick={() => handleForward(req)}><Send className="w-4 h-4" />{t('requests.forward', 'Send to GM')}</Button>
          <Button variant="dangerOutline" size="sm" onClick={() => setRejectTarget(req)}><XCircle className="w-4 h-4" />{t('requests.reject')}</Button>
        </>
      )
    }
    if (activeTab.action === 'decide') {
      return (
        <>
          <Button variant="successOutline" size="sm" onClick={() => handleApprove(req)}><CheckCircle className="w-4 h-4" />{t('requests.approve')}</Button>
          <Button variant="dangerOutline" size="sm" onClick={() => setRejectTarget(req)}><XCircle className="w-4 h-4" />{t('requests.reject')}</Button>
        </>
      )
    }
    if (activeTab.action === 'grant') {
      return <Button variant="successOutline" size="sm" onClick={() => handleGrant(req)}><BadgeCheck className="w-4 h-4" />{t('requests.grant', 'Grant leave')}</Button>
    }
    return <div className="text-sm font-medium text-zinc-400 px-4">{getLeaveStatusLabel(req.status)}</div>
  }

  return (
    <div className="space-y-6">
      <PageHeader tone="brand" title={t('requests.title')} />

      <div className="flex flex-wrap overflow-hidden rounded-full border border-emerald-200 bg-emerald-50/60 w-fit">
        {tabs.map((tab) => {
          const count = (countsByTab[tab.key] || []).length
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setTabKey(tab.key)}
              className={`px-4 py-2 text-sm font-semibold transition-colors ${activeTab.key === tab.key ? 'bg-emerald-600 text-white shadow-sm' : 'text-emerald-700 hover:bg-white/60'}`}
            >
              {t(`requests.tab_${role}_${tab.key}`, tab.label)}
              {tab.action && count > 0 ? <span className="ml-1.5 tabular-nums">({count})</span> : null}
            </button>
          )
        })}
      </div>

      <motion.div
        key={activeTab.key}
        className="grid grid-cols-1 gap-4"
        initial="hidden"
        animate="show"
        variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06 } } }}
      >
        {filteredRequests.length > 0 ? (
          filteredRequests.map((req) => {
            const status = normalizeLeaveStatus(req.status)
            const when = whenLabel(req)
            const trail = trailLabel(req)
            return (
              <motion.div key={req.id} variants={{ hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: 'easeOut' } } }}>
              <Card className="flex flex-col md:flex-row gap-4 justify-between items-start md:items-center">
                <div className="flex gap-4">
                  <ProfileLink userId={req.employeeId ?? req.employee_id} name={requestName(req)} className="self-start rounded-full">
                    <Avatar name={requestName(req)} src={getAvatarFor?.(req.employeeId ?? req.employee_id, requestName(req))} size="lg" />
                  </ProfileLink>
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h3 className="font-heading text-lg font-bold text-zinc-900">
                        <ProfileLink userId={req.employeeId ?? req.employee_id} name={requestName(req)}>{requestName(req)}</ProfileLink>
                      </h3>
                      <Badge variant={getLeaveStatusVariant(status)}>{getLeaveStatusLabel(status)}</Badge>
                    </div>
                    <div className="text-sm text-zinc-500 mt-1 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                      <span><strong className="text-zinc-700">{t('requests.type')}:</strong> {leaveTypeLabel(req)}</span>
                      {when ? (
                        <>
                          <span className="hidden sm:inline text-zinc-600">•</span>
                          <span><strong className="text-zinc-700">{t('requests.leave_dates', 'Leave')}:</strong> {when}</span>
                        </>
                      ) : null}
                      <span className="hidden sm:inline text-zinc-600">•</span>
                      <span><strong className="text-zinc-700">{t('requests.requested')}:</strong> {formatDateTime ? formatDateTime(req.requestedAt || req.requested_at) : (req.requestedAt || req.requested_at)}</span>
                    </div>
                    {req.reason && <p className="text-sm text-zinc-700 mt-2 bg-zinc-50 p-2 rounded border border-zinc-200/50">{req.reason}</p>}
                    {status === REJECTED && req.note ? (
                      <p className="text-sm text-rose-900 mt-2 bg-rose-50 p-2 rounded border border-rose-200/60">
                        <span className="font-semibold text-rose-700">{t('requests.rejection_reason')}:</span> {req.note}
                      </p>
                    ) : null}
                    {trail.length ? (
                      <ul className="mt-2 space-y-0.5 text-xs text-zinc-500">
                        {trail.map((line) => <li key={line}>{line}</li>)}
                      </ul>
                    ) : null}
                  </div>
                </div>

                <div className="flex gap-3 w-full md:w-auto mt-4 md:mt-0">
                  {renderActions(req)}
                </div>
              </Card>
              </motion.div>
            )
          })
        ) : (
          <EmptyState title={t(`requests.empty_${role}_${activeTab.key}`, activeTab.empty)} />
        )}
      </motion.div>

      {rejectTarget ? (
        <ReturnReasonModal
          title={t('requests.reject_confirm_title')}
          description={t('requests.reject_confirm_msg').replace('{name}', requestName(rejectTarget))}
          label={t('requests.reject_reason_label')}
          placeholder={t('requests.reject_reason_placeholder')}
          confirmLabel={t('requests.yes_reject')}
          loading={rejecting}
          onConfirm={(reason) => handleReject(rejectTarget, reason)}
          onCancel={() => setRejectTarget(null)}
        />
      ) : null}
    </div>
  )
}
