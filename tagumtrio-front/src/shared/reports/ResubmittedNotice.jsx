import { RotateCcw } from 'lucide-react'
import { useAuth } from '../../context/auth-context'
import Badge from '../ui/Badge'
import ReturnTrail from './ReturnTrail'
import { getLatestReturn, isResubmitted, returnLabel } from './report-status'

/**
 * Marks a report that was sent back before (returned by the GM / production
 * in-charge, or rejected by the next leadman) and has since been corrected and
 * resubmitted, so whoever sees it next knows why the "same" report is back.
 * Sky/blue on purpose: rose means "sent back right now".
 */
export function ResubmittedBadge({ count = 1, className = '' }) {
  const { t } = useAuth()
  const label = count > 1
    ? t('report.resubmitted.count', '{count} resubmitted').replace('{count}', count)
    : t('report.resubmitted', 'Resubmitted')
  return (
    <Badge variant="info" className={className}>
      <RotateCcw className="h-3 w-3" />
      {label}
    </Badge>
  )
}

// compact: one line for cards (latest reason only); otherwise the full history for modals.
export default function ResubmittedNotice({ report, compact = false, className = '' }) {
  const { t } = useAuth()
  if (!isResubmitted(report)) return null
  const latest = getLatestReturn(report)
  const reason = latest?.reason || t('report.return.no_reason', 'No reason was given.')

  if (compact) {
    return (
      <div className={`rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 ${className}`}>
        <span className="font-semibold text-sky-700">
          {t('report.resubmitted.after', 'Resubmitted after')} · {returnLabel(latest, t)}:
        </span>{' '}
        {reason}
      </div>
    )
  }

  const name = report.submittedByName || t('report.resubmitted.the_leadman', 'the leadman')
  return (
    <div className={`space-y-3 rounded-lg border border-sky-200 bg-sky-50 p-4 ${className}`}>
      <p className="flex items-start gap-2 text-sm font-medium text-sky-900">
        <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        {t('report.resubmitted.notice', 'This report was sent back before. {name} corrected and resubmitted it.').replace('{name}', name)}
      </p>
      <ReturnTrail report={report} tone="sky" />
    </div>
  )
}
