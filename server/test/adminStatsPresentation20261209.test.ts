import test from 'node:test';
import assert from 'node:assert/strict';
import {validAdminSummarySection,fillAdminStatsDays,adminAverageCheck} from '../../web/src/screens/adminStatsPresentation20261209.ts';
import {StatsService} from '../src/services/stats.ts';
test('summary rejects malformed sections independently and allows null metrics',()=>{
 assert.equal(validAdminSummarySection('money',undefined),false);
 assert.equal(validAdminSummarySection('today',{orders:2,mastersOnline:201,towOnline:0,disputesOpen:1,modOpen:1}),true);
 assert.equal(validAdminSummarySection('work',{mastersOnline:1,towOnline:0,arriveMedianMin:null,consultToVisit:null,newClients:2}),true);
 assert.equal(validAdminSummarySection('work',{mastersOnline:1,towOnline:0,arriveMedianMin:'20',consultToVisit:null,newClients:2}),false);
});
test('Moscow calendar includes zero days and refuses an unknown or inconsistent window',()=>{
 const rows=[{day:'2026-12-01',created:2,completed:1,no_performer:0},{day:'2026-12-09',created:1,completed:0,no_performer:0}];
 const filled=fillAdminStatsDays(rows,'2026-11-30T21:15:00Z','2026-12-09T08:00:00Z');
 assert.equal(filled?.length,9);
 assert.deepEqual(filled?.[1],{day:'2026-12-02',created:0,completed:0,no_performer:0});
 assert.equal(fillAdminStatsDays(rows,undefined,'2026-12-09T08:00:00Z'),null);
 assert.equal(fillAdminStatsDays([...rows,rows[0]],'2026-11-30T21:15:00Z','2026-12-09T08:00:00Z'),null);
});
test('a completed zero-price observation is distinct from no observations',()=>{
 const format=(v:number)=>v+' ₽';
 assert.equal(adminAverageCheck(0,1,format),'0 ₽');
 assert.equal(adminAverageCheck(0,0,format),'—');
 assert.equal(adminAverageCheck(null,1,format),'—');
});
test('consultation numerator uses the identical completed monthly parent cohort and exists per parent',async()=>{
 let sql='';
 const q={query:async()=>[],one:async(s:string)=>{if(s.includes('as consults_to_visit')){sql=s;return {consults:2,consults_to_visit:1};}return {clients:0,returned:0};}};
 const db={tx:async(fn:(v:unknown)=>Promise<unknown>)=>fn(q)};
 const service=new StatsService(db as never,()=>new Date('2026-12-09T08:00:00Z'));
 const r=await service.summary();
 assert.match(sql,/c\.service='consult' and c\.status='completed' and c\.created_at >= \$2/);
 assert.match(sql,/exists \(select 1 from orders v where v\.consult_of=c\.id and v\.created_at >= \$2\)/);
 assert.equal(r.work.consultToVisit,0.5);
});
