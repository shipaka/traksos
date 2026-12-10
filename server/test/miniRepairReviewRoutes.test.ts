import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp,writeFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Router } from '../src/http/router.ts';
import { parseMiniReferenceSnapshot } from '../src/domain/miniReferenceSnapshot.ts';
import { createMiniRepairReviewLoader,searchMiniRepairReview,registerMiniRepairReviewRoutes } from '../src/http/miniRepairReviewRoutes.ts';

const row={family:'trailer:TEST_A',format:'display_reference',code:'001',description:'Датчик',scope:'Test only',source:'https://example.com/manual',repair:{scope:'Test',location:'Sensor',checks:['Check'],measurements:['Test value'],wiring:null,originalPageReviewed:true,materials:[]}};
const other={...row,family:'trailer:TEST_B',repair:null};
const raw=Buffer.from(JSON.stringify({schema:2,publication:'research_only',rowCount:2,rows:[row,other]}));
const snapshot=parseMiniReferenceSnapshot(raw);
test('admin only, exact keys, counts and missing filter',()=>{
  const router=new Router();registerMiniRepairReviewRoutes(router,async()=>snapshot);
  assert.deepEqual(router.match('GET','/api/admin/mini-research/repair-catalog')?.route.auth,['admin']);
  assert.throws(()=>searchMiniRepairReview(snapshot,['master'],new URLSearchParams()),{status:403});
  const r=searchMiniRepairReview(snapshot,['admin'],new URLSearchParams('family=trailer:TEST_A&code=001'));
  assert.ok(r.available);assert.equal(r.total,1);assert.equal(r.counts.repair,1);assert.equal(r.counts.measurements,1);
  assert.equal(r.records[0].family,row.family);
  assert.equal(r.counts.total,2);assert.equal(r.searchCounts.total,1);
  assert.deepEqual(r.families.find(x=>x.family===row.family)?.formats,['display_reference']);
  const m=searchMiniRepairReview(snapshot,['admin'],new URLSearchParams('filter=missing'));
  assert.ok(m.available);assert.equal(m.records[0].family,other.family);
  const z=searchMiniRepairReview(snapshot,['admin'],new URLSearchParams('code=1'));
  assert.ok(z.available);assert.equal(z.total,0);
});
test('reject invalid queries and report unavailable explicitly',()=>{
  for(const q of ['page=0','filter=bad','family=unknown','code=1&code=2','path=/etc/passwd','format=ABC'])
    assert.throws(()=>searchMiniRepairReview(snapshot,['admin'],new URLSearchParams(q)),{status:400});
  assert.deepEqual(searchMiniRepairReview(null,['admin'],new URLSearchParams()),{available:false,publication:'research_only'});
});
test('only pinned version two local snapshot is available',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'mini-repair-'));
  try{
    const path=join(dir,'snapshot.json');await writeFile(path,raw);
    const digest=createHash('sha256').update(raw).digest('hex');
    assert.equal((await createMiniRepairReviewLoader(path,digest)())?.rowCount,2);
    const rejected=createMiniRepairReviewLoader(path,'0'.repeat(64));
    assert.equal(await rejected(),null);assert.equal(rejected.unavailableReason(),'snapshot_rejected');
    assert.equal(createMiniRepairReviewLoader().unavailableReason(),'not_configured');
    assert.equal(await createMiniRepairReviewLoader(path)(),null);
    const v1=Buffer.from(JSON.stringify({schema:1,publication:'research_only',rowCount:1,rows:[Object.fromEntries(Object.entries(row).filter(([k])=>k!=='repair'))]}));
    await writeFile(path,v1);
    assert.equal(await createMiniRepairReviewLoader(path,createHash('sha256').update(v1).digest('hex'))(),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});
