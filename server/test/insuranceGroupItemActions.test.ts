import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prefillInsuranceVehicle} from '../../web/src/insuranceVehicleFields.ts';
import {prepareGroupItem,decodeGroupItemReply} from '../../web/src/screens/insuranceGroupItemActions.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const common={agentId:id(1),firstName:' Иван ',lastName:'Тестов',middleName:''};
const car={brand:'Scania',model:'R520',year:2019,plate:'А123АА178',vin:'YS2R4X20001234561'};
test('shared applicant and agent do not transfer another vehicle fields or consent',()=>{
  const a=prefillInsuranceVehicle(car),b=prefillInsuranceVehicle({...car,plate:'А124АА178',vin:'YS2R4X20001234562'});
  a.registrationCertificate='test';
  assert.equal(b.registrationCertificate,'');
  assert.equal(prepareGroupItem(common,b,'',false,[id(1)]),null);
  const payload=prepareGroupItem(common,a,'',true,[id(1)])!;
  assert.equal(payload.insurance.details.applicant.firstName,'Иван');
  assert.equal(payload.insurance.details.vehicle.plate,car.plate);
  a.plate='changed';common.firstName='changed';
  assert.equal(payload.insurance.details.vehicle.plate,car.plate);
  assert.equal(payload.insurance.details.applicant.firstName,'Иван');
  assert.ok(Object.isFrozen(payload.insurance.details.vehicle));
  common.firstName=' Иван ';
});
test('invalid required fields, stale agent and overlong optional fields fail closed',()=>{
  const truck=prefillInsuranceVehicle(car);
  assert.equal(prepareGroupItem(common,truck,'',true,[]),null);
  assert.equal(prepareGroupItem(common,{...truck,vin:'short'},'',true,[id(1)]),null);
  assert.equal(prepareGroupItem(common,{...truck,year:'20xx'},'',true,[id(1)]),null);
  assert.equal(prepareGroupItem(common,{...truck,registrationCertificate:'x'.repeat(81)},'',true,[id(1)]),null);
  assert.equal(prepareGroupItem({...common,lastName:' '},truck,'',true,[id(1)]),null);
});
test('item acknowledgement distinguishes committed request and unknown notification',()=>{
  assert.deepEqual(decodeGroupItemReply({requestId:id(2),replayed:false,notification:'unknown'}),
    {requestId:id(2),replayed:false,notification:'unknown'});
  assert.ok(decodeGroupItemReply({requestId:id(2),replayed:true,notification:'not_repeated'}));
  for(const v of [null,{requestId:'bad',replayed:false,notification:'dispatched'},
    {requestId:id(2),replayed:true,notification:'dispatched'},
    {requestId:id(2),replayed:false,notification:'not_repeated'}])assert.equal(decodeGroupItemReply(v),null);
});
