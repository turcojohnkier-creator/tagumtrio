import { useEffect, useMemo, useState } from 'react'
import { Calendar as CalendarIcon, CheckCircle2, Clock, FileText, Hourglass, Plus, X, XCircle } from 'lucide-react'
import { motion } from 'framer-motion'
import { useAuth } from '../../../context/auth-context'
import { useAppData } from '../../../context/app-data-context'
import { toManilaDateKey } from '../../../lib/datetime'
import useLeavePolicy from '../../../shared/hooks/useLeavePolicy'
import useLeaveBalance from '../../../shared/hooks/useLeaveBalance'
import Card, { SectionTitle } from '../../../shared/ui/Card'
import EmptyState from '../../../shared/ui/EmptyState'
import Badge from '../../../shared/ui/Badge'
import { LEAVE_STATUS, getLeaveStatusLabel, getLeaveStatusVariant, getRejectedByRole, isLeaveInProgress, leaveDays, normalizeLeaveStatus } from '../../../lib/leave'
import Portal from '../../../shared/ui/Portal'
import FileLeaveForm from '../components/FileLeaveForm'

const listV = { hidden: {}, show: { transition: { staggerChildren: 0.06 } } }
const itemV = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } } }
const widgetV = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: 'easeOut' } } }

function LeaveWidget({ icon: Icon, iconClassName, value, label, hint }) {
  return (
    <div className="h-full rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className={`flex h-9 w-9 items-center justify-center rounded-full ${iconClassName}`}>
        <Icon className="h-4.5 w-4.5" />
      </div>
      <p className="mt-3 font-heading text-2xl font-bold text-zinc-900">{value}</p>
      <p className="mt-1 text-sm font-medium text-zinc-700">{label}</p>
      {hint ? <p className="mt-0.5 text-xs text-zinc-400">{hint}</p> : null}
    </div>
  )
}

