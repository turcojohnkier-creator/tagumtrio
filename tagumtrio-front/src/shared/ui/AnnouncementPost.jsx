import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Languages, Megaphone, MoreHorizontal, Pin, PinOff } from 'lucide-react'
import { useAuth } from '../../context/auth-context'
import Avatar from './Avatar'

function formatTime(value) {
  if (!value) return 'Recently posted'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Recently posted'
  return date.toLocaleString()
}

/**
 * One announcement. Translation is done for the whole page at once (see the
 * "Translate all" button on the Announcements page), which passes in:
 *   translation       {title, body} to show instead of the original, or null
 *   translationFailed true when this post couldn't be translated
 */
export default function AnnouncementPost({ announcement, compact = false, showActions = false, onTogglePin, translation = null, translationFailed = false }) {
  const { t } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)

  if (!announcement) return null

  const author = announcement.author || 'Management'
  const audience = announcement.audience || 'All employees'
  const body = translation ? translation.body : String(announcement.body || '').trim()
  const title = translation ? translation.title : String(announcement.title || '').trim()
  const isPinned = Boolean(announcement.pinned)

  return (
    <article className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex items-start gap-4 border-b border-zinc-200 px-6 py-5">
        <Avatar
          name={author}
          src={announcement.authorAvatarUrl || announcement.author_avatar_url}
          size="h-11 w-11 text-sm"
          className="bg-emerald-600 text-white"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={`${compact ? 'text-base' : 'text-lg'} font-semibold text-zinc-900`}>{title || 'Announcement'}</h3>
            {isPinned ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                <Pin className="h-3 w-3" /> Pinned
              </span>
            ) : null}
            {translation ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-sky-700">
                <Languages className="h-3 w-3" /> {t('announcement.translated', 'Translated')}
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="font-medium text-zinc-700">{author}</span>
            <span>•</span>
            <span>{formatTime(announcement.createdAt)}</span>
            <span>•</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] uppercase tracking-wide text-zinc-500">
              <Megaphone className="h-3 w-3" /> {audience}
            </span>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            className="rounded-full border border-zinc-200 bg-white p-2 text-zinc-400 transition-colors hover:text-zinc-900"
            aria-label="More options"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <AnimatePresence>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <motion.div
                  className="absolute right-0 top-full z-20 mt-1 w-44 overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-lg"
                  initial={{ opacity: 0, scale: 0.95, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -4 }}
                  transition={{ duration: 0.15, ease: 'easeOut' }}
                  style={{ transformOrigin: 'top right' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onTogglePin?.(announcement)
                      setMenuOpen(false)
                    }}
                    disabled={!onTogglePin}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                    {isPinned ? 'Unpin announcement' : 'Pin announcement'}
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="px-6 py-5">
        {translationFailed ? (
          <p className="mb-2 text-sm text-rose-600">{t('announcement.translate_failed_one', "This announcement couldn't be translated. Press Translate all to try again.")}</p>
        ) : null}
        {body ? (
          <p className="whitespace-pre-line text-sm leading-6 text-zinc-700">{body}</p>
        ) : (
          <p className="text-sm text-zinc-500">No message body provided.</p>
        )}
      </div>

    </article>
  )
}
