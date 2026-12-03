import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseMechanicView,parseMechanicInbox,buildMechanicCommand,sameMechanicRetryScope,matchesMechanicReceipt,type MechanicView} from '../../web/src/screens/orderContactMechanicModel.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),first=id(2),second=id(3),order=id(4),assignment=id(5),request=id(6),epoch='mechanic-v1:'+'a'.repeat(64);
const empty:MechanicView={orderId:order,scopeEpoch:epoch,viewer:'owner',state:'empty',contactId:null,
  assignmentId:null,revision:0,expiresAt:null,candidates:[{contactId:first,name:'Механик 1'},{contactId:second,name:'Механик 2'}],
  canPropose:true,canAccept:false,canRevoke:false};
const pending:MechanicView={...empty,viewer:'mechanic',state:'pending',contactId:first,assignmentId:assignment,
  revision:1,expiresAt:10000,candidates:[],canPropose:false,canAccept:true,canRevoke:true};
const accepted:MechanicView={...pending,state:'accepted',revision:2,canAccept:false};
const newId=()=>{let n=4;return ()=>id(++n);};

test('owner only sees exact eligible candidate list; personal mechanic sees own invitation without colleagues',()=>{
  assert.deepEqual(parseMechanicView(empty,owner,order),empty);
  assert.deepEqual(parseMechanicView(pending,first,order),pending);
  assert.equal(parseMechanicView(pending,second,order),null);
  assert.equal(parseMechanicView({...pending,candidates:empty.candidates},first),null);
  assert.equal(parseMechanicView({...empty,phone:'private'},owner),null);
  assert.equal(parseMechanicView({...empty,candidates:[{contactId:first,name:'x'},{contactId:first,name:'y'}]},owner),null);
  assert.equal(parseMechanicView({...empty,candidates:[{contactId:owner,name:'self'}]},owner),null);
  assert.equal(parseMechanicView({...empty,scopeEpoch:'contact-v1:1.2.3.4'},owner),null);
  assert.equal(parseMechanicView({...pending,canAccept:false},first),null);
});
test('inbox rejects another employee, owner controls, duplicate order and unexpected private fields',()=>{
  const row={orderNumber:'42',view:pending};
  assert.deepEqual(parseMechanicInbox({items:[row]},first),[row]);
  assert.equal(parseMechanicInbox({items:[row]},second),null);
  assert.equal(parseMechanicInbox({items:[row,row]},first),null);
  assert.equal(parseMechanicInbox({items:[{...row,view:empty}]},owner),null);
  assert.equal(parseMechanicInbox({items:[{...row,phone:'private'}]},first),null);
});
test('select only server-authorized mechanic; independent mechanic role and exact request IDs',()=>{
  const c=buildMechanicCommand(empty,'propose',second,1000,24,newId());
  assert.deepEqual(c,{orderId:order,scopeEpoch:epoch,contactId:second,assignmentId:assignment,requestId:request,
    role:'mechanic',action:'propose',expectedRevision:0,expiresAt:86401000});
  assert.equal(buildMechanicCommand(empty,'propose',id(99),1000,24,newId()),null);
  assert.equal(buildMechanicCommand(empty,'accept',first,1000,24,newId()),null);
  assert.equal(buildMechanicCommand(pending,'propose',first,1000,24,newId()),null);
});
test('accept pending unexpired invitation and revoke exact revision; no automatic role transition',()=>{
  const c=buildMechanicCommand(pending,'accept',null,1000,24,()=>request);
  assert.equal(c?.expectedRevision,1);assert.equal(c?.role,'mechanic');
  assert.equal(buildMechanicCommand(pending,'accept',null,10000,24,()=>request),null);
  assert.equal(buildMechanicCommand(accepted,'accept',null,1000,24,()=>request),null);
  assert.equal(buildMechanicCommand(accepted,'revoke',null,20000,24,()=>request)?.expectedRevision,2);
});
test('exact retry retains selected mechanic, rejects new epoch and unrelated assignment',()=>{
  const c=buildMechanicCommand(pending,'accept',null,1000,24,()=>request)!;
  assert.equal(sameMechanicRetryScope(accepted,c),true);
  assert.equal(sameMechanicRetryScope({...accepted,scopeEpoch:'mechanic-v1:'+'b'.repeat(64)},c),false);
  assert.equal(sameMechanicRetryScope({...accepted,contactId:second},c),false);
  assert.equal(sameMechanicRetryScope({...accepted,assignmentId:id(99)},c),false);
  const p=buildMechanicCommand(empty,'propose',second,1000,24,newId())!;
  assert.equal(sameMechanicRetryScope(empty,p),true);
  assert.equal(sameMechanicRetryScope({...empty,candidates:[empty.candidates[0]]},p),false);
});
test('only exact receipt acknowledges recorded consent, never telephony or payment privilege',()=>{
  const c=buildMechanicCommand(pending,'accept',null,1000,24,()=>request)!;
  const ack={assignmentId:assignment,requestId:request,recordedAction:'accept',recordedRevision:2};
  assert.equal(matchesMechanicReceipt(ack,c),true);
  for(const a of [{...ack,delivery:true},{...ack,payment:true},{...ack,requestId:id(99)},{...ack,recordedRevision:1}])
    assert.equal(matchesMechanicReceipt(a,c),false);
});
