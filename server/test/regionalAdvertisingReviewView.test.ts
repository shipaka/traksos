import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeRegionalAdvertising,regionalAdvertisingCanApply,regionalAdvertisingCurrent,REGIONAL_ADVERTISING_LABELS}
  from '../../web/src/screens/regionalAdvertisingReviewView.ts';

const now=Date.parse('2026-12-01T10:00:00.000Z');
const scope={regionId:'spb',service:'diag',from:'2026-11-23T00:00:00.000Z',to:'2026-11-30T00:00:00.000Z'};
const cap={releaseId:'r1',scope};
const release=()=>({methodology:'regional-advertising-review-v1',releaseId:'r1',scope:{...scope},
  expiresAt:'2026-12-02T00:00:00.000Z',recommendation:'review_spend_and_coverage'});

test('accepts only fixed release identity, returns a fresh coarse DTO',()=>{
  const raw=release(),out=decodeRegionalAdvertising(raw,cap,now);
  assert.deepEqual(out,raw);assert.notEqual(out,raw);
  assert.ok(!('status' in out));assert.notEqual(out.scope,raw.scope);
  assert.deepEqual(decodeRegionalAdvertising({status:'unavailable'},cap,now),{status:'unavailable'});
});
test('rejects private extras and unexpected statuses',()=>{
  for(const x of [{...release(),spendKopecks:10000},{...release(),scope:{...scope,pointId:'p1'}},
    {status:'unavailable',reason:'small_sample'},{...release(),recommendation:'stop_campaign'},null])
    assert.throws(()=>decodeRegionalAdvertising(x,cap,now));
});
test('never substitutes other release, region, service or period',()=>{
  for(const x of [{...release(),releaseId:'r2'},...[
    {regionId:'lo'},{service:'tow'},{from:'2026-11-24T00:00:00.000Z'},{to:'2026-11-29T00:00:00.000Z'},
  ].map(p=>({...release(),scope:{...scope,...p}}))])assert.throws(()=>decodeRegionalAdvertising(x,cap,now));
});
test('strict UTC, completed window and expiry fence',()=>{
  for(const x of [{...release(),expiresAt:'2026-12-01T10:00:00.000Z'},
    {...release(),expiresAt:'2026-12-02T00:00:00Z'},{...release(),expiresAt:'2026-02-30T00:00:00.000Z'}])
    assert.throws(()=>decodeRegionalAdvertising(x,cap,now));
  const future={...scope,to:'2026-12-02T00:00:00.000Z'};
  assert.throws(()=>decodeRegionalAdvertising({...release(),scope:future},{...cap,scope:future},now));
  const result=decodeRegionalAdvertising(release(),cap,now);
  assert.ok(!('status' in result));
  assert.equal(regionalAdvertisingCurrent(result,now),true);
  assert.equal(regionalAdvertisingCurrent(result,Date.parse(result.expiresAt)),false);
});
test('late response after scope, bearer, auth or foreground change is discarded',()=>{
  const live={requestGeneration:7,currentGeneration:7,requestToken:'a',currentToken:'a',
    authorized:true,foreground:true,online:true};
  assert.equal(regionalAdvertisingCanApply(live),true);
  for(const change of [{currentGeneration:8},{currentToken:'b'},{currentToken:null},{authorized:false},
    {foreground:false},{online:false}])assert.equal(regionalAdvertisingCanApply({...live,...change}),false);
});
test('negative joint signal does not promise adequate supply',()=>{
  const result=decodeRegionalAdvertising({...release(),recommendation:'no_joint_signal'},cap,now);
  assert.ok(!('status' in result));
  assert.match(REGIONAL_ADVERTISING_LABELS[result.recommendation],/не доказана/);
});
