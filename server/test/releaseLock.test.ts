import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('../../deploy/release-lock.sh', import.meta.url));
const acquire = 'source "$1"; acquire_release_lock "$2"';
function run(script: string, path: string, env: NodeJS.ProcessEnv = process.env) {
  return spawnSync('/bin/bash', ['-c', script, 'test', helper, path], { env, encoding: 'utf8', timeout: 5000 });
}

test('release lock excludes a competing process and becomes available after exit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'traksos-release-lock-'));
  try {
    const path = join(dir, 'release.lock');
    const holder = run(acquire + ' || exit 10; /bin/bash -c \'source "$1"; acquire_release_lock "$2"\' test "$1" "$2" 9>&-; [[ $? == 1 ]]', path);
    assert.equal(holder.status, 0, holder.stderr);
    assert.equal(run(acquire, path).status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('release lock fails closed if the directory or flock is unavailable', () => {
  const dir = mkdtempSync(join(tmpdir(), 'traksos-release-lock-'));
  try {
    assert.equal(run(acquire, join(dir, 'missing', 'release.lock')).status, 1);
    assert.equal(run(acquire, join(dir, 'release.lock'), { ...process.env, PATH: '' }).status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
