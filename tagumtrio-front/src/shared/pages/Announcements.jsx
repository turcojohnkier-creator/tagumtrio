import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Languages } from 'lucide-react'
import { useAuth } from '../../context/auth-context'
import { useAppData } from '../../context/app-data-context'
import { translateTextApi } from '../../lib/api'
import { formatRole } from '../../lib/roles'
import AnnouncementPost from '../ui/AnnouncementPost'
import PageHeader from '../ui/PageHeader'
import EmptyState from '../ui/EmptyState'

const listVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06 } },
}
const itemVariants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: 'easeOut' } },
}

// A translation is kept per announcement *and* its text, so an edited
// announcement is translated again instead of showing the old wording.
function translationKey(announcement, target) {
  return `${announcement.id}|${target}|${announcement.title || ''}|${announcement.body || ''}`
}

// Pinned posts first, then the rest from top to bottom (the order they're shown).
function translationOrder(announcements) {
  const list = Array.isArray(announcements) ? announcements : []
  return [...list.filter((a) => a.pinned), ...list.filter((a) => !a.pinned)]
}

// Read-only announcements feed for every non-GM role. The backend already filters
// the list down to announcements targeted at the viewer's role.
export default function Announcements() {
  const { user, language, t } = useAuth()
  const { announcements = [], updateAnnouncement, markNotificationsSeen } = useAppData()
  const target = language === 'zh' ? 'zh-CN' : 'en'

  const [translations, setTranslations] = useState({}) // key -> { title, body }
  const [failedKeys, setFailedKeys] = useState(() => new Set())
  const [showTranslated, setShowTranslated] = useState(false)
  const [progress, setProgress] = useState(null) // { done, total } while translating
  const cancelledRef = useRef(false)

  useEffect(() => {
    markNotificationsSeen('announcement_new')
    cancelledRef.current = false
    // Stop the translation queue if the user leaves the page.
    return () => { cancelledRef.current = true }
  }, [])

  function handleTogglePin(announcement) {
    updateAnnouncement(announcement.id, { pinned: !announcement.pinned }).catch(() => {})
  }

  // One request at a time (title, then body, then the next post), so the free
  // translation service isn't hit with a burst it might block. Each post shows
  // its translation as soon as it's ready.
  async function handleTranslateAll() {
    if (progress) return
    if (showTranslated) {
      setShowTranslated(false)
      return
    }
    setShowTranslated(true)

    const queue = translationOrder(announcements).filter((a) => !translations[translationKey(a, target)])
    if (queue.length === 0) return

    setFailedKeys(new Set())
    setProgress({ done: 0, total: queue.length })
    for (let index = 0; index < queue.length; index += 1) {
      if (cancelledRef.current) return
      const announcement = queue[index]
      const key = translationKey(announcement, target)
      const originalTitle = String(announcement.title || '').trim()
      const originalBody = String(announcement.body || '').trim()
      try {
        const title = originalTitle ? (await translateTextApi(originalTitle, target)).translated : ''
        if (cancelledRef.current) return
        const body = originalBody ? (await translateTextApi(originalBody, target)).translated : ''
        if (cancelledRef.current) return
        setTranslations((current) => ({ ...current, [key]: { title, body } }))
      } catch {
        if (cancelledRef.current) return
        setFailedKeys((current) => new Set(current).add(key))
      }
      setProgress({ done: index + 1, total: queue.length })
    }
    setProgress(null)
  }

  const portalLabel = user?.role === 'employee'
    ? 'Employee Portal'
    : t(`role.${user?.role}`, formatRole(user?.role))

  const hasAnnouncements = Array.isArray(announcements) && announcements.length > 0
  const translating = Boolean(progress)
  const buttonLabel = translating
    ? `${t('announcement.translating', 'Translating...')} ${progress.done}/${progress.total}`
    : showTranslated
      ? t('announcement.show_original', 'Show original')
      : t('announcement.translate_all', 'Translate all')

  return (
    <div className="space-y-6">
      <PageHeader
        tone="brand"
        eyebrow={portalLabel}
        title={t('nav.announcements', 'Announcements')}
        description="Company updates and notices."
        actions={hasAnnouncements ? (
          <button
            type="button"
            onClick={handleTranslateAll}
            disabled={translating}
            className="inline-flex items-center gap-2 rounded-lg border border-white/30 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 shadow-sm transition-colors hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-80"
          >
            <Languages className="h-4 w-4" />
            {buttonLabel}
          </button>
        ) : null}
      />

      {hasAnnouncements ? (
        <motion.div className="space-y-4" variants={listVariants} initial="hidden" animate="show">
          {announcements.map((announcement) => {
            const key = translationKey(announcement, target)
            return (
              <motion.div key={announcement.id} variants={itemVariants}>
                <AnnouncementPost
                  announcement={announcement}
                  onTogglePin={handleTogglePin}
                  translation={showTranslated ? translations[key] || null : null}
                  translationFailed={showTranslated && failedKeys.has(key)}
                />
              </motion.div>
            )
          })}
        </motion.div>
      ) : (
        <EmptyState description={`No announcements yet for ${user?.department || 'your department'}.`} />
      )}
    </div>
  )
}
