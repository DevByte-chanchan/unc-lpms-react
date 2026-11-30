'use strict';

/**
 * Mailer — the one place the server sends email.
 *
 *   sendMail({ to, subject, text, html?, attachments? }) → Promise<{ status, reason }>
 *     status: 'sent' | 'captured' | 'skipped' | 'failed'
 *
 * MAIL_MODE (see .env.example):
 *   off      Log the send (address masked) and send nothing → 'skipped'.
 *   capture  Send to Mailpit at MAIL_CAPTURE_HOST:MAIL_CAPTURE_PORT → 'captured'.
 *   live     Send through SMTP_*. Outside production, only addresses on
 *            MAIL_DEV_ALLOWLIST are sent; anyone else is 'skipped'.
 *
 * sendMail never throws. It never logs SMTP_PASS, the message body, or any
 * password: the log line is the mode, the masked address, the subject and the
 * outcome.
 */

const nodemailer = require('nodemailer');

const MODES = ['off', 'capture', 'live'];

function currentMode() {
  const m = String(process.env.MAIL_MODE || '').trim().toLowerCase();
  return MODES.includes(m) ? m : 'off';
}

const isProduction = () => process.env.NODE_ENV === 'production';

function fromAddress() {
  const from = String(process.env.MAIL_FROM || '').trim();
  if (from) return from;
  return process.env.SMTP_USER ? `UNC LPMS <${process.env.SMTP_USER}>` : 'UNC LPMS <no-reply@unc.edu.ph>';
}

function allowlist() {
  return String(process.env.MAIL_DEV_ALLOWLIST || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

const smtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

/** "juan.delacruz@unc.edu.ph" → "j***@unc.edu.ph" */
function maskEmail(email) {
  const e = String(email || '');
  const at = e.lastIndexOf('@');
  return at > 0 ? `${e[0]}***${e.slice(at)}` : '***';
}

function transportFor(mode) {
  const timeouts = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };
  if (mode === 'capture') {
    return nodemailer.createTransport({
      host: process.env.MAIL_CAPTURE_HOST || 'localhost',
      port: Number(process.env.MAIL_CAPTURE_PORT || 1025),
      secure: false,
      ignoreTLS: true,
      ...timeouts,
    });
  }
  const port = Number(process.env.SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    ...timeouts,
  });
}

/** A short, safe reason for a failed send. Never contains SMTP_PASS. */
function explainMailError(err, mode) {
  const code = err && err.code;
  if (code === 'EAUTH') return 'The mail server rejected the login (check SMTP_USER and SMTP_PASS).';
  if (['ECONNECTION', 'ECONNREFUSED', 'ETIMEDOUT', 'ESOCKET', 'ENOTFOUND', 'EDNS'].includes(code)) {
    return mode === 'capture'
      ? `Could not reach Mailpit at ${process.env.MAIL_CAPTURE_HOST || 'localhost'}:${process.env.MAIL_CAPTURE_PORT || 1025}.`
      : `Could not connect to the mail server ${process.env.SMTP_HOST || ''}.`;
  }
  const message = err && err.message ? String(err.message) : 'Unknown mail error.';
  const pass = process.env.SMTP_PASS;
  return (pass ? message.split(pass).join('***') : message).slice(0, 240);
}

function log(mode, to, subject, outcome) {
  console.log(`[mailer] mode=${mode} to=${maskEmail(to)} subject="${subject}" → ${outcome}`);
}

let testSink = null;
/**
 * Tests only: route every send to `fn(message)` (which may return a result to
 * simulate a failure) instead of any transport. Pass null to restore.
 */
function setTestSink(fn) {
  testSink = typeof fn === 'function' ? fn : null;
}

async function sendMail({ to, subject, text, html, attachments }) {
  const mode = currentMode();
  const address = String(to || '').trim();
  try {
    if (!address) {
      return { status: 'skipped', reason: 'No email address.' };
    }
    if (testSink) {
      const r = (await testSink({ to: address, subject, text, html, attachments, from: fromAddress() })) || {};
      const result = { status: r.status || 'captured', reason: r.reason || null };
      log('test', address, subject, result.status);
      return result;
    }
    if (mode === 'off') {
      log(mode, address, subject, 'skipped');
      return { status: 'skipped', reason: 'Email is turned off on this server (MAIL_MODE=off).' };
    }
    if (mode === 'live') {
      if (!smtpConfigured()) {
        log(mode, address, subject, 'failed (SMTP not configured)');
        return { status: 'failed', reason: 'Email is not set up on this server (SMTP settings are empty).' };
      }
      if (!isProduction() && !allowlist().includes(address.toLowerCase())) {
        log(mode, address, subject, 'skipped (not on MAIL_DEV_ALLOWLIST)');
        return { status: 'skipped', reason: `this is a test setup, so only the addresses listed in MAIL_DEV_ALLOWLIST (server/.env) are emailed. Add ${address} there to email them` };
      }
    }
    const info = (await transportFor(mode).sendMail({ from: fromAddress(), to: address, subject, text, html, attachments })) || {};
    // What the mail server answered: proof the message was handed over (or refused).
    const smtp = {
      messageId: info.messageId || null,
      smtpResponse: info.response || null,
      accepted: Array.isArray(info.accepted) ? info.accepted.map(String) : [],
      rejected: Array.isArray(info.rejected) ? info.rejected.map(String) : [],
    };
    if (smtp.rejected.some((r) => r.toLowerCase() === address.toLowerCase())) {
      const reason = `The mail server refused ${address}${smtp.smtpResponse ? ` (${smtp.smtpResponse})` : ''}.`;
      log(mode, address, subject, `failed (${reason})`);
      return { status: 'failed', reason, ...smtp };
    }
    const status = mode === 'capture' ? 'captured' : 'sent';
    log(mode, address, subject, `${status}${smtp.smtpResponse ? ` [${smtp.smtpResponse}]` : ''}${smtp.messageId ? ` id=${smtp.messageId}` : ''}`);
    return { status, reason: null, ...smtp };
  } catch (err) {
    const reason = explainMailError(err, mode);
    log(mode, address, subject, `failed (${reason})`);
    return { status: 'failed', reason };
  }
}

module.exports = {
  sendMail,
  maskEmail,
  currentMode,
  setTestSink,
};
