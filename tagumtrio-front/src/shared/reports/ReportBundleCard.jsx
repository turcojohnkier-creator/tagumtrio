import { ChevronRight } from 'lucide-react'
import Badge from '../ui/Badge'
import { useAuth } from '../../context/auth-context'
import UserAvatar from '../ui/UserAvatar'
import ProfileLink from '../profile/ProfileLink'
import ResubmittedNotice, { ResubmittedBadge } from './ResubmittedNotice'
import { getLatestReturn, getReturnReason, getStatusLabel, getStatusVariant, getSubmitterNames, isResubmitted, normalizeStatus } from './report-status'

function formatBundleDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', year: 'numeric' }).format(date)
}

// `product`: for a card that shows a single report, the first tile shows the
// product instead of a report count (always 1) and the link says "Open report".
export default function ReportBundleCard({ bundle, selected, onClick, product }) {
  const single = product !== undefined
  const { t } = useAuth()
  const reports = Array.isArray(bundle.reports) ? bundle.reports : []
  // The leadman(s) who sent these reports — shown wherever the bundle travels.
  const submitters = getSubmitterNames(reports)
  const firstSubmitter = reports.find((report) => report.submittedByName)
  // Newest return/rejection reason across the bundle, while it is sent back.
  const latestReturn = reports
    .map((report) => getReturnReason(report, t))
    .filter(Boolean)
    .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))[0] || null
  // Reports that were sent back before and are back in the flow, newest return first.
  const resubmitted = reports
    .filter(isResubmitted)
    .sort((a, b) => new Date(getLatestReturn(b)?.at || 0) - new Date(getLatestReturn(a)?.at || 0))
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative block w-full rounded-lg border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/40 ${selected ? 'border-emerald-300 bg-emerald-50/40' : 'border-zinc-200 bg-white hover:border-emerald-200'}`}
    >
      <div className="pr-12 md:flex md:items-center md:gap-5">
        <div className="min-w-0 md:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600">{t('report.bundle.daily_reports')}</p>
            {resubmitted.length > 0 ? <ResubmittedBadge count={reports.length > 1 ? resubmitted.length : 1} /> : null}
          </div>
          <h4 className="mt-1 truncate font-heading text-lg font-bold text-zinc-900">{bundle.department}</h4>
          <p className="mt-1 text-sm text-zinc-500">{formatBundleDate(bundle.reportDate || bundle.latestDate)}</p>
          {submitters.length > 0 ? (
            <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-sm text-zinc-600">
              <span className="shrink-0 text-xs uppercase tracking-wide text-zinc-400">{t('report.bundle.sent_by', 'Sent by')}</span>
              {submitters.length === 1 ? (
                <ProfileLink nested userId={firstSubmitter?.submittedBy} name={submitters[0]} className="flex min-w-0 items-center gap-1.5">
                  <UserAvatar userId={firstSubmitter?.submittedBy} name={submitters[0]} size="xs" />
                  <span className="truncate font-medium text-zinc-800">{submitters[0]}</span>
                </ProfileLink>
              ) : (
                <>
                  <UserAvatar userId={firstSubmitter?.submittedBy} name={submitters[0]} size="xs" />
                  <span className="truncate font-medium text-zinc-800">{submitters.join(', ')}</span>
                </>
              )}
            </p>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-4 md:mt-0 md:w-[64%] md:grid-cols-4">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
            <p className="text-[11px] text-zinc-400">{single ? t('report.detail.product', 'Product') : t('report.bundle.reports')}</p>
            <p className="mt-1 truncate text-sm font-semibold text-zinc-900">{single ? (product || '-') : bundle.reportCount}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
            <p className="text-[11px] text-zinc-400">{t('report.bundle.employees')}</p>
            <p className="mt-1 text-sm font-semibold text-zinc-900">{bundle.employeeCount}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
            <p className="text-[11px] text-zinc-400">{t('report.bundle.status')}</p>
            <Badge variant={getStatusVariant(bundle.status)} className="mt-1">{t(`status.${normalizeStatus(bundle.status)}`, getStatusLabel(bundle.status))}</Badge>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
            <p className="text-[11px] font-semibold text-emerald-700/70">{t('report.bundle.total_amount')}</p>
            <p className="mt-1 text-sm font-bold tabular-nums text-emerald-700">₱{Number(bundle.totalAmount || 0).toLocaleString()}</p>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-zinc-400 md:mt-0 md:min-w-[140px] md:flex-col md:items-end md:justify-center">
          <span className="flex items-center gap-1 text-emerald-600 group-hover:text-emerald-700">{single ? t('report.bundle.open_report', 'Open report') : t('report.bundle.open')} <ChevronRight className="h-3.5 w-3.5" /></span>
        </div>
      </div>
      {latestReturn ? (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
          <span className="font-semibold text-rose-700">{latestReturn.label}:</span> {latestReturn.reason}
        </div>
      ) : resubmitted.length > 0 ? (
        <ResubmittedNotice compact report={resubmitted[0]} className="mt-3" />
      ) : null}
    </button>
  )
}
