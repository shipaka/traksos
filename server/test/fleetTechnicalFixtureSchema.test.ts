import test from 'node:test';
import assert from 'node:assert/strict';
import {gitBlobHash,fixtureIdentityAllowed,loadTechnicalFixtureBundle} from '../src/db/fleetTechnicalFixtureSchema.ts';
import {technicalFixtureTables,technicalFixtureScripts} from '../src/db/fleetTechnicalFixtureSchemaPlan.ts';
test('exact canonical DDL files are pinned in dependency order',async()=>{
  const bundle=await loadTechnicalFixtureBundle();
  assert.equal(bundle.files.length,21);
  assert.match(bundle.digest,/^[0-9a-f]{64}$/);
  const i=(part:string)=>technicalFixtureScripts.findIndex(x=>x.path.includes(part));
  assert.ok(i('organization_foundation')<i('fleet_component_candidate'));
  assert.ok(i('fleet_own_catalog')<i('fleet_own_stock'));
  assert.ok(i('fleet_component_candidate')<i('component_service_registry'));
  assert.ok(i('component_service_registry')<i('component_service_tasks'));
  const actual=bundle.files.flatMap(f=>Array.from(f.sql.matchAll(/^create table\s+([a-z0-9_]+)/gmi),m=>m[1]));
  assert.deepEqual([...actual].sort(),[...technicalFixtureTables].sort());
});
test('fixture identity must match independent nonce and isolated name',()=>{
  const name='traksos_fleet_fixture_ci',nonce='a'.repeat(64);
  assert.equal(fixtureIdentityAllowed(name,name,nonce,nonce),true);
  assert.equal(fixtureIdentityAllowed('traksos','traksos',nonce,nonce),false);
  assert.equal(fixtureIdentityAllowed(name,name,'b'.repeat(64),nonce),false);
  assert.equal(fixtureIdentityAllowed(name,'traksos_fleet_fixture_other',nonce,nonce),false);
});
test('git blob hashing includes exact bytes',()=>{
  assert.equal(gitBlobHash(Buffer.from('')),'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391');
  assert.notEqual(gitBlobHash(Buffer.from('a')),gitBlobHash(Buffer.from('a\n')));
});
