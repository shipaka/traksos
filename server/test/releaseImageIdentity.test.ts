import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(new URL('../../deploy/update-site.sh', import.meta.url));
const source = readFileSync(file, 'utf8');
const sha = 'a'.repeat(40);
const image = 'sha256:' + 'b'.repeat(64);
function shellFunction(name: string) {
  const match = source.match(new RegExp('^' + name + '\\(\\) \\{\\n[\\s\\S]*?^\\}', 'm'));
  assert.ok(match, name);
  return match[0];
}
function bash(script: string, env: Record<string,string> = {}) {
  const result = spawnSync('/bin/bash', ['-c', script], {
    env: { ...process.env, NODE_BIN: process.execPath, TRAKSOS_RELEASE_REV: sha,
      RELEASE_IMAGE: image, ...env }, encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(result.error);
  return result;
}

test('release health compares the operator SHA and exact sandbox mode, not container env', () => {
  const runner = [
    'runner() {',
    '  [[ "$1" == node && "$2" == -e && "$#" == 5 ]] || return 92',
    '  "$NODE_BIN" -e "globalThis.fetch=async (url, opts)=>{if(url!==\\\"http://127.0.0.1:8080/api/health\\\"||opts.redirect!==\\\"error\\\"||!opts.signal)throw Error(\\\"bad request\\\");return {ok:true,json:async()=>JSON.parse(process.env.FIXTURE)};}; $3" "$4" "$5"',
    '}',
  ].join('\n');
  for (const [mode, fixture, expected] of [
    ['sandbox', { db: true, sandbox: true, buildRevision: sha }, 0],
    ['production', { db: true, sandbox: false, buildRevision: sha }, 0],
    ['sandbox', { db: true, sandbox: true, buildRevision: 'c'.repeat(40) }, 1],
    ['production', { db: true, sandbox: true, buildRevision: sha }, 1],
    ['sandbox', { db: 'true', sandbox: true, buildRevision: sha }, 1],
  ] as const) {
    const result = bash(shellFunction('release_health') + '\n' + runner + '\nrelease_health ' + mode + ' runner',
      { FIXTURE: JSON.stringify(fixture), TRAKSOS_BUILD_REV: fixture.buildRevision });
    assert.equal(result.status, expected, result.stderr);
  }
});

test('release image guard rejects missing or different container image', () => {
  const script = [
    'fail() { exit 1; }',
    'docker() { [[ "$*" == "inspect -f {{.Image}} fixture" ]] || return 92; printf "%s\\n" "$ACTUAL_IMAGE"; }',
    'release_image="$RELEASE_IMAGE"',
    shellFunction('assert_release_image'),
    'assert_release_image fixture',
  ].join('\n');
  assert.equal(bash(script, { ACTUAL_IMAGE: image }).status, 0);
  assert.equal(bash(script, { ACTUAL_IMAGE: 'sha256:' + 'c'.repeat(64) }).status, 1);
  assert.equal(bash(script, { ACTUAL_IMAGE: '' }).status, 1);
});

test('release script verifies sandbox before production replacement and disallows builds or pulls', () => {
  const syntax = spawnSync('/bin/bash', ['-n', file], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);
  const sandbox = source.indexOf('up -d --no-deps --no-build --pull never sandbox-app');
  const production = source.indexOf('docker compose up -d --no-deps --no-build --pull never app');
  const verify = source.indexOf('assert_release_image "$("' + ');
  const checkout = source.indexOf('Checkout revision changed during release');
  assert.ok(sandbox >= 0 && verify > sandbox && checkout > verify && production > checkout);
  assert.ok(source.indexOf('assert_release_image "$(docker compose ps -q app)"') > production);
});
 + '{sandbox_compose[@]}" ps -q sandbox-app)"');
  const checkout = source.indexOf('Checkout revision changed during release');
  assert.ok(sandbox >= 0 && verify > sandbox && checkout > verify && production > checkout);
  assert.ok(source.indexOf('assert_release_image "$(docker compose ps -q app)"') > production);
});
