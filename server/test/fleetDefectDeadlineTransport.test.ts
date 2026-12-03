import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFleetDefectDeadlineCalendar} from '../src/domain/fleetDefectDeadlineCalendar.ts';
import {createDefectDeadlineLoader,defectDeadlinePath} from '../../web/src/screens/fleetDefectDeadlineTransport.ts';
import {decodeDefectDeadlineCalendar} from '../../web/src/screens/fleetDefectDeadlineView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const req={organizationId:id(1),audience:'owner' as const,from:'2026-12-03',to:'2026-12-10'};
const data=()=>buildFleetDefectDeadlineCalendar({organizationId:req.organizationId,audience:req.audience,
  asOfMs:Date.parse('2026-12-03T08:00:00Z'),vehicles:{complete:true,items:[]},defects:{complete:true,items:[]}},req.from,req.to);
function deferred(){let resolve!:(v:unknown)=>void,reject!:(v:unknown)=>void;
  const promise=new Promise<unknown>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
test('exact authenticated GET path; no dynamic host or extra query',async()=>{
  assert.equal(defectDeadlinePath(req),'/api/fleet/organizations/'+id(1)+'/defect-deadlines?audience=owner&from=2026-12-03&to=2026-12-10');
  const seen:string[]=[];
  const loader=createDefectDeadlineLoader(req,{getToken:()=>'token',isCurrent:()=>true,get:async p=>{seen.push(p);return {...data(),privateField:'omit'};}});
  const result=await loader.load(req);
  assert.deepEqual(seen,[defectDeadlinePath(req)]);assert.equal('privateField' in result,false);
  assert.ok(decodeDefectDeadlineCalendar(result,req));
});
test('invalid paths and dates reject; exact role, organization and period bound',async()=>{
  for(const patch of [{organizationId:'../admin'},{from:'2026-02-30'},{to:'2027-03-01'}])
    assert.throws(()=>defectDeadlinePath({...req,...patch}));
  let calls=0;
  const loader=createDefectDeadlineLoader(req,{getToken:()=>'token',isCurrent:()=>true,get:async()=>{calls++;return data();}});
  for(const patch of [{organizationId:id(2)},{audience:'mechanic' as const},{to:'2026-12-11'}])
    await assert.rejects(loader.load({...req,...patch}),/scope_changed/);
  assert.equal(calls,0);
});
test('missing token or revoked host does not make a request',async()=>{
  for(const deps of [{getToken:()=>null,isCurrent:()=>true},{getToken:()=>'token',isCurrent:()=>false}]){
    let calls=0;const loader=createDefectDeadlineLoader(req,{...deps,get:async()=>{calls++;return data();}});
    await assert.rejects(loader.load(req),/scope_changed/);assert.equal(calls,0);
  }
});
test('pending success denied after token change, host revocation or retirement',async()=>{
  for(const mode of ['token','host','retire']){
    let token='a',allowed=true;const d=deferred();
    const loader=createDefectDeadlineLoader(req,{getToken:()=>token,isCurrent:()=>allowed,get:()=>d.promise});
    const pending=loader.load(req);
    if(mode==='token')token='b';else if(mode==='host')allowed=false;else loader.retire();
    d.resolve(data());await assert.rejects(pending,/scope_changed/);
  }
});
test('out-of-order responses cannot replace a newer read',async()=>{
  const a=deferred(),b=deferred();let calls=0;
  const loader=createDefectDeadlineLoader(req,{getToken:()=>'token',isCurrent:()=>true,get:()=>++calls===1?a.promise:b.promise});
  const old=loader.load(req),fresh=loader.load(req);
  b.resolve(data());assert.ok(await fresh);a.resolve(data());await assert.rejects(old,/scope_changed/);
});
test('wrong scope and contradictory response rejected by existing decoder',async()=>{
  for(const raw of [{...data(),organizationId:id(9)},{...data(),summary:{...data().summary,observedOverdue:1}}]){
    const loader=createDefectDeadlineLoader(req,{getToken:()=>'token',isCurrent:()=>true,get:async()=>raw});
    await assert.rejects(loader.load(req),/invalid_defect_deadline_calendar/);
  }
});
test('current request preserves transport failure; old failure becomes scope change',async()=>{
  let allowed=true;const d=deferred(),error=Error('network');
  const loader=createDefectDeadlineLoader(req,{getToken:()=>'token',isCurrent:()=>allowed,get:()=>d.promise});
  const pending=loader.load(req);allowed=false;d.reject(error);await assert.rejects(pending,/scope_changed/);
  allowed=true;await assert.rejects(loader.load(req),e=>e===error);
});
