import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb } from '../src/db/index.ts';
import { migrate } from '../src/db/migrate.ts';

const testDb = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5432/traksos_test';

test('concurrent migrators apply each SQL batch once and journal it atomically', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'traksos-migration-'));
  const table = 'migration_fixture_' + randomBytes(8).toString('hex');
  const first = table + '_1.sql';
  const second = table + '_2.sql';
  const a = await createDb(testDb);
  const b = await createDb(testDb);
  try {
    await writeFile(path.join(dir, first),
      `create table ${table} (id integer primary key); select pg_sleep(0.15); insert into ${table} values (1);`);
    await writeFile(path.join(dir, second), `insert into ${table} values (2);`);
    const results = await Promise.allSettled([migrate(a, dir), migrate(b, dir)]);
    assert.ok(results.every(r => r.status === 'fulfilled'), JSON.stringify(results));
    const applied = results.flatMap(r => r.status === 'fulfilled' ? r.value : []);
    assert.deepEqual(applied.sort(), [first, second].sort());
    assert.deepEqual(await a.query(`select id from ${table} order by id`), [{ id: 1 }, { id: 2 }]);
    assert.equal((await a.query('select name from schema_migrations where name in ($1,$2)', [first, second])).length, 2);
    assert.deepEqual(await migrate(b, dir), []);
  } finally {
    try {
      await a.exec(`drop table if exists ${table}`);
      await a.query('delete from schema_migrations where name in ($1,$2)', [first, second]);
    } finally {
      await Promise.all([a.close(), b.close(), rm(dir, { recursive: true, force: true })]);
    }
  }
});

test('failed migration rolls back DDL, keeps journal unchanged and permits safe retry', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'traksos-migration-failure-'));
  const table = 'migration_fixture_' + randomBytes(8).toString('hex');
  const name = table + '.sql';
  const db = await createDb(testDb);
  try {
    await writeFile(path.join(dir, name),
      `create table ${table} (id integer primary key); insert into ${table} values (1); insert into ${table} values (1);`);
    await assert.rejects(migrate(db, dir), /не применилась/);
    assert.equal((await db.one<{ present: boolean }>('select to_regclass($1) is not null as present', [table]))?.present, false);
    assert.equal(await db.one('select name from schema_migrations where name=$1', [name]), null);
    await writeFile(path.join(dir, name),
      `create table ${table} (id integer primary key); insert into ${table} values (1);`);
    assert.deepEqual(await migrate(db, dir), [name]);
    assert.deepEqual(await db.query(`select id from ${table}`), [{ id: 1 }]);
    assert.deepEqual(await migrate(db, dir), []);
  } finally {
    try {
      await db.exec(`drop table if exists ${table}`);
      await db.query('delete from schema_migrations where name=$1', [name]);
    } finally {
      await Promise.all([db.close(), rm(dir, { recursive: true, force: true })]);
    }
  }
});
