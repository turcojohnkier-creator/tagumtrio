import { groupReassignments } from '../../lib/reassignments'

// Body of the "employee reassigned" dialog. The GM can move many people at once,
// so instead of one run-on paragraph the names are grouped under each department.
export default function ReassignmentSummary({ messages }) {
  const { groups, other } = groupReassignments(messages)

  return (
    <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
      {groups.map(([department, names]) => (
        <section key={department} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{department}</p>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700">
              {names.length}
            </span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {names.map((name) => (
              <li key={name} className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-sm text-slate-800">
                {name}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {other.map((message, index) => (
        <p key={`other-${index}`}>{message}</p>
      ))}
    </div>
  )
}
