import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { ChevronRight, Search, X } from 'lucide-react'
import { useAuth } from '../../context/auth-context'
import { useAppData } from '../../context/app-data-context'
import { fetchReportHistoryApi } from '../../lib/api'
import useLiveRefresh from '../hooks/useLiveRefresh'
import { formatDateKey } from '../../lib/datetime'
import { formatProductWithUnit } from '../../lib/units'
import { receivesReports } from '../../constants/department-flow'
import { groupBatches, hasMeaningfulEntry } from '../reports/report-entry-utils'
import { getStatusLabel, getStatusVariant, normalizeStatus } from '../reports/report-status'
import DailyReportTable from '../reports/DailyReportTable'
import PageHeader from '../ui/PageHeader'
import Card from '../ui/Card'
import Badge from '../ui/Badge'
import EmptyState from '../ui/EmptyState'
import UserAvatar from '../ui/UserAvatar'
import ProfileLink from '../profile/ProfileLink'
import Portal from '../ui/Portal'

function peso(value) {
  return `₱${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
}

function uniqueJoined(values) {
  const list = Array.from(new Set(values.map((v) => String(v || '').trim()).filter(Boolean)))
  return list.length ? list.join(', ') : '—'
}

// Flatten a report into the numbers the history cards need.
function summarizeReport(report) {
  const entries = (Array.isArray(report.entries) ? report.entries : []).filter(hasMeaningfulEntry)
  const fallbackDepartment = report.department || ''
  const departments = entries.map((entry) => entry.department || entry.raw?.department || fallbackDepartment)
  const products = entries
    .map((entry) => {
      const product = entry.product || entry.raw?.product
      if (!product) return ''
      return formatProductWithUnit(product, entry.department || entry.raw?.department || fallbackDepartment)
    })
  // Quantity is shared by every worker in a batch, so count it once per batch.
  const totalPieces = groupBatches(entries, fallbackDepartment).reduce((sum, batch) => sum + batch.quantity, 0)
  const totalAmount = entries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0)

  return {
    ...report,
    status: normalizeStatus(report.status),
    entries,
    workType: uniqueJoined(departments.length ? departments : [fallbackDepartment]),
    productLabel: uniqueJoined(products),
    totalPieces,
    totalAmount,
    employeeCount: new Set(entries.map((entry) => String(entry.employeeId || entry.employeeName || entry.id || ''))).size,
  }
}

const ROLE_CONFIG = {
  employee: {
    title: 'My Work History',
    description: 'Every report you were part of — the work you did, the products, and the income it earned you.',
    emptyText: 'Once your leadman reports work you took part in, it will show up here.',
    activityLabel: () => 'Reported',
    activityDate: (r) => r.createdAt,
    amountLabel: (r) => (r.status === 'approved' ? 'Income earned' : 'Income (pending)'),
  },
  // A leadman's history has two kinds of report (see `involvement`, set on
  // load): ones they SUBMITTED to the next department, and incoming ones they
  // VERIFIED or rejected for their own department.
  leadman: {
    title: 'My Report Activity',
    description: 'Reports you submitted to the next department, and incoming reports you verified or rejected.',
    emptyText: 'Reports you submit, verify or reject will show up here.',
    hasInvolvementFilter: true,
    activityLabel: (r) => {
      if (r.involvement !== 'verified') return 'Submitted'
      return r.status === 'rejected' ? 'You rejected' : 'You verified'
    },
    activityDate: (r) => (r.involvement === 'verified' ? (r.verifiedAt || r.createdAt) : r.createdAt),
    amountLabel: () => 'Total amount',
  },
  // A leadman viewing a department at the start of the chain (e.g. Rotary):
  // nobody sends it reports, so there it only ever submits — no "Verified by me".
  leadman_submit_only: {
    title: 'My Report Activity',
    description: 'Reports you submitted to the next department, and how far each one has gone.',
    emptyText: 'Reports you submit will show up here.',
    hasInvolvementFilter: false,
    activityLabel: () => 'Submitted',
    activityDate: (r) => r.createdAt,
    amountLabel: () => 'Total amount',
  },
  production_incharge: {
    title: 'Reports I Validated',
    description: 'Reports you compiled, and whether they have been sent to and approved by the GM.',
    emptyText: 'Reports you compile from the Production dashboard will show up here.',
    activityLabel: () => 'Compiled',
    activityDate: (r) => r.compiledAt || r.createdAt,
    amountLabel: () => 'Total amount',
  },
  gm: {
    title: 'Reports I Approved',
    description: 'Reports you approved and the payroll each one released.',
    emptyText: 'Reports you approve from Consolidated Reports will show up here.',
    activityLabel: () => 'Approved',
    activityDate: (r) => r.approvedAt || r.createdAt,
    amountLabel: () => 'Payroll released',
  },
}

const inputClass = 'w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-300/40'

function DetailRow({ label, children }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
      <p className="text-[11px] text-zinc-400">{label}</p>
      <div className="mt-1 text-sm font-semibold text-zinc-900">{children}</div>
    </div>
  )
}

function HistoryDetailModal({ report, config, isEmployee, formatDateTime, onClose }) {
  if (!report) return null
  return (
    <Portal>
      <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4" onClick={onClose}>
        <div className="flex min-h-full items-center justify-center py-8">
          <div className="w-full max-w-4xl rounded-xl border border-zinc-200 bg-white shadow-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-zinc-400">{isEmployee ? 'Your work in this report' : 'Report details'}</p>
                <h3 className="mt-1 font-heading text-lg font-bold text-zinc-900">{report.department} • {report.reportDate}</h3>
                <div className="mt-2"><Badge variant={getStatusVariant(report.status)}>{getStatusLabel(report.status)}</Badge></div>
              </div>
              <button type="button" onClick={onClose} className="btn-dismiss rounded-full border border-zinc-300 bg-zinc-50 p-2 text-zinc-700 hover:bg-zinc-100" aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <DetailRow label="Type of work">{report.workType}</DetailRow>
                <DetailRow label="Product">{report.productLabel}</DetailRow>
                <DetailRow label="Quantity">{report.totalPieces.toLocaleString()}</DetailRow>
                <DetailRow label={config.amountLabel(report)}><span className="text-emerald-700">{peso(report.totalAmount)}</span></DetailRow>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <DetailRow label="Submitted by">
                  <ProfileLink userId={report.submittedBy} name={report.submittedByName} className="flex items-center gap-2">
                    <UserAvatar userId={report.submittedBy} name={report.submittedByName} size="xs" />
                    {report.submittedByName || 'Unknown'}
                  </ProfileLink>
                </DetailRow>
                <DetailRow label={config.activityLabel(report)}>{formatDateTime(config.activityDate(report))}</DetailRow>
              </div>
              <DailyReportTable entries={report.entries} fallbackDepartment={report.department} fallbackDate={report.reportDate} />
            </div>
          </div>
        </div>
      </div>
    </Portal>
  )
}

function workDateKey(report) {
  return String(report.reportDate || '').slice(0, 10)
}

function HistoryReportCard({ report, config, isEmployee, formatDateTime, onOpen }) {
  const badge = <Badge variant={getStatusVariant(report.status)}>{getStatusLabel(report.status)}</Badge>
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group block w-full rounded-lg border border-zinc-200 bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
    >
      <div className="xl:flex xl:items-center xl:gap-5">
        {/* Left: when it happened. Below xl the status badge sits at the right of this row. */}
        <div className="flex items-start justify-between gap-3 xl:block xl:w-48 xl:shrink-0">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">{config.activityLabel(report)} {formatDateTime(config.activityDate(report))}</p>
            {config.hasInvolvementFilter && report.involvement === 'verified' ? (
              <p className="mt-0.5 text-xs text-zinc-400">From {report.department} • by {report.submittedByName || 'Unknown'}</p>
            ) : null}
          </div>
          <div className="shrink-0 xl:hidden">{badge}</div>
        </div>

        <div className="mt-3 grid flex-1 grid-cols-2 gap-2 sm:grid-cols-4 xl:mt-0">
          <DetailRow label="Type of work"><span className="block truncate">{report.workType}</span></DetailRow>
          <DetailRow label="Product"><span className="block truncate">{report.productLabel}</span></DetailRow>
          <DetailRow label="Quantity">{report.totalPieces.toLocaleString()}</DetailRow>
          <DetailRow label={config.amountLabel(report)}>
            <span className={report.status === 'approved' || !isEmployee ? 'text-emerald-700' : 'text-amber-600'}>{peso(report.totalAmount)}</span>
          </DetailRow>
        </div>

        {/* Right: status badge (xl) above the View link. */}
        <div className="mt-3 flex flex-col items-end gap-2 xl:mt-0 xl:shrink-0">
          <div className="hidden xl:block">{badge}</div>
          <span className="flex items-center gap-1 text-xs text-emerald-600 group-hover:text-emerald-700">
            View <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </button>
  )
}

// Notification types that mean "your history changed" for each role.
const HISTORY_REFRESH_TYPES = {
  leadman: ['daily_report_verified', 'daily_report_approved', 'daily_report_rejected', 'daily_report_incoming'],
  employee: ['payslip_released'],
  production_incharge: ['daily_report_gm_returned', 'daily_report_ready_to_compile'],
  gm: ['daily_report_gm_pending'],
}
// Types whose red dot lives on the History nav item (cleared on visit).
const HISTORY_SEEN_TYPES = {
  leadman: ['daily_report_verified', 'daily_report_approved'],
}

export default function ReportHistory() {
  const { user } = useAuth()
  const { formatDateTime, markNotificationsSeen, selectedLeadmanDepartment } = useAppData()
  const role = user?.role
  const leadmanDepartments = Array.isArray(user?.departments) && user.departments.length > 0
    ? user.departments
    : (user?.department ? [user.department] : [])
  // The department picked in the leadman header (like every leadman page).
  // Viewing a department nobody sends reports to (e.g. Rotary) means there's
  // nothing to verify there: no "Verified by me", only submitted reports.
  const currentDepartment = selectedLeadmanDepartment || leadmanDepartments[0] || ''
  const submitOnly = role === 'leadman' && !receivesReports(currentDepartment)
  const config = ROLE_CONFIG[submitOnly ? 'leadman_submit_only' : role]
  const isEmployee = role === 'employee'

  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [department, setDepartment] = useState('all')
  const [involvement, setInvolvement] = useState('all')
  const [selectedId, setSelectedId] = useState(null)

  const toHistoryRows = (data) => {
    const myId = String(user?.id ?? '')
    return (Array.isArray(data) ? data : []).map((report) => ({
      ...summarizeReport(report),
      // Only meaningful for leadmen: did I review this report, or send it?
      involvement: myId && String(report.verifiedBy ?? '') === myId ? 'verified' : 'submitted',
    }))
  }

  useEffect(() => {
    if (!config) return undefined
    let cancelled = false
    fetchReportHistoryApi({ limit: 500 })
      .then((data) => { if (!cancelled) setReports(toHistoryRows(data)) })
      .catch((err) => { if (!cancelled) { setReports([]); setError(err?.message || 'Unable to load your history.') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, user?.id])

  // Clear this page's red dot (leadman History), then keep the list fresh in the
  // background — a failed background refresh keeps what is already shown.
  useEffect(() => {
    HISTORY_SEEN_TYPES[role]?.forEach((type) => markNotificationsSeen(type))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role])
  useLiveRefresh(
    () => fetchReportHistoryApi({ limit: 500 }).then((data) => setReports(toHistoryRows(data))).catch(() => {}),
    { types: HISTORY_REFRESH_TYPES[role] || [], clearTypes: HISTORY_SEEN_TYPES[role] || [], intervalMs: 60000, enabled: Boolean(config) }
  )

  const departmentOptions = useMemo(
    () => Array.from(new Set(reports.map((r) => String(r.department || '').trim()).filter(Boolean))).sort(),
    [reports]
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const shownInvolvement = submitOnly ? 'submitted' : involvement
    return reports.filter((r) => {
      if (department !== 'all' && String(r.department || '').trim() !== department) return false
      if (shownInvolvement !== 'all' && r.involvement !== shownInvolvement) return false
      if (!q) return true
      return [r.id, r.department, r.workType, r.productLabel, r.submittedByName, r.reportDate]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q))
    })
  }, [reports, query, department, involvement, submitOnly])

  // Cards grouped under their work date, newest day first.
  const dayGroups = useMemo(() => {
    const groups = new Map()
    visible.forEach((r) => {
      const key = workDateKey(r)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(r)
    })
    return Array.from(groups.entries())
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([key, items]) => ({ key, items, amount: items.reduce((s, r) => s + r.totalAmount, 0) }))
  }, [visible])

  const selected = useMemo(() => reports.find((r) => r.id === selectedId) || null, [reports, selectedId])

  if (!config) {
    return <EmptyState title="History unavailable" description="Your role does not take part in production reporting." />
  }

  const hasFilters = query || department !== 'all' || involvement !== 'all'
  const clearFilters = () => { setQuery(''); setDepartment('all'); setInvolvement('all') }

  return (
    <div className="space-y-6">
      <PageHeader tone="brand" eyebrow="History" title={config.title} description={config.description} />

      <Card className="space-y-4">
        {config.hasInvolvementFilter ? (
          <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-50 p-1 text-sm">
            {[
              { key: 'all', label: 'All' },
              { key: 'submitted', label: 'Submitted by me' },
              { key: 'verified', label: 'Verified by me' },
            ].map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setInvolvement(option.key)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${involvement === option.key ? 'bg-white text-emerald-700 shadow-sm' : 'text-zinc-500 hover:text-zinc-800'}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search work, product..." className={`${inputClass} pl-10`} />
          </div>
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass} aria-label="Filter by department">
            <option value="all">All departments</option>
            {departmentOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>
        {hasFilters ? (
          <button type="button" onClick={clearFilters} className="text-xs font-medium text-emerald-700 hover:text-emerald-800">
            Clear filters
          </button>
        ) : null}

        {error ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
        {loading ? <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-6 text-sm text-zinc-500">Loading your history...</div> : null}

        {!loading && !error && visible.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-dashed border-zinc-200 px-4 py-8 text-center">
            <p className="font-semibold text-zinc-800">{reports.length === 0 ? 'No history yet' : 'No reports match your filters'}</p>
            <p className="text-sm text-zinc-500">{reports.length === 0 ? config.emptyText : 'Try another department or search, or clear the filters.'}</p>
            {reports.length > 0 && hasFilters ? (
              <button type="button" onClick={clearFilters} className="text-sm font-medium text-emerald-700 hover:text-emerald-800">
                Clear filters
              </button>
            ) : null}
          </div>
        ) : null}

        {!loading && visible.length > 0 ? (
          <motion.div className="space-y-5" initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.04 } } }}>
            {dayGroups.map((group) => (
              <motion.section key={group.key} className="space-y-2" variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } } }}>
                <div className="flex items-center justify-between rounded-lg bg-zinc-100 px-3 py-2 text-sm">
                  <span className="font-semibold text-zinc-900">{group.key ? formatDateKey(group.key, 'short') : 'No date'}</span>
                  <span className="text-xs text-zinc-500">
                    {group.items.length} report{group.items.length === 1 ? '' : 's'} · <span className="font-semibold text-emerald-700">{peso(group.amount)}</span>
                  </span>
                </div>
                {group.items.map((report) => (
                  <HistoryReportCard key={report.id} report={report} config={config} isEmployee={isEmployee} formatDateTime={formatDateTime} onOpen={() => setSelectedId(report.id)} />
                ))}
              </motion.section>
            ))}
          </motion.div>
        ) : null}
      </Card>

      <HistoryDetailModal
        report={selected}
        config={config}
        isEmployee={isEmployee}
        formatDateTime={formatDateTime}
        onClose={() => setSelectedId(null)}
      />
    </div>
  )
}