export default function MyLeaves() {
  const { user } = useAuth()
  const { monthlyLeaveDays: defaultLeaveDays, maxDaysPerRequest } = useLeavePolicy()
  const { getEmployeeLeaveRequests, submitLeaveRequest, formatDateTime, markNotificationsSeen } = useAppData()
  const [activeTab, setActiveTab] = useState('approved-leaves')
  // The leave form opens in a pop-up from the "+" tile, like Create Report.
  const [filing, setFiling] = useState(false)
  // Read the clock once per visit; "time left on leave" doesn't need to tick.
  const [nowMs] = useState(() => Date.now())

  useEffect(() => {
    markNotificationsSeen('leave_request_status')
  }, [])

  const leaveRequests = getEmployeeLeaveRequests(user?.id)

  const approvedLeaves = useMemo(() => leaveRequests.filter((request) => normalizeLeaveStatus(request.status) === LEAVE_STATUS.APPROVED), [leaveRequests])
  // Still moving through HR -> GM -> HR.
  const pendingLeaves = useMemo(() => leaveRequests.filter((request) => isLeaveInProgress(request.status)), [leaveRequests])
  const rejectedLeaves = useMemo(() => leaveRequests.filter((request) => normalizeLeaveStatus(request.status) === LEAVE_STATUS.REJECTED), [leaveRequests])

  // "This month" in Philippine time ("YYYY-MM"), the same as the backend.
  const todayKey = toManilaDateKey()
  const thisMonthKey = (todayKey || '').slice(0, 7)
  // HR may give this employee a different number of days this month.
  const { balance } = useLeaveBalance(user?.id, thisMonthKey)
  const monthlyLeaveDays = Number(balance?.monthlyLeaveDays ?? defaultLeaveDays)
  // Rejected requests give their days back, so they don't count (same rule as the backend).
  const requestsThisMonth = leaveRequests.filter((request) => {
    if (String(request.status || '').toLowerCase() === 'rejected') return false
    const requestedKey = toManilaDateKey(request.requestedAt || request.requested_at)
    return Boolean(requestedKey) && requestedKey.slice(0, 7) === thisMonthKey
  })
  // Every leave day uses one of the month's attempts (a 2-day request uses both).
  const daysOf = (request) => leaveDays(request.startDate || request.start_date, request.endDate || request.end_date)
  const usedThisMonth = requestsThisMonth.reduce((sum, request) => sum + daysOf(request), 0)
  const remainingThisMonth = Math.max(0, monthlyLeaveDays - usedThisMonth)
  const limitReached = remainingThisMonth <= 0
  const plural = (count) => `${count} leave day${count === 1 ? '' : 's'}`
  // Wording follows the allowance HR sets (Settings > Leave allowance).
  const leaveHint = monthlyLeaveDays <= 0
    ? 'Leave requests are currently not available.'
    : monthlyLeaveDays === 1 || maxDaysPerRequest <= 1
      ? `You get ${plural(monthlyLeaveDays)} a month. Each request is 1 day.`
      : `You get ${plural(monthlyLeaveDays)} a month. Each request is 1 day, or ${maxDaysPerRequest} days in a row.`
  const limitMessage = monthlyLeaveDays <= 0
    ? 'Leave requests are currently not available. Please check with HR.'
    : `You've used all ${plural(monthlyLeaveDays)} for this month. You can file again next month.`

  const typeBreakdown = requestsThisMonth.reduce((accumulator, request) => {
    const key = String(request.leaveType || 'Other').toLowerCase()
    accumulator[key] = (accumulator[key] || 0) + daysOf(request)
    return accumulator
  }, {})
  const typeSummary = Object.entries(typeBreakdown).map(([key, days]) => `${days} ${key} day${days === 1 ? '' : 's'}`).join(' · ')

  const activeLeave = leaveRequests.find((request) => (
    String(request.status).toLowerCase() === 'approved'
    && request.startDate
    && request.endDate
    && todayKey >= request.startDate
    && todayKey <= request.endDate
  ))
  const approvedHint = activeLeave
    ? `On ${String(activeLeave.leaveType || '').toLowerCase()} leave until ${activeLeave.endDate}`.replace('On  leave', 'On leave')
    : 'Leave requests HR has approved'

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-2xl font-bold text-zinc-900">Leave</h2>
        <p className="mt-1 text-sm text-zinc-500">Check your leave days, apply for leave, and track your requests.</p>
      </div>

      <motion.div
        className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        initial="hidden"
        animate="show"
        variants={{ hidden: {}, show: { transition: { staggerChildren: 0.08 } } }}
      >
        <motion.div variants={widgetV}>
          <LeaveWidget icon={CalendarIcon} iconClassName="bg-violet-50 text-violet-600" value={`${remainingThisMonth} / ${monthlyLeaveDays}`} label="Leave Days Left" hint={usedThisMonth > 0 ? `${typeSummary} used this month` : 'No leave used yet this month'} />
        </motion.div>
        <motion.div variants={widgetV}>
          <LeaveWidget icon={Clock} iconClassName="bg-amber-50 text-amber-600" value={pendingLeaves.length} label="Requests in Progress" hint="With HR or the GM" />
        </motion.div>
        <motion.div variants={widgetV}>
          <LeaveWidget icon={CheckCircle2} iconClassName="bg-emerald-50 text-emerald-600" value={approvedLeaves.length} label="Approved Leave" hint={approvedHint} />
        </motion.div>
      </motion.div>

      <Card>
        <SectionTitle icon={FileText} hint={leaveHint}>
          Apply a Leave
        </SectionTitle>
        {limitReached ? (
          <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {limitMessage}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => setFiling(true)}
          disabled={limitReached}
          aria-label="Apply a leave"
          className="group flex h-48 w-full flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 text-emerald-700 transition-colors hover:border-emerald-500 hover:bg-emerald-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-500/30 disabled:cursor-not-allowed disabled:border-zinc-300 disabled:bg-zinc-50 disabled:text-zinc-400"
        >
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm transition-transform group-hover:scale-105 group-disabled:scale-100 group-disabled:bg-zinc-300">
            <Plus className="h-12 w-12" strokeWidth={2.5} />
          </span>
          <span className="text-base font-semibold">Apply a leave</span>
          {!limitReached ? (
            <span className="text-sm text-emerald-700/80">
              {remainingThisMonth} of {plural(monthlyLeaveDays)} left this month
            </span>
          ) : null}
        </button>
      </Card>

      {filing ? (
        <Portal>
          <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4">
            <div className="flex min-h-full items-center justify-center py-8">
              <div className="w-full max-w-xl rounded-xl border border-zinc-200 bg-white shadow-sm">
                <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-zinc-400">Leave request</p>
                    <h3 className="mt-0.5 font-heading text-lg font-bold text-zinc-900">Apply a leave</h3>
                  </div>
                  <button type="button" onClick={() => setFiling(false)} aria-label="Close" className="btn-dismiss rounded-full border border-zinc-300 bg-zinc-50 p-2 text-zinc-700 hover:bg-zinc-100">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="max-h-[78vh] overflow-auto p-6">
                  <FileLeaveForm
                    user={user}
                    onSubmit={submitLeaveRequest}
                    remainingDays={remainingThisMonth}
                    maxDaysPerRequest={maxDaysPerRequest}
                    onDone={() => setFiling(false)}
                  />
                </div>
              </div>
            </div>
          </div>
        </Portal>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-200 px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('approved-leaves')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all ${activeTab === 'approved-leaves' ? 'bg-emerald-600 text-white shadow-sm' : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300'}`}
            >
              <CheckCircle2 className="h-4 w-4" /> Approved
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pending-leaves')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all ${activeTab === 'pending-leaves' ? 'bg-amber-500 text-white shadow-sm' : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300'}`}
            >
              <Hourglass className="h-4 w-4" /> In progress
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rejected-leaves')}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all ${activeTab === 'rejected-leaves' ? 'bg-rose-500 text-white shadow-sm' : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300'}`}
            >
              <XCircle className="h-4 w-4" /> Rejected
            </button>
          </div>
        </div>

        {activeTab === 'approved-leaves' && (
          <div className="p-6">
            <h3 className="flex items-center gap-2 font-heading text-base font-bold text-zinc-900"><CheckCircle2 className="w-5 h-5 text-emerald-600" /> Approved Leaves</h3>
            {approvedLeaves.length === 0 ? (
              <EmptyState className="mt-4" title="No approved leaves yet" />
            ) : (
              <motion.div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" variants={listV} initial="hidden" animate="show">
                {approvedLeaves.map((request) => (
                  <motion.div key={request.id} variants={itemV} className="rounded-lg border border-zinc-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-zinc-900">{request.leaveType || 'Leave'}</p>
                        <p className="mt-1 text-xs text-zinc-500">{formatDateTime(request.requestedAt || request.createdAt || nowMs)}</p>
                      </div>
                      <Badge variant="success">Leave granted</Badge>
                    </div>
                    <div className="mt-4 space-y-2 border-t border-zinc-100 pt-3 text-sm text-zinc-700">
                      <p><span className="text-zinc-400">Date range:</span> {request.startDate || request.start_date || '—'} to {request.endDate || request.end_date || '—'}</p>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </div>
        )}

        {activeTab === 'pending-leaves' && (
          <div className="p-6">
            <h3 className="flex items-center gap-2 font-heading text-base font-bold text-zinc-900"><Hourglass className="w-5 h-5 text-amber-600" /> In Progress</h3>
            <p className="mt-1 text-sm text-zinc-500">Your request goes to HR, then the GM, then back to HR, who gives the final approval.</p>
            {pendingLeaves.length === 0 ? (
              <EmptyState className="mt-4" title="No leave requests in progress" />
            ) : (
              <motion.div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" variants={listV} initial="hidden" animate="show">
                {pendingLeaves.map((request) => (
                  <motion.div key={request.id} variants={itemV} className="rounded-lg border border-zinc-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-zinc-900">{request.leaveType || 'Leave'}</p>
                      <Badge variant={getLeaveStatusVariant(request.status)}>{getLeaveStatusLabel(request.status)}</Badge>
                    </div>
                    <p className="mt-4 border-t border-zinc-100 pt-3 text-sm text-zinc-700">{request.startDate || request.start_date || '—'} to {request.endDate || request.end_date || '—'}</p>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </div>
        )}

        {activeTab === 'rejected-leaves' && (
          <div className="p-6">
            <h3 className="flex items-center gap-2 font-heading text-base font-bold text-zinc-900"><XCircle className="w-5 h-5 text-rose-600" /> Rejected Leaves</h3>
            {rejectedLeaves.length === 0 ? (
              <EmptyState className="mt-4" title="No rejected leaves yet" />
            ) : (
              <motion.div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" variants={listV} initial="hidden" animate="show">
                {rejectedLeaves.map((request) => (
                  <motion.div key={request.id} variants={itemV} className="rounded-lg border border-zinc-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-zinc-900">{request.leaveType || 'Leave'}</p>
                      </div>
                      <Badge variant="danger">Rejected</Badge>
                    </div>
                    <div className="mt-4 space-y-2 border-t border-zinc-100 pt-3 text-sm text-zinc-700">
                      <p><span className="text-zinc-400">Date range:</span> {request.startDate || request.start_date || '—'} to {request.endDate || request.end_date || '—'}</p>
                      {getRejectedByRole(request) ? (
                        <p><span className="text-zinc-400">Rejected by:</span> {getRejectedByRole(request) === 'gm' ? 'GM' : 'HR'}</p>
                      ) : null}
                      <p><span className="text-zinc-400">Reason for rejection:</span> {request.note || 'No reason provided'}</p>
                    </div>
                  </motion.div>
                ))}
              </motion.div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
