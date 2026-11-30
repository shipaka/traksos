import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeEntrancePoint,normalizeEntranceProposal,normalizeEntranceDecision,
  centerLocationFingerprint,entranceRequestHash,type CenterSnapshot} from '../src/domain/stoEntranceCorrection.ts';
import {StoEntranceCorrections} from '../src/services/stoEntranceCorrections.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerStoEntranceCorrectionRoutes} from '../src/http/stoEntranceCorrectionRoutes.ts';
import type {Db} from '../src/db/index.ts';

const id='11111111-1111-4111-8111-111111111111';
const point={lat:59.93,lng:30.3};
const proposal={point,landmark:'Ворота со стороны проезда',source:'site_visit',reference:'Осмотр въезда'};
test('point and landmark may be proposed separately; source is mandatory',()=>{
  assert.deepEqual(normalizeEntranceProposal(proposal),proposal);
  assert.ok(normalizeEntranceProposal({...proposal,point:null}));
  assert.ok(normalizeEntranceProposal({...proposal,landmark:null}));
  assert.equal(normalizeEntranceProposal({...proposal,point:null,landmark:null}),null);
  assert.equal(normalizeEntranceProposal({...proposal,reference:''}),null);
  assert.equal(normalizeEntranceProposal({...proposal,approved:true}),null);
});
test('bad GPS and user supplied flags are rejected',()=>{
  for(const p of [{lat:0,lng:0},{lat:91,lng:30},{lat:NaN,lng:30},{lat:'59.93',lng:30},{lat:59},{...point,hidden:true}])
    assert.equal(normalizeEntrancePoint(p),null);
  assert.equal(normalizeEntranceProposal({...proposal,point:{lat:0,lng:0}}),null);
  assert.equal(normalizeEntranceProposal({...proposal,landmark:'a\u0000bc'}),null);
});
test('approval requires explicit independently checked coordinates and evidence',()=>{
  const approved={decision:'approve',point,source:'site_visit',reference:'Акт осмотра 123',note:'Въезд проверен на месте',confirmed:true};
  assert.deepEqual(normalizeEntranceDecision(approved),approved);
  assert.equal(normalizeEntranceDecision({...approved,confirmed:false}),null);
  assert.equal(normalizeEntranceDecision({...approved,source:'public_map'}),null);
  assert.equal(normalizeEntranceDecision({...approved,point:null}),null);
  assert.equal(normalizeEntranceDecision({...approved,reference:'нет'}),null);
  assert.ok(normalizeEntranceDecision({decision:'reject',note:'Точка не подтверждена'}));
  assert.equal(normalizeEntranceDecision({decision:'reject',note:'Точка не подтверждена',point}),null);
});
test('fingerprint fences changed identity, coordinates and eligibility, idempotency is payload-bound',()=>{
  const center:CenterSnapshot={id,owner_id:id,name:'СТО',address:'Улица 123',...point,verification:'approved',paused:false};
  const hash=centerLocationFingerprint(center);
  for(const edit of [{lat:59.94},{name:'Другая СТО'},{address:'Улица 456'},{paused:true},{verification:'pending'},{owner_id:'other'}])
    assert.notEqual(centerLocationFingerprint({...center,...edit}),hash);
  assert.equal(centerLocationFingerprint({...center}),hash);
  const a=normalizeEntranceProposal(proposal)!;
  assert.notEqual(entranceRequestHash(id,a),entranceRequestHash(id,{...a,reference:'Новый источник'}));
});
test('candidate service and registrar are off by default, without touching DB',async()=>{
  const db=new Proxy({},{get(){throw new Error('must not access DB')}}) as Db;
  const service=new StoEntranceCorrections(db);
  const actor={id,roles:['client'],status:'active',phone:'',name:null,owner_id:null} as AuthUser;
  await assert.rejects(service.submit(actor,id,id,proposal),{status:404});
  const r=new Router();
  registerStoEntranceCorrectionRoutes(r,service);
  assert.equal(r.match('POST','/api/services/'+id+'/entrance-corrections'),null);
});
