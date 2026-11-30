import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileFleetDemand,type DemandExecutionInput} from '../src/domain/fleetDemandExecution.ts';
import {projectFleetOwnStock,type StockEvent} from '../src/domain/fleetOwnStock.ts';
import {projectFleetProcurement,type ProcurementEvent} from '../src/domain/fleetProcurement.ts';
import {assertAdditionalPurchase} from '../src/services/fleetDemandExecutionReport.ts';
const scope={organizationId:'org',vehicleId:'truck',sheetId:'sheet',version:2,skuId:'sku',demandRef:'demand'};
const b=(id:string,atMs:number,quantity:number)=>({id,atMs,quantity,reason:'Основание',actorId:'staff'});
const events:StockEvent[]=[
  {...b('1',1,0),kind:'counted',countedOnHand:8,countedQuarantine:0,inventoryRef:'count'},
  {...b('2',2,5),kind:'reserved',reservationId:'r1',vehicleId:'truck',demandRef:'demand'},
  {...b('3',3,3),kind:'issued',reservationId:'r1',issueId:'issue'},
  {...b('4',4,1),kind:'returned',issueId:'issue',condition:'quarantine'},
  {...b('5',5,1),kind:'reserved',reservationId:'other',vehicleId:'other-truck',demandRef:'other-demand'},
];
const stock=projectFleetOwnStock({organizationId:'org',skuId:'sku'},events,100);
const draft:ProcurementEvent={id:'a',actorId:'mechanic',atMs:1,kind:'drafted',reason:'Ремонт',lines:[
  {lineId:'line',skuId:'sku',demandRef:'demand',quantity:3,unitPriceKopecks:100}]};
const submitted:ProcurementEvent={id:'b',actorId:'mechanic',atMs:2,kind:'submitted'};
const approved:ProcurementEvent={id:'c',actorId:'owner',atMs:3,kind:'approved',basis:'Проверено',limitKopecks:300,approvedTotalKopecks:300};
const purchase=(events:ProcurementEvent[],requestId='request')=>projectFleetProcurement({organizationId:'org',requestId},events,100);
const input:DemandExecutionInput={scope,required:10,current:true,stock,procurements:[],predecessorReconciled:true};
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
test('net issues and only own reservations cover demand; free stock excludes every reserve',()=>{
  const r=reconcileFleetDemand(input);
  assert.equal(r.netIssued,2);assert.equal(r.reservedForDemand,2);assert.equal(r.freeStock,2);
  assert.equal(r.remaining,6);assert.equal(r.uncoveredAfterStock,4);assert.equal(r.maxAdditionalPurchase,4);
  assert.doesNotThrow(()=>assertAdditionalPurchase(r,4));
  assert.throws(()=>assertAdditionalPurchase(r,5),code('demand_purchase_not_available'));
});
test('pending approvals and approved outstanding quantities reduce remaining purchase; linked receipt not counted twice',()=>{
  const pending=reconcileFleetDemand({...input,procurements:[purchase([draft,submitted])]});
  assert.equal(pending.pendingApproval,3);assert.equal(pending.maxAdditionalPurchase,1);
  const receipt:ProcurementEvent={id:'d',actorId:'warehouse',atMs:4,kind:'receipt_linked',lineId:'line',stockEventId:'receipt',quantity:1};
  const afterStock=projectFleetOwnStock({organizationId:'org',skuId:'sku'},[...events,{...b('6',6,1),kind:'received',receiptRef:'receipt-line'}],100);
  const partial=reconcileFleetDemand({...input,stock:afterStock,procurements:[purchase([draft,submitted,approved,receipt])]});
  assert.equal(partial.approvedIncoming,2);assert.equal(partial.maxAdditionalPurchase,1);
});
test('existing draft, unknown coverage and unreconciled predecessor block new draft',()=>{
  const r=reconcileFleetDemand({...input,procurements:[purchase([draft])]});
  assert.equal(r.draftQuantity,3);assert.equal(r.maxAdditionalPurchase,0);
  assert.equal(reconcileFleetDemand({...input,procurements:null}).status,'unknown');
  assert.equal(reconcileFleetDemand({...input,stock:null}).maxAdditionalPurchase,0);
  assert.equal(reconcileFleetDemand({...input,predecessorReconciled:false}).status,'predecessor_unreconciled');
  assert.equal(reconcileFleetDemand({...input,current:false}).status,'stale_revision');
});
test('foreign stock, duplicate purchases and wrong vehicle references fail closed',()=>{
  assert.throws(()=>reconcileFleetDemand({...input,stock:{...stock,organizationId:'foreign'}}),/invalid_demand_execution/);
  const p=purchase([draft,submitted]);
  assert.throws(()=>reconcileFleetDemand({...input,procurements:[p,p]}),/invalid_demand_execution/);
  assert.throws(()=>reconcileFleetDemand({...input,scope:{...scope,vehicleId:'foreign'}}),/invalid_demand_execution/);
});
test('overcommit is visible rather than silently trimmed; closed shortage does not remain incoming',()=>{
  const over=reconcileFleetDemand({...input,required:5,procurements:[purchase([draft,submitted,approved])]});
  assert.equal(over.status,'overcommitted');assert.equal(over.overcommitted,2);assert.equal(over.maxAdditionalPurchase,0);
  const closed:ProcurementEvent={id:'d',actorId:'owner',atMs:4,kind:'closed_short',reason:'Недопоставка'};
  assert.equal(reconcileFleetDemand({...input,procurements:[purchase([draft,submitted,approved,closed])]}).approvedIncoming,0);
});
