import { useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import { useAuth } from '../../context/auth-context'
import { useDialog } from '../../context/dialog-context'
import { saveLeaveAllowanceApi } from '../../lib/api'
import { toManilaDateKey } from '../../lib/datetime'
import { MAX_MONTHLY_LEAVE_DAYS } from '../../lib/leave'
import useLeaveBalance from '../hooks/useLeaveBalance'
import Badge from '../ui/Badge'
import Button from '../ui/Button'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function shiftMonth(month, delta) {
  const [year, mon] = month.split('-').map(Number)
  const index = year * 12 + (mon - 1) + delta
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

function formatMonth(month) {
  const [year, mon] = month.split('-').map(Number)
  return `${MONTH_NAMES[mon - 1] || ''} ${year}`
}

const plural = (count) => `${count} day${count === 1 ? '' : 's'}`

function Tile({ label, value }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wide text-zinc-400">{label}</div>
      <div className="mt-1 text-lg font-bold tabular-nums text-zinc-900">{value}</div>
    </div>
  )
}

/**
 * HR types the employee's leave days for the month shown. Remounted per month
 * (key) so a draft never carries over to another month or employee.
 */
function AllowanceEditor({ employeeId, employeeName, month, balance, onSaved }) {
  const dialog = useDialog()
  const [draft, setDraft] = useState(null) // null = not edited
  const [saving, setSaving] = useState(false)

  const current = balance.monthlyLeaveDays
  const value = draft ?? String(current)
  const parsed = Number(value)
  const valid = value.trim() !== '' && Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_MONTHLY_LEAVE_DAYS
  // Typing the default number for an employee on the default still pins it for
  // this month, so a later change to the company allowance won't move it.
  const canSave = valid && draft !== null && (parsed !== current || !balance.isCustom)

  function step(delta) {
    const base = Number.isInteger(parsed) ? parsed : current
    setDraft(String(Math.max(0, Math.min(MAX_MONTHLY_LEAVE_DAYS, base + delta))))
  }

  async function save(days) {
    if (saving) return
    setSaving(true)
    try {
      const result = await saveLeaveAllowanceApi(employeeId, month, days)
      onSaved(result)
      setDraft(null)
      dialog.success({
        title: 'Leave days updated',
        message: days === null
          ? `${employeeName} is back on the company allowance (${plural(Number(result?.monthlyLeaveDays ?? 0))}) for ${formatMonth(month)}.`
          : `${employeeName} gets ${plural(days)} of leave in ${formatMonth(month)}.`,
      })
    } catch (error) {
      dialog.error({ title: 'Could not save leave days', message: error?.message || 'Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  const stepButton = 'inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50'
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); if (canSave) save(parsed) }}
      className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
    >
      <div>
        <label htmlFor={`leave-days-${employeeId}`} className="text-sm text-zinc-700">Leave days this month</label>
        <div className="mt-1.5 flex items-center gap-2">
          <button type="button" className={stepButton} onClick={() => step(-1)} disabled={saving || parsed <= 0} aria-label="Decrease">
            <Minus className="h-4 w-4" />
          </button>
          <input
            id={`leave-days-${employeeId}`}
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_MONTHLY_LEAVE_DAYS}
            step={1}
            value={value}
            disabled={saving}
            onChange={(event) => setDraft(event.target.value)}
            className="h-9 w-20 rounded-lg border border-zinc-200 bg-white px-3 text-center text-sm font-semibold tabular-nums text-zinc-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:bg-zinc-50"
          />
          <button type="button" className={stepButton} onClick={() => step(1)} disabled={saving || parsed >= MAX_MONTHLY_LEAVE_DAYS} aria-label="Increase">
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!canSave || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        {balance.isCustom ? (
          <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => save(null)}>
            Use company default
          </Button>
        ) : null}
      </div>
      {!valid ? (
        <p className="w-full text-sm text-rose-600">Enter a whole number from 0 to {MAX_MONTHLY_LEAVE_DAYS}.</p>
      ) : null}
    </form>
  )
}

/**
 * An employee's leave days for one month: allowance, used and left. HR can set
 * a different allowance for this employee for the month shown.
 */
export default function LeaveDaysPanel({ employeeId, employeeName }) {
  const { user } = useAuth()
  const thisMonth = (toManilaDateKey() || '').slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const { balance, loaded, setBalance } = useLeaveBalance(employeeId, month)
  const canEdit = ['hr', 'admin'].includes(String(user?.role || '').toLowerCase())

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" size="sm" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Previous month">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[8.5rem] text-center text-sm font-semibold text-zinc-900">{formatMonth(month)}</span>
          <Button variant="secondary" size="sm" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="Next month">
            <ChevronRight className="h-4 w-4" />
          </Button>
          {month !== thisMonth ? (
            <Button variant="outline" size="sm" onClick={() => setMonth(thisMonth)}>This month</Button>
          ) : null}
        </div>
        {balance ? (
          <Badge variant={balance.isCustom ? 'info' : 'neutral'}>
            {balance.isCustom ? 'Set by HR' : `Company default (${balance.defaultDays})`}
          </Badge>
        ) : null}
      </div>

      {!loaded ? (
        <p className="mt-3 text-sm text-zinc-500">Loading leave days…</p>
      ) : !balance ? (
        <p className="mt-3 text-sm text-rose-600">Unable to load leave days for this month.</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Tile label="Allowance" value={balance.monthlyLeaveDays} />
            <Tile label="Used" value={balance.usedDays} />
            <Tile label="Left" value={balance.remainingDays} />
          </div>
          {canEdit ? (
            <AllowanceEditor
              key={`${employeeId}|${month}`}
              employeeId={employeeId}
              employeeName={employeeName}
              month={month}
              balance={balance}
              onSaved={setBalance}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
