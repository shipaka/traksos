import test from 'node:test';
import assert from 'node:assert/strict';
import { displayImport,displayDecision,displayProposal,makeDisplayProposal,registerMiniDisplayResearch } from '../src/services/miniDisplayResearch.ts';
import { Router } from '../src/http/router.ts';
import type { Db } from '../src/db/index.ts';
const group={edition:'VIE_101',target:'vie-tebs',code:'999/99',status:'NOT_FOUND'};
const row={schema:1,kind:'DISPLAY_REFERENCE_GAPS',items:[{group,count:1}]};
test('display snapshots stay separate and edition scoped',()=>{
  assert.equal(displayImport.safeParse(row).success,true);
  for(const patch of [{target:'zf-tebs-e'},{code:'12345678901234567'},{status:'EXACT_REFERENCE'},{raw:'001122'}])
    assert.equal(displayImport.safeParse({...row,items:[{group:{...group,...patch},count:1}]}).success,false);
  assert.equal(displayImport.safeParse({...row,items:[...row.items,...row.items]}).success,false);
  assert.equal(displayDecision.safeParse({group,revision:0,status:'DOCUMENTED',evidence:''}).success,false);
  assert.equal(displayDecision.safeParse({group,revision:0,status:'DOCUMENTED',evidence:'Reference reviewed'}).success,true);
});
test('display research is administrator only',()=>{
  const r=new Router();registerMiniDisplayResearch(r,{} as Db,()=>false);
  for(const [method,path] of [['POST','import'],['GET','groups'],['POST','review'],['POST','proposal'],['POST','history']])
    assert.deepEqual(r.match(method,'/api/admin/mini-display-research/'+path)?.route.auth,['admin']);
});

test('proposals pin the reviewed scope and base revision but never publish',()=>{
  const input={group,revision:1,baseCommit:'a'.repeat(40),component:'Test component',condition:'Test condition',
    sourceUrl:'https://example.org/manual',document:'Synthetic example',locator:'Table 1'};
  const valid=displayProposal.parse(input);
  const draft=makeDisplayProposal(valid,'Synthetic test evidence');
  assert.equal(draft.publication,'REVIEW_ONLY');
  assert.equal(draft.reviewRevision,1);
  assert.deepEqual(draft.group,group);
  for(const patch of [{revision:0},{baseCommit:'main'},{baseCommit:'0'.repeat(40)},{locator:''},
    {sourceUrl:'http://example.org/manual'},{sourceUrl:'https://user:pass@example.org/manual'},
    {condition:group.code},{publish:true}])
    assert.equal(displayProposal.safeParse({...input,...patch}).success,false);
});

test('review and proposal use the dedicated audit table in their transaction',async()=>{
  const statements:string[]=[];
  const q={
    one:async(sql:string)=>{statements.push(sql);return sql.includes('update ')?{revision:2}:{status:'DOCUMENTED',revision:2,evidence:'Source checked'};},
    query:async(sql:string)=>{statements.push(sql);return [];}
  };
  const db={tx:async(fn:(q:unknown)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const r=new Router();registerMiniDisplayResearch(r,db,()=>false);
  const ctx={user:{id:'admin-test'},rawBody:'{}'};
  const review=r.match('POST','/api/admin/mini-display-research/review')!.route.handler;
  await review({...ctx,body:{group,revision:1,status:'DOCUMENTED',evidence:'Source checked'}});
  const proposal=r.match('POST','/api/admin/mini-display-research/proposal')!.route.handler;
  await proposal({...ctx,body:{group,revision:2,baseCommit:'a'.repeat(40),component:'Test component',
    condition:'Test condition',sourceUrl:'https://example.org/manual',document:'Example',locator:'Table 1'}});
  assert.equal(statements.filter(s=>s.includes('insert into mini_display_research_history')).length,2);
  assert.equal(statements.some(s=>s.includes('insert into audit_log')),false);
});
test('history remains disabled in sandbox',async()=>{
  const r=new Router();registerMiniDisplayResearch(r,{} as Db,()=>true);
  const h=r.match('POST','/api/admin/mini-display-research/history')!.route.handler;
  await assert.rejects(async()=>h({body:{group}}),{status:403});
});
