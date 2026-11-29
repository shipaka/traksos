import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('both release entrypoints acquire the same host lock before side effects',()=>{
  const root=new URL('../../deploy/',import.meta.url);
  const launch=fileURLToPath(new URL('launch.sh',root));
  const update=fileURLToPath(new URL('update-site.sh',root));
  for(const file of [launch,update]) {
    execFileSync('bash',['-n',file]);
    const source=readFileSync(file,'utf8');
    const lock=source.indexOf('acquire_release_lock /run/lock/traksos-release.lock');
    assert.ok(lock>=0);
    assert.ok(source.indexOf('release-lock.sh')<lock);
    assert.ok(source.indexOf('git ')>lock);
    assert.ok(source.indexOf('docker compose version')>lock);
    assert.ok(source.indexOf('docker compose up')>lock);
  }
  const source=readFileSync(launch,'utf8');
  assert.ok(source.indexOf('checkout_status=')<source.indexOf('cp .env.example .env'));
  assert.match(source,/checkout_status=.*\|\|\s*\{/);
  assert.ok(source.indexOf('acquire_release_lock')<source.indexOf('cp .env.example .env'));
});
