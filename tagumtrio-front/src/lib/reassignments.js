// Leadman reassignment notifications read "<name> was reassigned to <department>."
// Group them by department so a bulk move by the GM can be shown as a tidy list.
const REASSIGNED_PATTERN = /^(.+?) was reassigned to (.+?)\.?$/

export function groupReassignments(messages) {
  const groups = new Map()
  const other = []
  messages.forEach((message) => {
    const match = REASSIGNED_PATTERN.exec(String(message || '').trim())
    if (!match) {
      if (message) other.push(message)
      return
    }
    const [, name, department] = match
    if (!groups.has(department)) groups.set(department, [])
    const names = groups.get(department)
    if (!names.includes(name)) names.push(name)
  })
  return { groups: [...groups.entries()], other }
}
