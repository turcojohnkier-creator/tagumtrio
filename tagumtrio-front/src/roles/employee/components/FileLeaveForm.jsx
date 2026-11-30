import { useState } from 'react'
import { useDialog } from '../../../context/dialog-context'
import { formatDateKey, toManilaDateKey } from '../../../lib/datetime'
import { leaveDays, maxEndDate } from '../../../lib/leave'
import Button from '../../../shared/ui/Button'

// The employee's leave request form (Leave page). One day, or two days in a
// row when the monthly allowance and HR's per-request limit allow it.
// `onDone` runs after a successful submit (the Leave page closes its pop-up).
export default function FileLeaveForm({ user, onSubmit, remainingDays, maxDaysPerRequest, onDone }) {
  const dialog = useDialog()
  const [type, setType] = useState('Sick')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const todayKey = toManilaDateKey()
  // Second day is optional and can only be the day right after the first
  // (or nothing at all when just one leave day is left this month).
  const latestEnd = maxEndDate(startDate, remainingDays, maxDaysPerRequest)
  const canPickSecondDay = Boolean(startDate) && latestEnd > startDate
  // A second day that no longer fits (e.g. remaining days dropped to 1) is ignored.
  const effectiveEnd = canPickSecondDay && endDate === latestEnd ? endDate : ''
  const selectedDays = startDate ? leaveDays(startDate, effectiveEnd || startDate) : 0

  function changeStart(value) {
    setStartDate(value)
    // The second day belongs to the old first day; pick it again.
    setEndDate('')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!user || !startDate) return
    setSubmitting(true)
    try {
      await Promise.resolve(onSubmit({
        employeeId: user.id,
        employeeName: user.name,
        leaveType: type,
        startDate,
        // One-day leave: the end is the same day.
        endDate: effectiveEnd || startDate,
        reason,
      }))
      setType('Sick')
      setStartDate('')
      setEndDate('')
      setReason('')
      onDone?.()
      dialog.success({
        title: 'Leave request submitted',
        message: 'Your leave request was sent to HR. HR checks it, the GM approves it, and HR gives the final approval.',
      })
    } catch (error) {
      dialog.error({
        title: 'Leave request failed',
        message: error?.message || 'Unable to submit leave request right now.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="text-sm font-medium text-zinc-700">Type</label>
        <select value={type} onChange={(e) => setType(e.target.value)} className="mt-1.5 w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-900 focus:border-emerald-500 focus:outline-none">
          <option>Sick</option>
          <option>Vacation</option>
          <option>Emergency</option>
        </select>
      </div>

      <div>
        <label htmlFor="leave-start" className="text-sm font-medium text-zinc-700">First day</label>
        <input
          id="leave-start"
          type="date"
          required
          min={todayKey}
          value={startDate}
          onChange={(e) => changeStart(e.target.value)}
          className="mt-1.5 w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-900 focus:border-emerald-500 focus:outline-none"
        />
      </div>
      <div>
        <label htmlFor="leave-end" className="text-sm font-medium text-zinc-700">
          Second day <span className="font-normal text-zinc-400">(optional)</span>
        </label>
        <input
          id="leave-end"
          type="date"
          disabled={!canPickSecondDay}
          // Only the day right after the first day can be picked.
          min={canPickSecondDay ? latestEnd : undefined}
          max={canPickSecondDay ? latestEnd : undefined}
          value={effectiveEnd}
          onChange={(e) => setEndDate(e.target.value === latestEnd ? e.target.value : '')}
          className="mt-1.5 w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-900 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        <p className="mt-1 text-xs text-zinc-500">
          {!startDate
            ? 'Pick the first day first.'
            : canPickSecondDay
              ? `Only ${formatDateKey(latestEnd, 'short')} can be added as a second day.`
              : 'You have 1 leave day left this month, so this request can only be 1 day.'}
        </p>
      </div>

      {startDate ? (
        <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-800 sm:col-span-2">
          This request uses <span className="font-semibold">{selectedDays} of your {remainingDays}</span> leave day{remainingDays === 1 ? '' : 's'} left this month.
        </p>
      ) : null}

      <div className="sm:col-span-2">
        <label className="text-sm font-medium text-zinc-700">Reason</label>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} className="mt-1.5 w-full rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-zinc-900 focus:border-emerald-500 focus:outline-none" />
      </div>

      <div className="flex items-center justify-end sm:col-span-2">
        <Button type="submit" disabled={submitting || !startDate}>{submitting ? 'Sending…' : 'Submit Request'}</Button>
      </div>
    </form>
  )
}
