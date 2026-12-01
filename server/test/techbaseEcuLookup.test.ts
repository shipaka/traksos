import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupEcu, normalizeEcuIdentifier, type EcuIndex, type EcuReference } from '../src/domain/techbaseEcuLookup.ts';
import { registerTechbaseEcuRoutes } from '../src/http/techbaseEcuRoutes.ts';
import { Router } from '../src/http/router.ts';

// Synthetic identifiers only. No manufacturer compatibility claim.
const ref: EcuReference = { documentId: 'haldex-gen3', manufacturer: 'Haldex',
  partNumber: 'SYN-001', aliases: ['SYN 001'], revision: 'A',
  evidenceReference: 'synthetic fixture', reviewedOn: '2026-11-18' };
const index: EcuIndex = { coverage: 'partial', references: [ref] };
const q = { manufacturer: 'haldex', partNumber: 'syn-001', revision: 'a' };

test('normalization preserves separators, zeroes and rejects confusable letters', () => {
  assert.equal(normalizeEcuIdentifier('  ab-001  '), 'AB-001');
  assert.equal(normalizeEcuIdentifier('АB-001'), null);
  assert.notEqual(normalizeEcuIdentifier('AB-001'), normalizeEcuIdentifier('AB001'));
  assert.equal(lookupEcu(q, index, ['master']).status, 'identifier_match');
  assert.equal(lookupEcu({...q, partNumber:'SYN 001'}, index, ['master']).candidates[0]?.match, 'alias');
  assert.equal(lookupEcu({...q, partNumber:'SYN-01'}, index, ['master']).status, 'unknown');
  assert.equal(lookupEcu({...q, manufacturer:'WABCO'}, index, ['master']).status, 'unknown');
});
test('revision and collision do not silently become compatibility', () => {
  assert.equal(lookupEcu({...q, revision:undefined}, index, ['master']).status, 'revision_required');
  assert.equal(lookupEcu({...q, revision:'B'}, index, ['master']).status, 'unknown');
  assert.equal(lookupEcu(q,index,['master']).compatibility, 'unknown');
  const collision: EcuIndex = { coverage:'partial', references:[ref,{...ref,partNumber:'SYN-002',aliases:['SYN-001']}] };
  assert.deepEqual(lookupEcu(q,collision,['master']).candidates, []);
  assert.equal(lookupEcu(q,collision,['master']).status, 'ambiguous');
});
test('no specialist disclosure and explicit unavailable/unknown coverage', () => {
  assert.deepEqual(lookupEcu(q,index,['client']).candidates, []);
  assert.equal(lookupEcu(q,{coverage:'unavailable',references:[ref]},['master']).status,'unavailable');
  assert.equal(lookupEcu(q,{coverage:'partial',references:[]},['master']).status,'unknown');
  assert.equal(lookupEcu(q,{coverage:'partial',references:[{...ref, documentId:'zf-ebs31'}]},['master']).status,'unknown');
});
test('registrar rechecks live authorization after index read and rejects unknown input keys', async () => {
  const router = new Router();
  let calls = 0;
  let loads = 0;
  registerTechbaseEcuRoutes(router, {
    authorize: async () => ++calls === 1 ? ['master'] : null,
    loadApprovedIndex: async () => { loads++; return index; },
    admitSearch: async () => true,
    allowedDocumentIds: async (_user, ids) => ids
  });
  const handler = router.match('POST','/api/techbase/ecu-search')!.route.handler;
  await assert.rejects(async () => handler({user:{},body:q}), {status:403});
  assert.equal(loads,1);
  calls = 0;
  await assert.rejects(async () => handler({user:{},body:{...q,documentId:'fake'}}), {status:400});
  assert.equal(loads,1);
});

test('optional route filters revoked documents before ambiguity and honors search budget', async () => {
  const router = new Router();
  let allowed = true;
  let loads = 0;
  registerTechbaseEcuRoutes(router, {
    authorize: async () => ['master'],
    admitSearch: async () => allowed,
    loadApprovedIndex: async () => { loads++; return { coverage:'partial', references:[ref,
      {...ref, documentId:'haldex-gen3-install-pdf', partNumber:'SYN-002', aliases:['SYN-001']} ] }; },
    allowedDocumentIds: async () => ['haldex-gen3']
  });
  const handler = router.match('POST','/api/techbase/ecu-search')!.route.handler;
  const response = await handler({user:{},body:q,ip:'test'});
  assert.equal(response.status,'identifier_match');
  assert.equal(response.candidates.length,1);
  allowed = false;
  await assert.rejects(async () => handler({user:{},body:q,ip:'test'}), {status:403});
  assert.equal(loads,1);
});
