import { useState } from 'react'
import { Image as ImageIcon, X } from 'lucide-react'
import { AnimatePresence, motion } from 'framer-motion'
import Portal from '../ui/Portal'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import UserAvatar from '../ui/UserAvatar'
import ProfileLink from '../profile/ProfileLink'
import { useAuth } from '../../context/auth-context'
import DailyReportTable from './DailyReportTable'
import ReturnTrail from './ReturnTrail'
import ResubmittedNotice, { ResubmittedBadge } from './ResubmittedNotice'
import { getReportPhotos, withoutRowCount } from './report-entry-utils'
import { formatProductWithUnit } from '../../lib/units'
import { getLatestReturn, getReturnReason, getStatusLabel, getStatusVariant, isResubmitted, normalizeStatus } from './report-status'

function formatDateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString()
}

// `actions`: optional [{ key, label, loadingLabel, loading, disabled, variant, onClick }] for the footer.
export default function ReportDetailModal({ report, onClose, actions = [] }) {
  const { t } = useAuth()
  const [previewPhotos, setPreviewPhotos] = useState(null)
  if (!report) return null

  const entries = Array.isArray(report.entries) ? report.entries : []
  const firstEntry = entries[0] || {}
  const totalAmount = entries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0)
  const employeeCount = new Set(entries.map((entry) => String(entry.employeeId ?? entry.employeeName ?? ''))).size
  const photos = getReportPhotos(entries)
  const resubmitted = isResubmitted(report)
  // Rejections are in returnHistory (shown by ReturnTrail) since they were
  // added there; older ones only have their reason in the summary.
  const legacyRejection = normalizeStatus(report.status) === 'rejected' && getLatestReturn(report)?.byRole !== 'leadman'
    ? getReturnReason(report, t)
    : null

  return (
    <Portal>
      <div className="fixed inset-0 z-[80] overflow-y-auto p-4">
        <motion.div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        />
        <div className="relative flex min-h-full items-center justify-center">
        <motion.div
          className="relative z-10 w-full max-w-4xl max-h-[85vh] overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-sm"
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
        >
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-zinc-200 bg-white px-5 py-4">
            <div>
              <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.daily_report')}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h3 className="font-heading text-lg font-bold text-zinc-900">{report.department || t('report.detail.unknown_department')}</h3>
                <Badge variant={getStatusVariant(report.status)}>{t(`status.${normalizeStatus(report.status)}`, getStatusLabel(report.status))}</Badge>
                {resubmitted ? <ResubmittedBadge /> : null}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-zinc-500">
                <span>{t('report.detail.submitted_by')}</span>
                <ProfileLink userId={report.submittedBy} name={report.submittedByName} className="inline-flex items-center gap-1.5">
                  <UserAvatar userId={report.submittedBy} name={report.submittedByName} size="xs" />
                  <span>{report.submittedByName || report.submittedBy || t('report.detail.unknown')}</span>
                </ProfileLink>
                <span>• {formatDateTime(report.createdAt || report.created_at || report.reportDate)}</span>
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="btn-dismiss rounded-full border border-zinc-300 bg-zinc-50 p-2 text-zinc-700 transition-colors hover:bg-zinc-100">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="px-5 py-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.employees_involved')}</p>
                <p className="mt-2 font-heading text-2xl font-bold text-zinc-900">{employeeCount}</p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.product')}</p>
                <p className="mt-2 font-heading text-lg font-bold text-zinc-900">{firstEntry.product ? formatProductWithUnit(firstEntry.product, firstEntry.department || report.department) : '-'}</p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.quantity')}</p>
                <p className="mt-2 font-heading text-lg font-bold text-zinc-900">{firstEntry.quantity || '-'}</p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.total_amount')}</p>
                <p className="mt-2 text-lg font-semibold text-emerald-700">₱{totalAmount.toLocaleString()}</p>
              </div>
            </div>

            {/* Sent back before and corrected: history in sky. Sent back now: rose. */}
            {resubmitted ? <ResubmittedNotice report={report} /> : <ReturnTrail report={report} />}

            {legacyRejection ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-rose-600">{legacyRejection.label}</p>
                <p className="mt-1 whitespace-pre-line text-sm font-medium text-rose-900">{legacyRejection.reason}</p>
              </div>
            ) : null}

            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
              <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.notes')}</p>
              <p className="mt-2 text-sm text-zinc-800">{withoutRowCount(report.summary) || t('report.detail.no_notes')}</p>
            </div>

            <div className="grid gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-wide text-zinc-400">{t('report.detail.images')}</p>
                <p className="mt-2 text-sm text-zinc-800">{photos.length} photo{photos.length === 1 ? '' : 's'}</p>
              </div>
              <div className="flex items-end justify-end">
                {photos.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setPreviewPhotos(photos)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-zinc-50 px-4 py-2 text-sm font-medium text-zinc-900 transition-colors hover:border-zinc-300 hover:bg-white"
                  >
                    <ImageIcon className="h-4 w-4" />
                    {t('report.detail.preview_images')}
                  </button>
                ) : (
                  <p className="text-sm text-zinc-400">{t('report.detail.no_images')}</p>
                )}
              </div>
            </div>

            <DailyReportTable entries={entries} fallbackDepartment={report.department} fallbackDate={report.reportDate || report.report_date} />
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-zinc-200 px-5 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
            <Button type="button" variant="secondary" className="btn-dismiss" onClick={onClose}>
              {t('report.detail.close')}
            </Button>
            {actions.map((action, index) => (
              <Button key={action.key || index} type="button" variant={action.variant || 'primary'} disabled={action.disabled} onClick={action.onClick}>
                {action.loading ? action.loadingLabel || t('report.modal.working') : action.label}
              </Button>
            ))}
          </div>
        </motion.div>
        </div>
      </div>

      {/* Nested photo preview modal */}
      <AnimatePresence>
        {previewPhotos && (
          <div className="fixed inset-0 z-[90] overflow-y-auto p-4">
            <motion.div
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setPreviewPhotos(null)}
            />
            <div className="relative flex min-h-full items-center justify-center">
            <motion.div
              className="relative z-10 max-h-[85vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-sm"
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              <div className="sticky top-0 z-10 mb-4 flex items-center justify-between bg-white px-6 pt-6">
                <h3 className="font-heading text-lg font-bold text-zinc-900">{t('report.detail.report_images')}</h3>
                <button type="button" onClick={() => setPreviewPhotos(null)} className="btn-dismiss rounded-md px-2 py-1 text-zinc-500 hover:text-zinc-900">{t('report.detail.close')}</button>
              </div>
              <div className="grid grid-cols-2 gap-4 px-6 pb-6 md:grid-cols-4">
                {previewPhotos.map((photo, index) => (
                  <div key={index} className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
                    <img src={photo} alt={`Report ${index + 1}`} className="h-40 w-full object-cover" />
                  </div>
                ))}
              </div>
            </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  )
}
