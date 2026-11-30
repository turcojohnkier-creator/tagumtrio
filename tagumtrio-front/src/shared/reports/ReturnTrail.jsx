import { Undo2 } from 'lucide-react'
import { useAuth } from '../../context/auth-context'
import { getReturnHistory, returnLabel } from './report-status'

function formatWhen(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/**
 * Every time a report was sent back (GM -> production in-charge,
 * production in-charge -> leadman), newest first, so whoever holds it now
 * can see who returned it and why.
 */
// rose: the report is sent back right now. sky: it was sent back before and
// has since been corrected and resubmitted (history only).
const TONES = {
  rose: { box: 'border-rose-200 bg-rose-50', head: 'text-rose-600', meta: 'text-rose-500', body: 'text-rose-900' },
  sky: { box: 'border-sky-200 bg-white', head: 'text-sky-700', meta: 'text-sky-600', body: 'text-zinc-800' },
}

export default function ReturnTrail({ report, history, limit, tone = 'rose', className = '' }) {
  const { t } = useAuth()
  const items = (history || getReturnHistory(report)).slice().reverse()
  const shown = limit ? items.slice(0, limit) : items
  if (shown.length === 0) return null
  const c = TONES[tone] || TONES.rose

  return (
    <div className={`space-y-2 ${className}`}>
      {shown.map((entry, index) => (
        <div key={`${entry.at || ''}-${index}`} className={`rounded-lg border px-4 py-3 ${c.box}`}>
          <p className={`flex flex-wrap items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide ${c.head}`}>
            <Undo2 className="h-3.5 w-3.5" />
            {returnLabel(entry, t)}
            {entry.byName ? <span className={`font-medium normal-case tracking-normal ${c.meta}`}>· {entry.byName}</span> : null}
            {entry.at ? <span className={`font-medium normal-case tracking-normal ${c.meta}`}>· {formatWhen(entry.at)}</span> : null}
          </p>
          <p className={`mt-1 whitespace-pre-line text-sm font-medium ${c.body}`}>{entry.reason || t('report.return.no_reason', 'No reason was given.')}</p>
        </div>
      ))}
    </div>
  )
}
