import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validOrganizationContext,readOrganizationCapability,readOrganizationSave,readOrganizationChoices,readOrganizationBrowse} from '../../web/src/screens/shopOrganizationBrandView.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const host={organizationId:id(1),membershipId:id(2),legalEpoch:'epoch-1',displayName:'Fixture fleet'};
const scope={organizationId:host.organizationId,membershipId:host.membershipId,legalEpoch:host.legalEpoch,authorityRevision:'acl-1'};
const preference={category:'brakes',version:1,brands:['A']};
test('corporate capability requires host legal epoch and membership, explicit operation flags',()=>{
  assert.equal(validOrganizationContext(host),true);
  assert.equal(validOrganizationContext({...host,ownerId:id(3)}),false);
  const v={scope,preference,canEdit:false,canBrowse:true};
  assert.deepEqual(readOrganizationCapability(v,host,'brakes'),v);
  assert.equal(readOrganizationCapability({...v,canEdit:'true'},host,'brakes'),null);
  assert.equal(readOrganizationCapability({...v,scope:{...scope,legalEpoch:'epoch-2'}},host,'brakes'),null);
  assert.equal(readOrganizationCapability(v,{...host,membershipId:id(3)},'brakes'),null);
});
test('corporate write acknowledgement never accepts another authority, member or company',()=>{
  const cmd={scope,category:'brakes',expectedVersion:0,requestId:id(4),brands:['A']};
  const v={scope,applied:preference,current:preference};
  assert.deepEqual(readOrganizationSave(v,cmd),preference);
  for(const delta of [{organizationId:id(5)},{membershipId:id(5)},{legalEpoch:'other'},{authorityRevision:'acl-2'}])
    assert.equal(readOrganizationSave({...v,scope:{...scope,...delta}},cmd),null);
  assert.equal(readOrganizationSave({applied:preference,current:preference},cmd),null);
});
test('corporate choices and browse cannot fall back to personal or stale scope',()=>{
  const choices={scope,category:'brakes',page:0,labels:['A'],nextPage:null,capped:false};
  assert.ok(readOrganizationChoices(choices,scope,'brakes',0));
  assert.equal(readOrganizationChoices({...choices,scope:{...scope,authorityRevision:'acl-2'}},scope,'brakes',0),null);
  const cmd={scope,category:'brakes',preferenceVersion:1,productPage:0,referencePage:0};
  const v={scope,category:'brakes',preferenceVersion:1,products:{items:[],total:0,page:0,limit:24},
    references:{enabled:true,items:[],total:0,page:0,limit:24}};
  assert.ok(readOrganizationBrowse(v,cmd));
  assert.equal(readOrganizationBrowse({...v,scope:{...scope,membershipId:id(6)}},cmd),null);
  assert.equal(readOrganizationBrowse({...v,preferenceVersion:2},cmd),null);
});
