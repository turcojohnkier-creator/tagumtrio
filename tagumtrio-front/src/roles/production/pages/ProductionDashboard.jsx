import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { ChevronRight, History, Search, X } from 'lucide-react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../../../context/auth-context'
import { useDialog } from '../../../context/dialog-context'
import { useAppData } from '../../../context/app-data-context'
import { fetchDailyReportsApi, markReportViewedApi } from '../../../lib/api'
import useLiveRefresh from '../../../shared/hooks/useLiveRefresh'
import DailyReportTable from '../../../shared/reports/DailyReportTable'
import ResubmittedNotice, { ResubmittedBadge } from '../../../shared/reports/ResubmittedNotice'
import { isResubmitted } from '../../../shared/reports/report-status'
import { getEntryIdentifier, getEntryLabel, groupBatches, hasMeaningfulEntry, summarizeBatches } from '../../../shared/reports/report-entry-utils'
import { formatProductWithUnit } from '../../../lib/units'
import PageHeader from '../../../shared/ui/PageHeader'
import Card from '../../../shared/ui/Card'
import Button, { LinkButton } from '../../../shared/ui/Button'
import Badge from '../../../shared/ui/Badge'
import EmptyState from '../../../shared/ui/EmptyState'
import UserAvatar from '../../../shared/ui/UserAvatar'
import ProfileLink from '../../../shared/profile/ProfileLink'
import { toManilaDateKey } from '../../../lib/datetime'

function formatReportDate(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function toDateKey(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10)
  return toManilaDateKey(date)
}

// Every worker row in a batch carries a copy of the batch's photos, so count
// photos per batch — not per row (7 workers × 5 photos showed as "35 photos").
function getReportPhotos(report) {
  return summarizeBatches(groupBatches(report?.entries, report?.department)).photos
}

function isVerifiedReportStatus(status) {
  return String(status || '').trim().toLowerCase() === 'leadman_verified'
}

function buildReportCards(reports = []) {
  return (Array.isArray(reports) ? reports : []).map((report) => {
    const entries = Array.isArray(report.entries) ? report.entries.filter(hasMeaningfulEntry) : []
    const reportDate = report.reportDate || report.report_date || report.createdAt || report.created_at || new Date().toISOString()
    const firstEntry = entries[0] || {}
    const department = report.department || firstEntry.department || 'Unknown Department'
    const product = firstEntry.product || firstEntry.raw?.product || '-'
    const quantity = firstEntry.quantity || firstEntry.raw?.quantity || '-'
    const scannedAt = report.createdAt || report.created_at || reportDate
    const employeeCount = new Set(entries.map((entry) => String(getEntryIdentifier(entry) || getEntryLabel(entry) || entry.id || ''))).size
    const photos = getReportPhotos(report)
    const isVerified = isVerifiedReportStatus(report.status)
    // Verified by the next leadman but not opened by production in-charge yet.
    const isNew = isVerified && !report.productionViewedAt
    const verificationLabel = isNew ? 'Ready to view' : isVerified ? 'Verified' : 'Not verified'
    const verificationVariant = isNew ? 'info' : isVerified ? 'success' : 'danger'

    return {
      id: report.id,
      department,
      reportDate,
      scannedAt,
      employeeCount,
      product,
      quantity,
      entries,
      photos,
      status: report.status || '',
      isVerified,
      isNew,
      verificationLabel,
      verificationVariant,
      summary: report.summary || '',
      submittedBy: report.submittedByName || report.submitted_by_name || report.submittedBy || report.submitted_by || 'Unknown',
      submittedById: report.submittedBy ?? report.submitted_by ?? null,
      // For ResubmittedNotice: sent back before, now corrected.
      submittedByName: report.submittedByName || report.submitted_by_name || '',
      returnHistory: report.returnHistory || [],
      totalAmount: entries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0),
    }
  }).sort((a, b) => new Date(b.scannedAt || 0) - new Date(a.scannedAt || 0))
}

