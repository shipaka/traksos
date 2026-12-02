import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildExpenseManifest,expenseManifestMatches,type ManifestPosting} from '../src/domain/externalCostManifest.ts';

const scope={accountingKey:'org-a',serviceKey:'sms',currency:'RUB',day:'2026-11-01'};
const p:ManifestPosting={operationKey:'billing:p1',sourceRef:'invoice-1',state:'reconciled',category:'variable',kind:'charge',amountMinor:10000};
const credit:ManifestPosting={...p,operationKey:'billing:c1',kind:'credit',amountMinor:1000};

test('manifest is order independent, excludes estimates, binds scope and exact posting data',()=>{
  const a=buildExpenseManifest(scope,[p,credit]);
  assert.ok(a);
  assert.deepEqual(a,{count:2,chargesMinor:10000,creditsMinor:1000,digest:a.digest});
  assert.equal(expenseManifestMatches(a,buildExpenseManifest(scope,[credit,p,{...p,operationKey:'estimate',state:'estimate'}])),true);
  for(const changed of [{...p,sourceRef:'another'},{...p,category:'fixed' as const},{...p,operationKey:'another'}]){
    assert.equal(expenseManifestMatches(a,buildExpenseManifest(scope,[changed,credit])),false);
  }
  assert.equal(expenseManifestMatches(a,buildExpenseManifest({...scope,day:'2026-11-02'},[p,credit])),false);
});

test('zero manifest distinct from missing data; duplicates, pending and unsafe sums rejected',()=>{
  const zero=buildExpenseManifest(scope,[]);
  assert.ok(zero);
  assert.equal(zero.count,0);
  assert.equal(expenseManifestMatches(zero,null),false);
  assert.equal(expenseManifestMatches({...zero,chargesMinor:1},zero),false);
  assert.equal(buildExpenseManifest(scope,[p,p]),null);
  assert.equal(buildExpenseManifest(scope,[{...p,state:'pending'}]),null);
  assert.equal(buildExpenseManifest(scope,[p,{...p,operationKey:'huge',amountMinor:Number.MAX_SAFE_INTEGER}]),null);
  assert.equal(buildExpenseManifest({...scope,day:'2026-02-30'},[]),null);
});
