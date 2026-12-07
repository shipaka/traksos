import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Db, Queryable } from './index.ts';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');

// All cooperating migrators for this database use the same transaction lock.
// Read the journal AFTER acquiring it, never from a stale pre-lock snapshot.
async function locked(q: Queryable): Promise<void> {
  await q.query('set transaction isolation level read committed');
  await q.query('select pg_advisory_xact_lock(hashtext($1))', ['traksos-schema-migrations-v1']);
}

export async function migrate(db: Db, migrationDir = dir): Promise<string[]> {
  const files = (await readdir(migrationDir)).filter(f => f.endsWith('.sql')).sort();
  const done = await db.tx(async q => {
    await locked(q);
    await q.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    return new Set((await q.query<{ name: string }>('select name from schema_migrations')).map(r => r.name));
  });

  const applied: string[] = [];
  for (const f of files) {
    // The migration journal is append-only. Already committed entries are safe
    // to skip; every missing entry is rechecked under the transaction lock.
    if (done.has(f)) continue;
    try {
      const changed = await db.tx(async q => {
        await locked(q);
        if (await q.one('select name from schema_migrations where name=$1', [f])) return false;
        if (!q.exec) throw new Error('Transaction-bound SQL batch execution is unavailable');
        const sql = await readFile(path.join(migrationDir, f), 'utf8');
        // Migration SQL must not contain top-level transaction control: the
        // surrounding transaction owns the lock, DDL and journal entry.
        await q.exec(sql);
        await q.query('insert into schema_migrations(name) values ($1)', [f]);
        return true;
      });
      if (changed) applied.push(f);
    } catch (e) {
      throw new Error(`Миграция ${f} не применилась: ${(e as Error).message}`, { cause: e });
    }
  }
  return applied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { createDb } = await import('./index.ts');
  const { config } = await import('../config.ts');
  const db = await createDb(config.databaseUrl);
  try {
    const applied = await migrate(db);
    console.log(applied.length ? `Применены миграции: ${applied.join(', ')}` : 'Миграции уже применены');
  } finally {
    await db.close();
  }
}