function ReportDetailModal({ report, onClose, onPreviewPhotos, onCompile, compilingReportId }) {
  if (!report) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-full sm:max-w-2xl md:max-w-3xl lg:max-w-4xl xl:max-w-5xl rounded-xl border border-zinc-200 bg-white shadow-sm max-h-[90vh] overflow-auto">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 px-5 py-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-zinc-400">Submitted daily report</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h3 className="font-heading text-lg font-bold text-zinc-900">{report.department}</h3>
              {isResubmitted(report) ? <ResubmittedBadge /> : null}
            </div>
            <p className="mt-1 text-sm text-zinc-500">Submitted {formatReportDate(report.scannedAt)}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="btn-dismiss rounded-full border border-zinc-300 bg-zinc-50 p-2 text-zinc-700 transition-colors hover:bg-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72vh] overflow-auto px-5 py-4 space-y-4">
          <ResubmittedNotice report={report} />

          <DailyReportTable entries={report.entries} fallbackDepartment={report.department} fallbackDate={report.reportDate} />

          <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-400">Images</p>
              <p className="mt-2 text-sm text-zinc-800">{report.photos?.length || 0} photo{report.photos?.length === 1 ? '' : 's'}</p>
            </div>
            <div className="flex items-end justify-end">
              {report.photos?.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onPreviewPhotos?.(report.photos)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-900 transition-colors hover:border-zinc-300 hover:bg-white"
                >
                  Preview images
                </button>
              ) : (
                <p className="text-sm text-zinc-400">No images submitted</p>
              )}
            </div>
          </div>

          <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-400">Submitted by</p>
              <ProfileLink userId={report.submittedById} name={report.submittedBy} className="mt-2 flex items-center gap-2 text-sm text-zinc-800">
                <UserAvatar userId={report.submittedById} name={report.submittedBy} size="sm" />
                <span>{report.submittedBy || 'Unknown'}</span>
              </ProfileLink>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-400">Date and time scanned</p>
              <p className="mt-2 text-sm text-zinc-800">{formatReportDate(report.scannedAt)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-400">Total employees involved</p>
              <p className="mt-2 text-sm text-zinc-800">{report.employeeCount}</p>
            </div><div>
              <p className="text-xs uppercase tracking-wide text-zinc-400">Verification</p>
              <Badge className="mt-2" variant={report.verificationVariant}>{report.verificationLabel}</Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-zinc-200 px-5 py-4 sm:flex-row sm:justify-end sm:items-center">
          <Button type="button" variant="secondary" className="btn-dismiss" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => onCompile(report)}
            disabled={!report.isVerified || compilingReportId === report.id}
          >
            {compilingReportId === report.id ? 'Compiling...' : report.isVerified ? 'Compile' : 'Cannot compile until verified'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function ProductionDashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const dialog = useDialog()
  const { updateDailyReportStatus, markNotificationsSeen } = useAppData()
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchText, setSearchText] = useState('')
  const [selectedDepartment, setSelectedDepartment] = useState('All Departments')
  const [selectedDate, setSelectedDate] = useState('')
  const [selectedReportId, setSelectedReportId] = useState('')
  const [selectedPhotos, setSelectedPhotos] = useState([])
  const [showPhotosModal, setShowPhotosModal] = useState(false)
  const [compilingReportId, setCompilingReportId] = useState('')

  const isGm = user?.role === 'gm'

  async function loadReports(mountedRef = { current: true }) {
    setLoading(true)
    setError('')
    try {
      const remoteReports = await fetchDailyReportsApi()
      if (mountedRef.current) {
        setReports(Array.isArray(remoteReports) ? remoteReports : [])
      }
    } catch (loadError) {
      if (mountedRef.current) {
        setError(loadError?.message || 'Failed to load submitted reports.')
        setReports([])
      }
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }

  useEffect(() => {
    if (isGm) return undefined
    const mountedRef = { current: true }
    loadReports(mountedRef)
    markNotificationsSeen('daily_report_ready_to_compile')
    return () => {
      mountedRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGm])

  // Newly verified reports appear without a manual reload. Silent: no spinner,
  // and a failed background refresh keeps the list that is already shown.
  useLiveRefresh(
    () => fetchDailyReportsApi().then((remote) => { if (Array.isArray(remote)) setReports(remote) }).catch(() => {}),
    { types: ['daily_report_ready_to_compile'], clearTypes: ['daily_report_ready_to_compile'], intervalMs: 30000, enabled: !isGm }
  )

  // Opening a "Ready to view" report marks it viewed, so it shows "Verified".
  // The badge flips right away; the server records it in the background (a
  // failure just leaves it "Ready to view" after the next refresh).
  function openReport(report) {
    setSelectedReportId(report.id)
    if (!report.isNew || user?.role !== 'production_incharge') return
    const viewedAt = new Date().toISOString()
    setReports((current) => current.map((item) => (
      item.id === report.id ? { ...item, productionViewedAt: viewedAt } : item
    )))
    markReportViewedApi(report.id).catch(() => {})
  }

  async function handleCompile(report) {
    if (!report?.id) return

    const confirmed = await dialog.confirm({
      title: 'Compile report',
      message: `Move report ${report.id} into compiled reports and send it for GM review?`,
      confirmText: 'Compile',
      cancelText: 'Cancel',
    })

    if (!confirmed) return

    setCompilingReportId(report.id)
    try {
      await updateDailyReportStatus(report.id, {
        status: 'compiled',
        verifiedBy: user?.id,
        verifiedByName: user?.name || user?.fullName || user?.username,
      })
      await loadReports()
      dialog.success({
        title: 'Compiled successfully',
        message: 'The report has been moved to compiled reports and is ready for submission to GM.',
      })
      setSelectedReportId('')
      navigate('/app/production/compiled')
    } catch (compileError) {
      dialog.error({
        title: 'Compile failed',
        message: compileError?.message || 'Unable to compile the report at this time.',
      })
    } finally {
      setCompilingReportId('')
    }
  }

  // Only leadman-verified reports belong here, so the department filter and the
  // list never show a report that is still waiting for the next leadman.
  const reportCards = useMemo(
    () => buildReportCards((Array.isArray(reports) ? reports : []).filter((report) => isVerifiedReportStatus(report.status))),
    [reports]
  )
  const departments = useMemo(() => {
    return ['All Departments', ...Array.from(new Set(reportCards.map((report) => report.department).filter(Boolean))).sort()]
  }, [reportCards])
  const filteredReports = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return reportCards.filter((report) => {
      const matchesDepartment = selectedDepartment === 'All Departments' || report.department === selectedDepartment
      const matchesDate = !selectedDate || toDateKey(report.scannedAt || report.reportDate) === selectedDate

      if (!matchesDepartment || !matchesDate) return false

      if (!query) return true

      return [
        report.id,
        report.department,
        report.submittedBy,
        report.summary,
        report.product,
        report.quantity,
        report.scannedAt,
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(query))
    })
  }, [reportCards, searchText, selectedDate, selectedDepartment])

  // This page is the in-charge's work queue: only leadman-verified reports
  // that are ready to compile. Reports already compiled live on the History page.
  const visibleReports = useMemo(
    () => filteredReports.filter((report) => isVerifiedReportStatus(report.status)),
    [filteredReports]
  )

  const selectedReport = useMemo(() => filteredReports.find((report) => report.id === selectedReportId) || null, [filteredReports, selectedReportId])
  const newCount = visibleReports.filter((report) => report.isNew).length

  const totals = useMemo(() => {
    return filteredReports.reduce((accumulator, report) => {
      accumulator.reports += 1
      accumulator.employees += report.employeeCount
      return accumulator
    }, { reports: 0, employees: 0 })
  }, [filteredReports])

  // After all hooks (rules of hooks): the GM's Production link lands here.
  if (isGm) {
    return <Navigate to="/app/production/consolidated" replace />
  }

  return (
    <div className="space-y-6">
      <PageHeader
        tone="brand"
        title="Daily Production Reports"
        description={`${visibleReports.length} verified report${visibleReports.length === 1 ? '' : 's'} ready to compile${newCount > 0 ? ` · ${newCount} ready to view` : ''}.`}
        actions={user?.role === 'production_incharge' ? (
          <>
            <LinkButton to="/app/production/compiled" variant="secondary">
              View compiled reports
            </LinkButton>
            <LinkButton to="/app/history" variant="secondary">
              <History className="h-4 w-4" />
              History
            </LinkButton>
          </>
        ) : null}
      />

      <Card className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">

          <div className="grid w-full gap-3 sm:w-auto sm:grid-cols-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <input
                type="text"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Search department, product, or submitted by..."
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2.5 pl-10 pr-4 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-300/40"
              />
            </div>
            <select
              value={selectedDepartment}
              onChange={(event) => setSelectedDepartment(event.target.value)}
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-300/40"
            >
              {departments.map((department) => (
                <option key={department} value={department}>{department}</option>
              ))}
            </select>
            <input
              type="date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-300/40"
            />
          </div>
        </div>

        {error ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
        {loading ? <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-6 text-sm text-zinc-500">Loading submitted reports...</div> : null}
        {!loading && visibleReports.length === 0 ? (
          <EmptyState title="Nothing to compile" description="Reports appear here once the receiving leadman verifies them." />
        ) : null}

        {!loading && visibleReports.length > 0 ? (
          <motion.div
            className="space-y-3"
            initial="hidden" animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06 } } }}
          >
            {visibleReports.map((report) => (
              <motion.div
                key={report.id}
                variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.2, ease: 'easeOut' } } }}
              >
              <button
                type="button"
                onClick={() => openReport(report)}
                className="group relative block w-full rounded-lg border border-zinc-200 bg-white p-4 text-left transition-all hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
              >
                <div className="pr-12 md:flex md:items-center md:gap-5">
                  <div className="min-w-0 md:flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-600">Ready to compile</p>
                      {isResubmitted(report) ? <ResubmittedBadge /> : null}
                    </div>
                    <h4 className="mt-1 truncate font-heading text-lg font-bold text-zinc-900">{report.department || 'Unknown Department'}</h4>
                    <p className="mt-1 text-sm text-zinc-500">{formatReportDate(report.scannedAt)}</p>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-4 md:mt-0 md:w-[56%] md:grid-cols-4">
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
                      <p className="text-[11px] text-zinc-400">Employees</p>
                      <p className="mt-1 text-sm font-semibold text-zinc-900">{report.employeeCount}</p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
                      <p className="text-[11px] text-zinc-400">Product</p>
                      <p className="mt-1 text-sm font-semibold text-zinc-900">{report.product ? formatProductWithUnit(report.product, report.department) : '-'}</p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
                      <p className="text-[11px] text-zinc-400">Quantity</p>
                      <p className="mt-1 text-sm font-semibold text-zinc-900">{report.quantity || '-'}</p>
                    </div>
                    <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
                      <p className="text-[11px] text-zinc-400">Status</p>
                      <Badge variant={report.verificationVariant} className="mt-1">
                        {report.verificationLabel}
                      </Badge>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-end text-xs text-zinc-400 md:mt-0 md:min-w-[140px] md:flex-col md:items-end md:justify-center">
                    <span className="flex items-center gap-1 text-emerald-600 group-hover:text-emerald-700">Open report <ChevronRight className="h-3.5 w-3.5" /></span>
                  </div>
                </div>
                <ResubmittedNotice compact report={report} className="mt-3" />
              </button>
              </motion.div>
            ))}
          </motion.div>
        ) : null}
      </Card>

      <ReportDetailModal
        report={selectedReport}
        onClose={() => setSelectedReportId('')}
        onPreviewPhotos={(photos) => {
          setSelectedPhotos(Array.isArray(photos) ? photos : [])
          setShowPhotosModal(true)
        }}
        onCompile={handleCompile}
        compilingReportId={compilingReportId}
      />

      {showPhotosModal ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4">
          <div className="flex min-h-full items-center justify-center py-8">
            <div className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-sm">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-4">
                <h3 className="font-heading text-lg font-bold text-zinc-900">Report images</h3>
                <button
                  type="button"
                  onClick={() => setShowPhotosModal(false)}
                  className="btn-dismiss rounded-md px-2 py-1 text-zinc-500 hover:text-zinc-900"
                >
                  Close
                </button>
              </div>
              <div className="grid gap-3 p-5 sm:grid-cols-2">
                {selectedPhotos.map((photo, index) => (
                  <figure key={`${photo.label}-${index}`} className="overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50">
                    <img src={photo.src} alt={photo.label} className="h-64 w-full object-cover" />
                    <figcaption className="px-3 py-2 text-xs font-medium text-zinc-600">{photo.label}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
