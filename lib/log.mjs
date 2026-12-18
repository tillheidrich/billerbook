// Log for users: one readable text file on this computer. Nothing is sent anywhere.
// The home folder is shortened to ~ and nothing from request bodies is written, so it can go into a bug report.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX = 1 << 20; // then the file becomes billerbook.1.log
let dir = null;
const home = os.homedir();

export const logFile = () => (dir ? path.join(dir, 'billerbook.log') : null);
export function openLog(dataDir) {
  dir = path.join(dataDir, 'logs');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { dir = null; }
}
const line = (v) => (v instanceof Error ? v.stack || v.message : typeof v === 'string' ? v : JSON.stringify(v)) ?? '';
export function writeLog(level, ...parts) {
  const file = logFile();
  if (!file) return;
  const text = parts.map(line).join(' ').split(home).join('~').replace(/\r?\n/g, '\n    ').slice(0, 4000);
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX) fs.renameSync(file, path.join(dir, 'billerbook.1.log'));
    fs.appendFileSync(file, `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${text}\n`);
  } catch {} // a full disk must not stop the work
}
export function readLog(lines = 300) {
  const file = logFile();
  let text = '';
  for (const f of file ? [path.join(dir, 'billerbook.1.log'), file] : []) { try { text += fs.readFileSync(f, 'utf8'); } catch {} }
  return text.split('\n').filter(Boolean).slice(-Math.max(1, Math.min(5000, lines)));
}
