import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFleetPartsDemand,type PartDemandLine,type CatalogMatch,type InventorySnapshot} from '../src/domain/fleetPartsDemand.ts';
const lines:PartDemandLine[]=[
  {lineId:'a',defectId:'d1',assembly:'Узел',partNumber:'A1',quantity:4,compatibility:'verified'},
  {lineId:'b',defectId:'d2',assembly:'Узел',partNumber:'A1',quantity:3,compatibility:'verified'},
];
const matches:CatalogMatch[]=lines.map(l=>({lineId:l.lineId,skuId:'sku',unit:'piece',verified:true}));
const stock:InventorySnapshot={kind:'available',observedAtMs:10,balances:[{skuId:'sku',unit:'piece',onHand:8,reserved:3}]};
test('same verified SKU aggregates before deducting warehouse reservations',()=>{
  const plan=planFleetPartsDemand(lines,matches,stock,20);
  assert.equal(plan.items.length,1);assert.equal(plan.items[0].required,7);
  assert.equal(plan.items[0].available,5);assert.equal(plan.items[0].shortfall,2);
  assert.equal(plan.complete,true);assert.equal(plan.purchaseCreated,false);assert.equal(plan.reservationCreated,false);
});
test('missing stock is unknown; explicit zero stock is a real shortage',()=>{
  const unknown=planFleetPartsDemand(lines,matches,{kind:'available',observedAtMs:10,balances:[]},20);
  assert.equal(unknown.items[0].shortfall,null);assert.equal(unknown.complete,false);
  const zero=planFleetPartsDemand(lines,matches,{kind:'available',observedAtMs:10,balances:[{skuId:'sku',unit:'piece',onHand:0,reserved:0}]},20);
  assert.equal(zero.items[0].shortfall,7);
});
test('unverified or unmatched lines stay separate without guessing article identity',()=>{
  const plan=planFleetPartsDemand([lines[0],{...lines[1],compatibility:'unverified'}],[],{kind:'unavailable'},20);
  assert.deepEqual(plan.unmatched.map(x=>x.reason),['catalog_match_missing','compatibility_unverified']);
  assert.equal(plan.items.length,0);assert.equal(plan.complete,false);
});
test('duplicate mappings, foreign stock, invalid balance and future snapshot fail closed',()=>{
  const fail=(m:CatalogMatch[],i:InventorySnapshot)=>assert.throws(()=>planFleetPartsDemand(lines,m,i,20),/invalid_parts_demand_snapshot/);
  fail([...matches,matches[0]],stock);
  fail(matches,{kind:'available',observedAtMs:10,balances:[{skuId:'other',unit:'piece',onHand:1,reserved:0}]});
  fail(matches,{kind:'available',observedAtMs:10,balances:[{skuId:'sku',unit:'piece',onHand:1,reserved:2}]});
  fail(matches,{...stock,observedAtMs:21});
});
