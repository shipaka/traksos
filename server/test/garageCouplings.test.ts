import test from 'node:test';
import assert from 'node:assert/strict';
import {couplingInput,registerTrailers,listTrailers,accessibleTrailer} from '../src/services/garageTrailers.ts';
import {Router} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
test('coupling update is explicit and revision-checked',()=>{
 const id='12345678-1234-4234-8234-123456789abc';
 assert.equal(couplingInput.safeParse({truckId:id,revision:1}).success,true);
 assert.equal(couplingInput.safeParse({truckId:null,revision:2}).success,true);
 assert.equal(couplingInput.safeParse({truckId:id,revision:0}).success,false);
 assert.equal(couplingInput.safeParse({truckId:id,revision:1,ownerId:id}).success,false);
 const r=new Router();registerTrailers(r,{} as Db);
 assert.equal(r.match('POST','/api/me/mini-trailers/'+id+'/coupling')?.route.auth,true);
 assert.equal(r.match('GET','/api/me/mini-trailers/'+id+'/couplings')?.route.auth,true);
});
test('driver reads use live assignment and active coupling rather than copied driver data',async()=>{
 const sql:string[]=[];
 const q={query:async(s:string)=>{sql.push(s);return [];},one:async(s:string)=>{sql.push(s);return null;}} as Queryable;
 await listTrailers(q,'actor',true);await accessibleTrailer(q,'actor','trailer',true);
 for(const s of sql){assert.ok(s.includes('g.ended_at is null'));assert.ok(s.includes('v.driver_id=u.id'));assert.ok(s.includes('u.owner_id::text=t.owner_id'));assert.ok(s.includes('t.archived_at is null'));}
});
