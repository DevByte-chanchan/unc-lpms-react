'use strict';

/**
 * npm run demo:prep [-- --yes]
 *
 * Prepares the LIVE upload demo: an empty system in which the demo Dean
 * (Edrian Lait) and Program Head/Instructor (Kristine San Lorenzo) have no
 * accounts yet, so uploading the department, faculty and program lists creates
 * their accounts and emails them a temporary password, which is what the panel
 * sees.
 *
 *   1. Refuses to run with NODE_ENV=production; asks for confirmation unless --yes.
 *   2. Checks email BEFORE erasing anything: the SMTP login (nodemailer verify())
 *      and a "[TEST] LPMS demo: email works" message to every address on
 *      MAIL_DEV_ALLOWLIST. If either fails, it stops and erases nothing.
 *   3. Runs the same reset as `npm run db:reset`, then empties the M1 lists
 *      (departments, faculty, programs, courses, assignments, consultants) and
 *      everything built on them, and removes every account except the VPAA,
 *      Director of Libraries, Industry Consultant and Superuser logins.
 *   4. Prints which accounts exist and what happens next. Never a password, and
 *      no .env value (addresses are shown masked).
 *
 * `npm run db:reset` stays the full demo with quick login; this is only for the
 * live upload demo.
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');
const nodemailer = require('nodemailer');
const mailer = require('../services/mailer');

const KEEP_ACCOUNTS = ['carlos.garcia@unc.edu.ph', 'maria.santos@unc.edu.ph', 'roberto.cruz@unc.edu.ph', 'superuser@unc.edu.ph'];
// Tables kept as they are after the reset: system data that isn't an uploaded list.
const KEEP_TABLES = new Set([
  'SequelizeMeta', 'academic_periods', 'Users', 'References', 'reference_toc_cache', 'university_statements',
  'CatalogSettings', 'FormSettings', 'TermDeadlines', 'school_calendars',
  'AuditLogs', // append-only (database triggers)
]);

const fail = (message) => {
  console.error(`\n[demo:prep] STOPPED: ${message}\nNothing was erased.`);
  process.exit(1);
};

async function confirm() {
  if (process.argv.includes('--yes')) return;
  if (!process.stdin.isTTY) fail('add --yes to run without a prompt (npm run demo:prep -- --yes).');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((r) => rl.question('This ERASES the database and leaves an empty system for the live demo. Type "yes" to continue: ', r));
  rl.close();
  if (String(answer).trim().toLowerCase() !== 'yes') fail('not confirmed.');
}

async function checkEmail() {
  if (String(process.env.MAIL_MODE || '').toLowerCase() !== 'live') fail('MAIL_MODE is not "live", so no real email would be sent in the demo.');
  const allow = String(process.env.MAIL_DEV_ALLOWLIST || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allow.length) fail('MAIL_DEV_ALLOWLIST is empty, so nobody would receive the demo emails.');
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  try {
    await transport.verify();
  } catch (err) {
    fail(`the mail server login failed (${err.code || 'error'}). Check the SMTP settings in .env.`);
  }
  console.log('[demo:prep] Mail server login: OK');
  for (const to of allow) {
    const r = await mailer.sendMail({
      to,
      subject: '[TEST] LPMS demo: email works',
      text: 'This is a test from the UNC Learning Plan Management System before the live demo. No action is needed.',
    });
    if (r.status !== 'sent') fail(`the test email to ${mailer.maskEmail(to)} was not sent (${r.reason || r.status}).`);
    console.log(`[demo:prep] Test email sent to ${mailer.maskEmail(to)}`);
  }
  return allow;
}

function fullReset() {
  console.log('[demo:prep] Resetting the database (the same reset as npm run db:reset)…');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'resetDatabase.js')], { stdio: 'inherit', cwd: path.join(__dirname, '..') });
  if (r.status !== 0) {
    console.error('[demo:prep] The reset failed; the database may be partly reset. Run npm run db:reset, then try again.');
    process.exit(1);
  }
}

async function emptySystem() {
  const db = require('../models');
  const { sequelize } = db;
  const tables = (await sequelize.query('SHOW TABLES', { type: 'SELECT' })).map((r) => Object.values(r)[0]);
  const cleared = [];
  await sequelize.transaction(async (transaction) => {
    await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
    try {
      for (const t of tables) {
        if (KEEP_TABLES.has(t)) continue;
        await sequelize.query(`DELETE FROM \`${t}\``, { transaction });
        cleared.push(t);
      }
      await sequelize.query('DELETE FROM `Users` WHERE email NOT IN (:keep)', { replacements: { keep: KEEP_ACCOUNTS }, transaction });
      await sequelize.query('UPDATE `Users` SET faculty_id = NULL, industry_consultant_id = NULL', { transaction });
    } finally {
      await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
    }
  });
  // The kept Program of Study PDFs belong to the cleared lists.
  const dir = path.join(__dirname, '..', 'storage', 'curriculum');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f !== '.gitkeep') fs.rmSync(path.join(dir, f), { force: true });
  const users = await db.User.findAll({ order: [['user_id', 'ASC']] });
  const counts = {};
  for (const t of ['Departments', 'faculty', 'Programs', 'Courses', 'CourseOfferingAssignments', 'industry_consultants']) {
    const [[{ n }]] = await sequelize.query(`SELECT COUNT(*) AS n FROM \`${t}\``);
    counts[t] = Number(n);
  }
  await sequelize.close();
  return { users, counts, cleared };
}

async function main() {
  if (process.env.NODE_ENV === 'production') fail('NODE_ENV is production. This erases the database; it is for the demo machine only.');
  await confirm();
  const allow = await checkEmail();
  fullReset();
  const { users, counts } = await emptySystem();

  console.log('\n================ LIVE DEMO READY ================');
  console.log('Accounts that exist (sign in with their usual demo passwords):');
  for (const u of users) console.log(`  - ${u.name} (${(u.roles || [u.role]).join(', ')}): ${u.email}`);
  console.log('\nEmpty lists:', Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(', '));
  console.log('\nNo accounts yet for Edrian Lait (Dean) or Kristine San Lorenzo (Program Head + Instructor).');
  console.log('Who gets an email, and when (each about 40 seconds after Confirm & Import, once the 30-second undo window ends):');
  console.log('  1. VPAA uploads sample_departments.xlsx  -> Edrian Lait: his account and temporary password.');
  console.log('  2. Edrian signs in, changes the password, uploads sample_faculty.xlsx');
  console.log('                                            -> Kristine San Lorenzo: her account (Instructor) and temporary password;');
  console.log('                                               Edrian: a short "you now have the Instructor role" note.');
  console.log('  3. Edrian uploads sample_programs.xlsx    -> Kristine: "you now have the Program Head role".');
  console.log(`Only these addresses receive email (MAIL_DEV_ALLOWLIST): ${allow.map(mailer.maskEmail).join(', ')}.`);
  console.log('Everyone else in the sample files gets an account but no email.');
  console.log('=================================================');
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[demo:prep] Failed:', err.message);
    process.exit(1);
  });
}

module.exports = { fullReset, emptySystem, KEEP_ACCOUNTS };
