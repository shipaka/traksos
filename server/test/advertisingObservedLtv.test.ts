import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateAdvertisingObservedLtv as calculate} from '../src/domain/advertisingObservedLtv.ts';

const id='3b241101-e2bb-4255-8caf-4136c566a962';
const other='8a241101-e2bb-4255-8caf-4136c566a962';
const scope={cohortFrom:'2026-09-01',cohortToExclusive:'2026-10-01',
  observedToExclusive:'2026-11-30',policyId:'approved_fixture',currency:'RUB'};
const row={bucket:id,acquiredCustomers:4,payingCustomers:2,
  netCommissionKopecks:'15000',variableCostKopecks:'3000',
  acquisitionCoverage:'complete',financeCoverage:'complete',costCoverage:'complete'};
const input={scope,campaignIds:[id],rows:[row]};
test('observed net commission and contribution per all acquired customers',()=>{
  const report=calculate(input);
  assert.deepEqual(report.scope,scope);
  assert.equal(report.kind,'observed_not_forecast');
  assert.equal(report.timezone,'UTC');
  assert.deepEqual(report.rows,[{...row,observedNetCommissionPerAcquiredCustomerKopecks:'3750.0000',
    observedContributionKopecks:'12000',observedContributionPerAcquiredCustomerKopecks:'3000.0000'}]);
});
test('unknown costs and partial finance cannot manufacture averages',()=>{
  const [a]=calculate({...input,rows:[{...row,costCoverage:'unavailable',variableCostKopecks:null}]}).rows;
  assert.equal(a.observedNetCommissionPerAcquiredCustomerKopecks,'3750.0000');
  assert.equal(a.observedContributionKopecks,null);
  const [b]=calculate({...input,rows:[{...row,financeCoverage:'partial',
    netCommissionKopecks:null,payingCustomers:null}]}).rows;
  assert.equal(b.observedNetCommissionPerAcquiredCustomerKopecks,null);
  assert.equal(b.observedContributionKopecks,null);
  const [c]=calculate({...input,rows:[{...row,acquisitionCoverage:'partial',
    acquiredCustomers:null,payingCustomers:null}]}).rows;
  assert.equal(c.observedNetCommissionPerAcquiredCustomerKopecks,null);
  assert.equal(c.observedContributionPerAcquiredCustomerKopecks,null);
});
test('signed refunds and precise rounding without floating point',()=>{
  const calc=(n:string,k:number)=>calculate({...input,rows:[{...row,
    acquiredCustomers:k,payingCustomers:1,netCommissionKopecks:n,variableCostKopecks:'0'}]}).rows[0];
  assert.equal(calc('-1',32).observedNetCommissionPerAcquiredCustomerKopecks,'-0.0313');
  assert.equal(calc('1',32).observedNetCommissionPerAcquiredCustomerKopecks,'0.0313');
  assert.equal(calc('-1',100000).observedNetCommissionPerAcquiredCustomerKopecks,'0.0000');
  assert.equal(calc('999999999999999999',1).observedNetCommissionPerAcquiredCustomerKopecks,'999999999999999999.0000');
  assert.equal(calc('-10',2).observedContributionKopecks,'-10');
});
test('empty cohort differs from measured zero revenue for acquired customers',()=>{
  const [a]=calculate({...input,rows:[{...row,acquiredCustomers:0,payingCustomers:0,
    netCommissionKopecks:'0',variableCostKopecks:'0'}]}).rows;
  assert.equal(a.observedNetCommissionPerAcquiredCustomerKopecks,null);
  assert.equal(a.observedContributionKopecks,'0');
  const [b]=calculate({...input,rows:[{...row,payingCustomers:0,netCommissionKopecks:'0'}]}).rows;
  assert.equal(b.observedNetCommissionPerAcquiredCustomerKopecks,'0.0000');
  assert.equal(b.observedContributionPerAcquiredCustomerKopecks,'-750.0000');
});
test('direct, unknown and registered campaigns remain distinct',()=>{
  assert.deepEqual(calculate({...input,rows:[{...row,bucket:'unknown'},row,{...row,bucket:'direct'}]})
    .rows.map(x=>x.bucket),[id,'direct','unknown']);
  assert.throws(()=>calculate({...input,rows:[row,row]}),/Duplicate/);
  assert.throws(()=>calculate({...input,campaignIds:[id,id]}),/Duplicate/);
  assert.throws(()=>calculate({...input,rows:[{...row,bucket:other}]}),/Unregistered/);
  assert.deepEqual(calculate({...input,rows:[]}).rows,[]);
});
test('reject invalid time scopes, coverage, amounts and extra identifiers',()=>{
  for(const s of [{...scope,cohortFrom:'2026-02-30'},
    {...scope,cohortToExclusive:'2026-09-01'},
    {...scope,observedToExclusive:'2026-09-30'},
    {...scope,currency:'USD'}])assert.throws(()=>calculate({...input,scope:s}),/Invalid/);
  for(const bad of [{...row,customerId:id},{...row,netCommissionKopecks:'01'},
    {...row,variableCostKopecks:'-1'},{...row,acquiredCustomers:1.5},
    {...row,acquiredCustomers:null},{...row,payingCustomers:5},
    {...row,acquiredCustomers:0,payingCustomers:0},{...row,financeCoverage:'partial'},
    {...row,costCoverage:'partial'},{...row,payingCustomers:null}])
    assert.throws(()=>calculate({...input,rows:[bad]}));
});
