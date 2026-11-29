/**
 * npm run demo:prep             (Docker: docker exec ca-api npm run demo:prep)
 * npm run demo:prep -- --no-test-email   skip the test email (still checks the login)
 *
 * Gets the system ready for the LIVE demo, where you upload everything yourself
 * and the invitations really go out:
 *   1. refuses to run with NODE_ENV=production;
 *   2. checks the mail settings (signs in to Gmail in live mode) and sends a
 *      short test email to every address on MAIL_DEV_ALLOWLIST. If mail is
 *      broken it STOPS here, before anything is erased;
 *   3. erases every upload, term and account (utils/freshStart.js, as
 *      npm run db:fresh) and seeds the admin and the demo logins again;
 *   4. removes the demo logins of the people on MAIL_DEV_ALLOWLIST (e.g. the
 *      Dean and the Program Head), so the department and program uploads
 *      create their accounts and send them a REAL invitation to set a password,
 *      instead of an update email to an account that already exists.
 *
 * Afterwards: sign in as the admin (ADMIN_EMAIL / ADMIN_PASSWORD in .env),
 * create the term, and upload. Invitations go out about 40 seconds after an
 * upload is confirmed (the undo window, then the email worker).
 * To give those people their demo passwords back instead:
 *   npm run db:seed:users -- --reset-demo
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db from '../models/index.js';
import { freshStart, extraTables, planTables, assertNotProduction, FreshStartError } from '../utils/freshStart.js';
import { DEMO_ACCOUNTS, SeedError } from '../utils/seedUsers.js';
import { verifyMail, devAllowlist, sendMail, mailStatus, maskEmail } from '../services/mailer.js';
import { normalizeEmail } from '../utils/roles.js';

dotenv.config();

const here = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.resolve(here, '..', 'uploads');
const CURRICULUM_DIR = path.resolve(here, '..', 'storage', 'curriculum');
const CALENDARS_DIR = path.resolve(here, '..', 'storage', 'calendars');
const sendTest = !process.argv.includes('--no-test-email');

const { sequelize, ...models } = db;
const say = (line) => console.log('[demo:prep] ' + line);

try {
  assertNotProduction(process.env);

  // 1. Mail first: never erase the data and then find out email is broken.
  const status = mailStatus();
  say(`mail mode: ${status.mode} · from: ${status.from}`);
  const check = await verifyMail();
  if (!check.ok) {
    say('MAIL CHECK FAILED: ' + check.reason);
    say('Nothing was erased. Fix the mail settings in server/.env, restart the API, and run this again.');
    process.exit(1);
  }
  say(status.mode === 'live' ? 'Gmail sign-in OK.' : 'Mailpit reachable.');

  const admin = normalizeEmail(process.env.ADMIN_EMAIL);
  const invitees = devAllowlist().map(normalizeEmail).filter(Boolean);
  if (status.mode === 'live' && !invitees.length) {
    say('MAIL_DEV_ALLOWLIST is empty, so live mail reaches nobody. Nothing was erased.');
    process.exit(1);
  }

  if (sendTest && invitees.length) {
    const r = await sendMail({
      to: invitees,
      subject: '[TEST] LPMS demo: email works',
      text: 'This is a test from npm run demo:prep. If you can read it, LPMS can email this address.\n\nNo action needed.',
    });
    if (!['sent', 'captured'].includes(r.status)) {
      say('TEST EMAIL FAILED: ' + (r.reason || r.status));
      say('Nothing was erased.');
      process.exit(1);
    }
    say(`test email ${r.status} to ${invitees.map(maskEmail).join(', ')} — check those inboxes.`);
  }

  // 2. Erase and seed the logins again.
  await sequelize.authenticate();
  const known = planTables(models).wipe;
  const extra = await extraTables(sequelize, known);
  const { wiped, removedUploads, removedCurriculum, removedCalendars, seeded } = await freshStart({
    sequelize, models, env: process.env, keepVmgo: false, extra,
    uploadsDir: UPLOADS_DIR, curriculumDir: CURRICULUM_DIR, calendarsDir: CALENDARS_DIR,
  });
  const rows = wiped.reduce((n, w) => n + Number(w.rows || 0), 0);
  say(`erased ${rows} row(s) in ${wiped.length} table(s); files removed: ` +
    `${removedUploads.length} upload(s), ${removedCalendars.length} calendar(s), ${removedCurriculum.length} Program of Study PDF(s).`);

  // 3. The people who will get real invitations start with no account.
  const demoEmails = new Set(DEMO_ACCOUNTS.map((d) => d.email));
  const toRemove = invitees.filter((e) => e !== admin && demoEmails.has(e));
  if (toRemove.length) {
    const removed = await models.UserAccount.destroy({ where: { email: toRemove } });
    say(`removed ${removed} demo login(s) so their upload sends a real invitation: ${toRemove.join(', ')}`);
  }

  const left = await models.UserAccount.findAll({ attributes: ['email', 'roles'], order: [['id', 'ASC']] });
  say('accounts now:');
  left.forEach((a) => console.log('  ' + a.email.padEnd(32) + (Array.isArray(a.roles) ? a.roles : JSON.parse(a.roles || '[]')).join(' + ')));
  seeded.notes.forEach((n) => say('note: ' + n));
  say('Ready. Sign in as ' + (admin || 'the admin') + ', create the term, then upload. Invitations arrive about 40 s after each upload is confirmed.');
} catch (err) {
  const known = err instanceof FreshStartError || err instanceof SeedError;
  console.error('[demo:prep] ' + (known ? err.message : (err && err.stack) || err));
  process.exitCode = 1;
} finally {
  await sequelize.close().catch(() => {});
}
