// CMYK print profiles found on this computer. Billerbook ships no profile (licences), so it
// looks where Adobe, ECI and macOS put them. The first hit is the default for CMYK exports of
// editions that have no profile set; the preflight says which one was used.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = os.homedir();
export const ICC_CANDIDATES = [
  '/Library/Application Support/Adobe/Color/Profiles/Recommended/PSOCoated_v3.icc',
  '/Library/Application Support/Adobe/Color/Profiles/Recommended/CoatedFOGRA39.icc',
  '/Library/ColorSync/Profiles/PSOcoated_v3.icc',
  '/Library/ColorSync/Profiles/ISOcoated_v2_eci.icc',
  '/Library/ColorSync/Profiles/ISOcoated_v2_300_eci.icc',
  path.join(home, 'Library/ColorSync/Profiles/PSOcoated_v3.icc'),
  path.join(home, 'Library/ColorSync/Profiles/ISOcoated_v2_eci.icc'),
  path.join(home, 'Library/ColorSync/Profiles/ISOcoated_v2_300_eci.icc'),
  path.join(home, 'Library/ColorSync/Profiles/CoatedFOGRA39.icc'),
  '/Library/Application Support/Adobe/Color/Profiles/Recommended/UncoatedFOGRA29.icc',
  'C:/Windows/System32/spool/drivers/color/PSOcoated_v3.icc',
  'C:/Windows/System32/spool/drivers/color/ISOcoated_v2_eci.icc',
];

let cache = null;
export function printProfiles({ refresh = false } = {}) {
  if (!cache || refresh) cache = ICC_CANDIDATES.filter((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  return cache;
}

// Coated profiles first: photo books are printed on coated paper almost everywhere.
export function defaultPrintProfile() {
  return printProfiles().find((f) => !/uncoated/i.test(f)) || null;
}

export const profileName = (f) => (f ? path.basename(f, path.extname(f)) : '');

// The profile a CMYK export of this edition really uses.
// Only a regular file of plausible size with the ICC signature 'acsp' at byte 36 counts as a profile.
export function isIccFile(f) {
  try {
    const st = fs.statSync(f);
    if (!st.isFile() || st.size < 128 || st.size > 5 << 20) return false;
    const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(4);
    try { fs.readSync(fd, b, 0, 4, 36); } finally { fs.closeSync(fd); }
    return b.toString('latin1') === 'acsp';
  } catch { return false; }
}

export function effectiveIcc(ed) {
  if (ed.icc && isIccFile(ed.icc)) return { file: ed.icc, auto: false };
  const d = defaultPrintProfile();
  return { file: d, auto: true, missing: !!ed.icc };
}
