import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedSummary,shareSelection,registerMiniSharing,sharedAsset} from '../src/services/miniSharing.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
test('explicit selected lines only, no location or credentials',()=>{
 const p={observedAt:100,vehicle:'TRUCK',maker:'Volvo',model:'FH',blockLabel:'Unknown',part:'',format:'UDS',outcome:'PARTIAL',kind:'OFFLINE_IMPORT',details:['A','private','B'],location:{lat:1,lon:2},accountId:'private',token:'secret'};
 const result=sharedSummary(p,[0,2]);
 assert.deepEqual(result.details,['A','B']);
 assert.equal('location' in result,false);assert.equal('accountId' in result,false);assert.equal('token' in result,false);
 assert.throws(()=>sharedSummary(p,[3]));
 assert.equal(shareSelection.safeParse({indices:[0,0]}).success,false);
 assert.equal(shareSelection.safeParse({indices:[]}).success,false);
});
test('all sharing routes require authenticated web session',()=>{
 const r=new Router();registerMiniSharing(r,{} as Db,()=>true);
 for(const [m,p] of [['POST','mini-reports/x/share'],['DELETE','mini-reports/x/share'],['GET','mini-shared-reports'],['DELETE','mini-shared-reports/x']])
  assert.equal(r.match(m,'/api/me/'+p)?.route.auth,true);
});

test('share uses only the corresponding asset from the linked order',()=>{
 const order={vehicle_id:'truck',garage_trailer_id:'trailer'};
 assert.deepEqual(sharedAsset('TRUCK',order),{vehicleId:'truck',trailerId:null});
 assert.deepEqual(sharedAsset('TRAILER',order),{vehicleId:null,trailerId:'trailer'});
 assert.deepEqual(sharedAsset('TRAILER',{...order,garage_trailer_id:null}),{vehicleId:null,trailerId:null});
 assert.deepEqual(sharedAsset('UNKNOWN',order),{vehicleId:null,trailerId:null});
});
