import test from 'node:test';
import assert from 'node:assert/strict';
import {requireFixtureRoute,disabledTechnicalCapability,type TechnicalFixtureCapability} from '../src/services/fleetTechnicalFixtureCapability.ts';
import {decodeCabinetCapability,technicalWorkspacePath} from '../../web/src/screens/fleetTechnicalCabinetView.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const cap:TechnicalFixtureCapability={enabled:true,actorId:id(1),organizationId:id(2),membershipId:id(3),audience:'owner',
  features:{workspace:true,tasks:true,history:true,replacements:false,plan:true,reminders:true,calendar:true}};
const prefix='/api/fleet/organizations/'+cap.organizationId;
test('exact selected organization and feature required',()=>{
  assert.equal(requireFixtureRoute(cap,cap.organizationId,prefix+'/technical-workspace','GET'),'workspace');
  assert.throws(()=>requireFixtureRoute(disabledTechnicalCapability,cap.organizationId,prefix+'/technical-workspace','GET'));
  assert.throws(()=>requireFixtureRoute(cap,id(9),prefix+'/technical-workspace','GET'));
  assert.throws(()=>requireFixtureRoute(cap,cap.organizationId,prefix+'/component-replacements','GET'));
});
test('mechanic cannot open task or owner history; only actual server capability decodes',()=>{
  const mechanic={...cap,audience:'mechanic' as const,features:{...cap.features,history:false,plan:false,calendar:false}};
  assert.ok(decodeCabinetCapability(mechanic,cap.actorId));
  assert.equal(decodeCabinetCapability({...mechanic,features:cap.features},cap.actorId),null);
  assert.throws(()=>requireFixtureRoute(mechanic,cap.organizationId,prefix+'/task/open','POST'));
  assert.throws(()=>requireFixtureRoute(mechanic,cap.organizationId,prefix+'/technical-history','GET'));
});
test('strict actor binding and mechanic no historical period',()=>{
  assert.equal(decodeCabinetCapability(cap,id(9)),null);
  assert.ok(technicalWorkspacePath({organizationId:cap.organizationId,audience:'owner',period:{fromMs:1,toMs:2}}).includes('fromMs=1'));
  assert.throws(()=>technicalWorkspacePath({organizationId:cap.organizationId,audience:'mechanic',period:{fromMs:1,toMs:2}}));
});
