'use strict';

/**
 * npm run dev — runs server.js and restarts it when a source file really changes.
 *
 * Why not `node --watch`: on Windows the watcher also fires when a file is only
 * READ (NTFS updates its last-access time), and it watches node_modules. Any
 * other process reading the same files (a test script, a second server, an
 * antivirus scan) restarted the API in the middle of a request, so a slow one —
 * a PDF upload, several seconds of reading — lost its connection and the page
 * showed "Request failed (500)" (Vite's answer when the API drops the line).
 *
 * Here a change counts only when a file's size or modified time differs from
 * what we last saw, and node_modules, storage and uploads are not watched.
 * `npm start` (no watching) is unchanged.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WATCH = ['server.js', 'migrate.js', '.env', 'config', 'controllers', 'middleware', 'migrations', 'models', 'routes', 'seeders', 'services', 'templates', 'utils'];
const IGNORE = /(^|[\\/])(node_modules|storage|uploads|\.git)([\\/]|$)/;
const SOURCE = /\.(js|cjs|mjs|json|html|env)$|^\.env$/;

let child = null;
let restartTimer = null;
let stopping = false;
const seen = new Map(); // absolute path -> "size:mtimeMs"

const stamp = (file) => {
  try { const s = fs.statSync(file); return s.isFile() ? `${s.size}:${s.mtimeMs}` : null; } catch { return 'gone'; }
};

function start() {
  child = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, stdio: 'inherit', env: process.env });
  child.on('exit', (code, signal) => {
    const wasRestart = child && child.restarting;
    child = null;
    if (stopping) return;
    if (!wasRestart) console.log(`[dev] server.js stopped (${signal || `exit ${code}`}). Waiting for file changes before restarting...`);
  });
}

function restart(file) {
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    console.log(`[dev] Change in ${path.relative(ROOT, file)}: restarting server.js`);
    if (!child) return start();
    child.restarting = true;
    child.once('exit', start);
    child.kill();
  }, 150);
}

function onEvent(base, name) {
  if (!name) return;
  const file = path.resolve(base, String(name));
  if (IGNORE.test(path.relative(ROOT, file)) || !SOURCE.test(path.basename(file))) return;
  const now = stamp(file);
  if (now === null) return;                 // a directory
  const before = seen.get(file);
  seen.set(file, now);
  // First event for a file we had not stamped yet: compare with its state at startup.
  if (before === undefined && now !== 'gone' && startStamps.get(file) === now) return;
  if (before === now) return;               // read only (last-access time), not a change
  restart(file);
}

// The starting size/mtime of every watched source file, so the first read-only event is ignored too.
const startStamps = new Map();
function stampTree(p) {
  let st;
  try { st = fs.statSync(p); } catch { return; }
  if (IGNORE.test(path.relative(ROOT, p))) return;
  if (st.isDirectory()) { for (const e of fs.readdirSync(p)) stampTree(path.join(p, e)); return; }
  if (SOURCE.test(path.basename(p))) startStamps.set(p, `${st.size}:${st.mtimeMs}`);
}

for (const w of WATCH) {
  const p = path.join(ROOT, w);
  if (!fs.existsSync(p)) continue;
  stampTree(p);
  const isDir = fs.statSync(p).isDirectory();
  try {
    fs.watch(p, { recursive: isDir }, (_event, name) => onEvent(isDir ? p : ROOT, isDir ? name : w));
  } catch (err) {
    console.warn(`[dev] Not watching ${w}: ${err.message}`);
  }
}

const stopAll = () => {
  stopping = true;
  if (child) child.kill();
  process.exit(0);
};
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

console.log('[dev] Watching source files (content changes only). Ctrl+C to stop.');
start();
