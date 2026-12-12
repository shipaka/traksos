import test from 'node:test';
import assert from 'node:assert/strict';
import {collectVolvoIllustrationLinks} from '../src/ops/prepareVolvoEditorialIllustrationLinks.ts';
import {makeVolvoEditorialRoutes} from '../src/ops/prepareVolvoEditorialRoutes20261212.ts';

test('Volvo routes reconcile all existing records without guessing format, model or variant',async()=>{
  const manifest=await collectVolvoIllustrationLinks();
  const routes=makeVolvoEditorialRoutes(manifest);
  assert.deepEqual([manifest.packets,manifest.records,manifest.groups.length,Object.keys(manifest.assets).length],[13,1850,69,30]);
  assert.equal(routes.summary.route.reduce((n,x)=>n+x.records,0),1850);
  assert.equal(routes.summary.scopes,60);
  assert.equal(routes.summary.repeated.length,216);
  for(const g of manifest.groups)for(const k of g.keys){
    const {protocol,ecu,variant}=g;
    const {code}=k;
    const exact=routes.resolveCode({protocol,ecu,variant,code});
    assert.equal(exact.status,'editorial-reference');
    if(exact.status!=='editorial-reference')throw Error('Missing '+code);
    assert.deepEqual(exact.row,{protocol,ecu,variant,...k,asset:g.asset,packet:g.packet});
    assert.deepEqual(exact.asset,manifest.assets[g.asset]);
    assert.deepEqual([exact.publicationReady,exact.vehicleFitment,exact.rights],[false,'not-established','manual-review-required']);
    for(const incomplete of [{code},{code,protocol,ecu},{code,ecu,variant},{code,variant,protocol}]){
      const pick=routes.resolveCode(incomplete);
      assert.equal(pick.status,'select-exact-scope');
      assert.ok(!Object.hasOwn(pick,'row'));
    }
    assert.deepEqual(routes.resolveCode({code,protocol,ecu,variant:'UNKNOWN_ARCHIVE_VARIANT'}),{status:'not-found'});
    assert.deepEqual(routes.resolveCode({code,protocol:'J1939',ecu,variant}),{status:'not-found'});
    assert.deepEqual(routes.resolveCode({code:' '+code,protocol,ecu,variant}),{status:'not-found'});
  }
  for(const {code,scopes} of routes.summary.repeated){
    const pick=routes.resolveCode({code});
    assert.equal(pick.status,'select-exact-scope');
    assert.ok(scopes.length>1);
    assert.ok(!Object.hasOwn(pick,'asset'));
  }
  for(const protocol of ['AUTOCOM','DELPHI']){
    assert.deepEqual(routes.resolveCode({protocol,code:'P0402-00'}),{status:'not-found'});
  }
});
