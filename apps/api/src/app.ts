// First: every validation message is worded in the language of the request.
import './lib/zod-i18n'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import compression from 'compression'
import pinoHttp from 'pino-http'
import rateLimit from 'express-rate-limit'
import { env } from './config/env'
import { logger } from './lib/logger'
import { errorHandler, notFoundHandler } from './middleware/error'
import { authRouter } from './modules/auth/auth.routes'
import { healthRouter } from './modules/health/health.routes'
import { departmentsRouter } from './modules/departments/departments.routes'
import { clientsRouter } from './modules/clients/clients.routes'
import { employeesRouter } from './modules/employees/employees.routes'
import { projectsRouter } from './modules/projects/projects.routes'
import { stagesRouter } from './modules/stages/stages.routes'
import { episodesRouter } from './modules/episodes/episodes.routes'
import { scenesRouter } from './modules/scenes/scenes.routes'
import { shotsRouter } from './modules/shots/shots.routes'
import { tasksRouter } from './modules/tasks/tasks.routes'
import { filesRouter } from './modules/files/files.routes'
import { uploadsRouter } from './modules/uploads/uploads.routes'
import { notificationsRouter } from './modules/notifications/notifications.routes'
import { dashboardRouter } from './modules/dashboard/dashboard.routes'
import { reviewsRouter } from './modules/reviews/reviews.routes'
import { revisionsRouter } from './modules/revisions/revisions.routes'
import { versionsRouter } from './modules/versions/versions.routes'
import { assetsRouter } from './modules/assets/assets.routes'
import { renderRouter } from './modules/render/render.routes'
import { commentsRouter } from './modules/comments/comments.routes'
import { financeRouter } from './modules/finance/finance.routes'
import { reportsRouter } from './modules/reports/reports.routes'
import { activityRouter } from './modules/activity/activity.routes'
import { settingsRouter } from './modules/settings/settings.routes'
import { usersRouter } from './modules/users/users.routes'
import { runWithRequestContext } from './lib/request-context'
import { studioSettings } from './lib/settings'
import { LOCALE_COOKIE, isLocale, localeFromAcceptLanguage, t } from './i18n'
import { timesheetsRouter } from './modules/timesheets/timesheets.routes'
import { attendanceRouter } from './modules/attendance/attendance.routes'
import { equipmentRouter } from './modules/equipment/equipment.routes'
import { chatRouter } from './modules/chat/chat.routes'
import { fileKindsRouter } from './modules/files/file-kinds.routes'

export function createApp() {
  const app = express()

  // Behind nginx in production; needed for correct req.ip in rate limiting.
  app.set('trust proxy', 1)

  // List payloads run to tens of kilobytes of JSON; gzip cuts them by ~85%.
  // Threshold skips tiny bodies where the header overhead is not worth it.
  app.use(compression({ threshold: 1024 }))

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }))

  app.use(
    cors({
      origin: [env.APP_URL],
      credentials: true
    })
  )

  app.use(express.json({ limit: '1mb' }))
  app.use(express.urlencoded({ extended: true, limit: '1mb' }))
  app.use(cookieParser())

  app.use(
    pinoHttp({
      logger,
      // Health checks would otherwise dominate the log.
      autoLogging: { ignore: req => req.url === '/api/health' }
    })
  )

  /*
   * Local storage mode serves blobs directly; object storage would sign URLs.
   *
   * Mounted ahead of the limiter: a video player seeks with a Range request per
   * jump and a file grid loads a thumbnail per tile, so a minute of reviewing
   * footage would otherwise spend the whole API budget. Range (206) answers
   * come from serve-static itself, which is what makes seeking work.
   */
  app.use('/uploads', express.static(env.STORAGE_PATH, {
    maxAge: '1h',
    index: false,
    acceptRanges: true
  }))

  /*
   * Request context: ?archived=true for the Prisma archive filter, and the
   * language the answer is worded in. Ahead of the limiter so even a 429 is
   * in the reader's language. The cookie is the web app's own choice; the
   * header covers other clients. A signed-in user's saved language takes over
   * in `authenticate`.
   */
  app.use(async (req, _res, next) => {
    const flag = req.query.archived
    const includeArchived = flag === 'true' || flag === '1'
    const cookie: unknown = req.cookies?.[LOCALE_COOKIE]
    const requestLocale = isLocale(cookie)
      ? cookie
      : localeFromAcceptLanguage(req.headers['accept-language'])
    // Warms the cached settings row the studio-default fallback reads synchronously.
    await studioSettings().catch(() => null)
    runWithRequestContext({ includeArchived, requestLocale, user: { locale: null } }, next)
  })

  // Blanket limiter; per-route limiters tighten sensitive endpoints (spec 69).
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: () => ({
        success: false,
        error: { code: 'RATE_LIMITED', message: t('common.errors.rateLimited') }
      })
    })
  )

  app.use('/api/health', healthRouter)
  app.use('/api/auth', authRouter)
  app.use('/api/departments', departmentsRouter)
  app.use('/api/clients', clientsRouter)
  app.use('/api/employees', employeesRouter)
  app.use('/api/projects', projectsRouter)
  app.use('/api/stages', stagesRouter)
  app.use('/api/episodes', episodesRouter)
  app.use('/api/scenes', scenesRouter)
  app.use('/api/shots', shotsRouter)
  app.use('/api/tasks', tasksRouter)
  app.use('/api/files', filesRouter)
  app.use('/api/uploads', uploadsRouter)
  app.use('/api/notifications', notificationsRouter)
  app.use('/api/dashboard', dashboardRouter)
  app.use('/api/timesheets', timesheetsRouter)
  app.use('/api/attendance', attendanceRouter)
  app.use('/api/reviews', reviewsRouter)
  app.use('/api/revisions', revisionsRouter)
  app.use('/api/versions', versionsRouter)
  app.use('/api/assets', assetsRouter)
  app.use('/api/render', renderRouter)
  app.use('/api/comments', commentsRouter)
  app.use('/api/finance', financeRouter)
  app.use('/api/reports', reportsRouter)
  app.use('/api/activity', activityRouter)
  app.use('/api/settings', settingsRouter)
  app.use('/api/users', usersRouter)
  app.use('/api/equipment', equipmentRouter)
  app.use('/api/chat', chatRouter)
  app.use('/api/file-kinds', fileKindsRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
