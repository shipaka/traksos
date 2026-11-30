import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insuranceGroupClientOwner,insuranceGroupClientData} from '../../web/src/screens/insuranceGroupClientScope.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner={id:id(1),owner_id:null,roles:['client'],status:'active'};
const car={id:id(2),owner_id:id(1),brand:'DAF',model:'XF',year:2020,vin:'fixture',driver_id:id(8)};
const agent={id:id(3),name:'Агент',phone:'private'};
test('client entry accepts active owner data and projects only needed vehicle and agent fields',()=>{
  assert.equal(insuranceGroupClientOwner(owner,'client'),owner.id);
  const data=insuranceGroupClientData(owner.id,owner,[car],[agent]);
  assert.ok(data);
  assert.deepEqual(data.garage,[{id:car.id,label:'DAF · XF · 2020',fields:{brand:'DAF',model:'XF',year:2020,vin:'fixture'}}]);
  assert.deepEqual(data.agents,[{id:agent.id,name:'Агент'}]);
  assert.deepEqual(insuranceGroupClientData(owner.id,owner,[],[]),{garage:[],agents:[]});
});
test('client entry rejects wrong mode, stale owner, foreign/duplicate vehicles and malformed agents',()=>{
  assert.equal(insuranceGroupClientOwner(owner,'performer'),null);
  assert.equal(insuranceGroupClientOwner({...owner,roles:['client','driver']},'client'),null);
  assert.equal(insuranceGroupClientOwner({...owner,owner_id:id(9)},'client'),null);
  assert.equal(insuranceGroupClientData(owner.id,{...owner,status:'blocked'},[car],[agent]),null);
  assert.equal(insuranceGroupClientData(id(9),owner,[car],[agent]),null);
  assert.equal(insuranceGroupClientData(owner.id,owner,[{...car,owner_id:id(9)}],[agent]),null);
  assert.equal(insuranceGroupClientData(owner.id,owner,[car,car],[agent]),null);
  assert.equal(insuranceGroupClientData(owner.id,owner,[car],[agent,agent]),null);
  assert.equal(insuranceGroupClientData(owner.id,owner,[car],[{...agent,name:''}]),null);
});
