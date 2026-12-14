'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const db = require('./models');
const { attachUser, restrictSuperuser } = require('./middleware/auth');
const { auditMiddleware } = require('./middleware/auditMiddleware');
const { errorHandler } = require('./middleware/errorHandler');
const apiRouter = require('./routes');

const app = express();
const PORT = Number(process.env.PORT || 5000);

const allowedOrigins = (process.env.CLIENT_ORIGINS || 'http://localhost:5173,http://localhost:5174,http://localhost:8080,http://localhost:8081')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(null, true); // Local dev friendliness while preserving credentials
    },
    credentials: true,
    // The client (another origin when deployed) reads the PDF's file name from the download's header.
    exposedHeaders: ['Content-Disposition'],
  })
);

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use(cookieParser());
app.use(attachUser);

// Deployed version (public): which commit is running, from the host's commit variable.
const DEPLOY_COMMIT =
  process.env.RENDER_GIT_COMMIT ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  process.env.RAILWAY_GIT_COMMIT_SHA ||
  process.env.SOURCE_VERSION || // Heroku-style buildpacks
  process.env.GIT_COMMIT ||
  'unknown';
const STARTED_AT = new Date().toISOString();
app.get('/api/version', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.json({ service: 'unc-lpms-integrated-server', commit: DEPLOY_COMMIT, startedAt: STARTED_AT });
});

// Health Check (public)
app.get('/api/health', async (_req, res) => {
  try {
    await db.sequelize.authenticate();
    const [users, offerings, refs] = await Promise.all([
      db.User.count(),
      db.ProgramCourseOffering.count(),
      db.Reference.count(),
    ]);
    return res.json({
      status: 'ok',
      service: 'unc-lpms-integrated-server',
      database: db.sequelize.config.database,
      dialect: db.sequelize.getDialect(),
      counts: { users, offerings, references: refs },
      // Can PDFs be made here: { ready, browser: 'env' | 'system' | 'bundled' | 'missing' } (no paths, no launch).
      pdf: require('./utils/pdfRenderer').pdfStatus(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({ status: 'error', error: err.message });
  }
});

// Unified API routes with superuser restriction + audit logging
app.use('/api', restrictSuperuser, auditMiddleware, apiRouter);

// 404 handler for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

// Global error handler
app.use(errorHandler);

if (require.main === module) {
  db.sequelize
    .authenticate()
    // Notifications.dept_id (migration 031): added here too when missing, so a server
    // deployed before the migration is run doesn't fail every notification query.
    // Idempotent; a failure is logged and the server still starts.
    .then(() => require('./utils/notificationDepartment').ensureNotificationDeptColumn(db.sequelize)
      .then((r) => { if (r.added || r.indexed) console.log('[notifications] department column ready', r); })
      .catch((err) => console.error('[notifications] could not add the department column:', err.message)))
    .then(() => {
      // Held upload emails go out once their 30-second undo window is over.
      require('./services/accountEmailWorker').startAccountEmailWorker();
      // Learning plan reminders, summaries and escalations, hourly (off when LPMS_REMINDERS=0).
      require('./services/reminderService').startReminders();
      // Auto-close: a term past its end date closes and the upcoming one starts (now, then hourly).
      const roll = () => require('./services/termGuard').rollTerms()
        .then((r) => (r.started ? require('./services/carryOverService').carryOverAllPrograms(r.started, null) : null))
        .catch((err) => console.error('[terms] auto-close failed:', err.message));
      roll();
      setInterval(roll, 60 * 60 * 1000).unref();
      app.listen(PORT, () => {
        console.log(`[UNC-LPMS Unified Server] Listening on http://localhost:${PORT} (DB: ${db.sequelize.config.database})`);
      });
    })
    .catch((err) => {
      console.error('[UNC-LPMS Unified Server] Failed to connect to database:', err.message);
      process.exit(1);
    });
}

module.exports = app;
