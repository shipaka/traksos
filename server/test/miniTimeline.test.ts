import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticTimeline,sortTimeline,trailerTimeline} from '../src/services/miniTimeline.ts';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const owner:AuthUser={id:'owner',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const driver:AuthUser={...owner,id:'driver',roles:['driver'],owner_id:'owner'};
test('chronological ordering, no input mutation',()=>{
 const rows=[{id:'a',kind:'diagnostic',at:'2026-01-01T00:00:00Z'},{id:'b',kind:'received',at:'2026-02-01T00:00:00Z'}];
 assert.deepEqual(sortTimeline(rows).map(r=>r.id),['b','a']);assert.equal(rows[0]?.id,'a');
});
test('driver gets only personal report metadata',async()=>{
 const sql:{s:string,p:unknown[]|undefined}[]=[];
 const q={query:async(s:string,p?:unknown[])=>{sql.push({s,p});return [];}} as unknown as Queryable;
 await diagnosticTimeline(q,driver,'truck','truck');
 await trailerTimeline(q,driver,'trailer',true);
 assert.equal(sql.length,4);
 for(const r of sql.slice(0,2)){assert.equal(r.p?.[0],'driver');assert.ok(r.s.includes('owner_id=$1'));assert.ok(!r.s.includes("payload->'location'"));assert.ok(!r.s.includes('mini_shared_reports'));}
 assert.deepEqual(sql[2]?.p,['owner','trailer','driver']);
 assert.ok(sql[2]?.s.includes('created_by=$3'));
 assert.deepEqual(sql[3]?.p,['owner','trailer','driver']);
 assert.ok(sql[3]?.s.includes('b.created_by=$3'));
 await assert.rejects(trailerTimeline(q,driver,'trailer',false));
 assert.equal(sql.length,4);
});
test('owner receives only shares addressed to that owner and vehicle',async()=>{
 const sql:string[]=[];
 const q={query:async(s:string)=>{sql.push(s);return [];}} as unknown as Queryable;
 await diagnosticTimeline(q,owner,'truck','truck');
 assert.equal(sql.length,2);assert.ok(sql[1]?.includes('s.recipient_id=$1 and s.vehicle_id=$2'));assert.ok(sql[1]?.includes('v.owner_id::text=s.recipient_id'));
});

test('received trailer reports require recipient ownership and explicit order trailer identity',async()=>{
 const sql:string[]=[];
 const q={query:async(s:string)=>{sql.push(s);return [];}} as unknown as Queryable;
 await diagnosticTimeline(q,owner,'trailer','trailer');
 assert.equal(sql.length,2);
 assert.ok(sql[1]?.includes('s.recipient_id=$1 and s.trailer_id=$2'));
 assert.ok(sql[1]?.includes('t.owner_id=s.recipient_id'));
 assert.ok(sql[1]?.includes('o.garage_trailer_id=t.id'));
});
