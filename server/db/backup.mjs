import { backup } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DB_PATH, openDatabase } from './connection.mjs';

export async function backupDatabase(db, destPath) {
  const resolvedDest = resolve(destPath);
  mkdirSync(dirname(resolvedDest), { recursive: true });
  await backup(db, resolvedDest);
  return resolvedDest;
}

export async function restoreDatabase(srcPath, targetPath = DEFAULT_DB_PATH) {
  const resolvedSrc = resolve(srcPath);
  const resolvedTarget = resolve(targetPath);
  if (!existsSync(resolvedSrc)) {
    throw new Error(`Backup file not found: ${resolvedSrc}`);
  }
  mkdirSync(dirname(resolvedTarget), { recursive: true });
  copyFileSync(resolvedSrc, resolvedTarget);
  // Sanity-check integrity on restored DB
  const checkDb = openDatabase(resolvedTarget);
  try {
    const row = checkDb.prepare('PRAGMA integrity_check;').get();
    if (!row || row.integrity_check !== 'ok') {
      throw new Error(`Integrity check failed after restore: ${JSON.stringify(row)}`);
    }
    return { ok: true, targetPath: resolvedTarget, integrity: row.integrity_check };
  } finally {
    checkDb.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cmd = process.argv[2] || 'backup';
  const arg = process.argv[3];
  if (cmd === 'backup') {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = arg || join(process.cwd(), 'data', 'backups', `swimora-${stamp}.sqlite`);
    const db = openDatabase(DEFAULT_DB_PATH);
    try {
      const out = await backupDatabase(db, dest);
      console.log(`Backup written to ${out}`);
    } finally {
      db.close();
    }
  } else if (cmd === 'restore') {
    if (!arg) {
      console.error('Usage: npm run restore -- <path-to-backup.sqlite> [target-path]');
      process.exit(1);
    }
    const target = process.argv[4] || DEFAULT_DB_PATH;
    const res = await restoreDatabase(arg, target);
    console.log(JSON.stringify(res));
  } else {
    console.error(`Unknown backup action: ${cmd}`);
    process.exit(1);
  }
}
