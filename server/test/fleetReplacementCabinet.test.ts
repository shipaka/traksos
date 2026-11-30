import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {compareFleetReplacement} from '../src/domain/fleetReplacementScenario.ts';
import {buildReplacementRequest,decodeReplacement,replacementFields,replaceFields,rublesToKopecks} from '../../web/src/screens/fleetReplacementView.ts';

const id='10000000-0000-4000-8000-000000000001';
const periods:[{from:string;toExclusive:string},{from:string;toExclusive:string}]=[
  {from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}];
const draft=(keys:readonly string[])=>Object.fromEntries(keys.map(k=>[k,{low:'0',high:'100,25'}]));
const request=(vehicleId=id)=>buildReplacementRequest({vehicleIds:[vehicleId],periods},[vehicleId],'12',draft(replacementFields),draft(replaceFields))!;

test('exact kopecks, unknown ranges and scope validation',()=>{
  assert.equal(rublesToKopecks('100,25'),10025);
  assert.equal(rublesToKopecks('0.01'),1);
  assert.equal(rublesToKopecks('10000000000.01'),null);
  for(const s of ['','-1','1e3','1.001','NaN'])assert.equal(rublesToKopecks(s),null);
  const a=draft(replacementFields);a.maintenance={low:'',high:''};
  const b=draft(replaceFields);
  assert.equal(buildReplacementRequest({vehicleIds:[id],periods},[id],'12',a,b)?.scenario.keep.maintenance,null);
  assert.equal(buildReplacementRequest({vehicleIds:[id],periods},[],'12',a,b),null);
  a.maintenance={low:'10',high:'5'};
  assert.equal(buildReplacementRequest({vehicleIds:[id],periods},[id],'12',a,b),null);
});
test('response bound to vehicle, assumptions, history and comparison',()=>{
  const q=request();
  const raw={vehicleId:id,forecast:compareFleetReplacement({...q.scenario,historical:null}),
    history:{source:'order_ledger',bankVerified:false,fullCostVerified:false,
      periods:periods.map(p=>({...p,coverage:'partial',observedKopecks:null}))}};
  assert.ok(decodeReplacement(raw,q));
  assert.equal(decodeReplacement({...raw,vehicleId:'foreign'},q),null);
  assert.equal(decodeReplacement({...raw,forecast:{...raw.forecast,horizonMonths:24}},q),null);
  assert.equal(decodeReplacement({...raw,history:{...raw.history,bankVerified:true}},q),null);
  assert.equal(decodeReplacement({...raw,forecast:{...raw.forecast,comparison:'equal'}},q),null);
});
test('replacement API remains disabled by default even if cost comparison is enabled',{timeout:60000},async()=>{
  const t=await setup({fleetCostComparisonEnabled:true});
  try{
    const a=await t.login('+79996541031');
    const result=await t.api('GET','/api/fleet/replacement-scenario/capability',undefined,a.token);
    assert.equal(result.status,404);
  }finally{await t.close();}
});
test('separate replacement gate, live owner and actual report',{timeout:60000},async()=>{
  const t=await setup({fleetReplacementEnabled:true});
  try{
    const a=await t.login('+79996541032'),b=await t.login('+79996541033');
    const vehicleId=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    assert.deepEqual(ok(await t.api('GET','/api/fleet/replacement-scenario/capability',undefined,a.token)),{enabled:true});
    const result=ok(await t.api('POST','/api/fleet/replacement-scenario',request(vehicleId),a.token));
    assert.ok(decodeReplacement(result,request(vehicleId)));
    assert.equal((await t.api('POST','/api/fleet/replacement-scenario',request(vehicleId),b.token)).status,403);
    assert.equal((await t.api('GET','/api/fleet/cost-comparison/capability',undefined,a.token)).status,404);
  }finally{await t.close();}
});
