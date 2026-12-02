import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildContactCommand,parseContactView,parseContactInbox,sameRetryScope,matchesContactReceipt,
  type ContactView} from '../../web/src/screens/orderContactDriverModel.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),driver=id(2),order=id(3),assignment=id(4),request=id(5);
const empty:ContactView={orderId:order,contactId:driver,scopeEpoch:'g1',viewer:'owner',state:'empty',
  assignmentId:null,revision:0,expiresAt:null,canPropose:true,canAccept:false,canRevoke:false};
const pending:ContactView={...empty,viewer:'driver',state:'pending',assignmentId:assignment,revision:1,
  expiresAt:10000,canPropose:false,canAccept:true,canRevoke:true};
const accepted:ContactView={...pending,state:'accepted',revision:2,canAccept:false};
const generator=()=>{let n=3;return ()=>id(++n);};

test('contact UI validates exact narrow owner/driver DTO, rejects identity and privilege fields',()=>{
  assert.deepEqual(parseContactView(empty,owner,order),empty);
  assert.deepEqual(parseContactView(pending,driver,order),pending);
  assert.equal(parseContactView(pending,owner,order),null);
  assert.equal(parseContactView(empty,driver,order),null);
  assert.equal(parseContactView(empty,owner,id(99)),null);
  for(const v of [{...empty,phone:'private'},{...empty,canAccept:true},{...pending,revision:2},
    {...pending,expiresAt:null},{...accepted,canAccept:true},{...pending,scopeEpoch:'wrong space'}])
    assert.equal(parseContactView(v,v.viewer==='driver'?driver:owner),null);
});
test('driver inbox validates only own nonempty unique order invitations',()=>{
  const item={orderNumber:'24',view:pending};
  assert.deepEqual(parseContactInbox({items:[item]},driver),[item]);
  assert.deepEqual(parseContactInbox({items:[]},driver),[]);
  for(const body of [{items:[item,item]},{items:[{...item,address:'private'}]},
    {items:[{...item,orderNumber:'invalid'}]},{items:[{...item,view:empty}]},{items:[item],ownerId:owner}])
    assert.equal(parseContactInbox(body,driver),null);
  assert.equal(parseContactInbox({items:[item]},owner),null);
});
test('proposal uses one assignment and request ID and explicit selected duration',()=>{
  const c=buildContactCommand(empty,'propose',1000,24,generator());
  assert.deepEqual(c,{orderId:order,scopeEpoch:'g1',contactId:driver,assignmentId:assignment,requestId:request,
    role:'driver',action:'propose',expectedRevision:0,expiresAt:86401000});
  assert.equal(buildContactCommand(pending,'propose',1000,24,generator()),null);
  assert.equal(buildContactCommand(empty,'accept',1000,24,generator()),null);
});
test('accept only pending unexpired driver invitation; revoke uses exact revision',()=>{
  const accept=buildContactCommand(pending,'accept',1000,24,()=>request);
  assert.equal(accept?.expectedRevision,1);assert.equal(accept?.assignmentId,assignment);
  assert.equal(buildContactCommand(pending,'accept',10000,24,()=>request),null);
  assert.equal(buildContactCommand(accepted,'accept',1000,24,()=>request),null);
  assert.equal(buildContactCommand(accepted,'revoke',20000,24,()=>request)?.expectedRevision,2);
  assert.equal(buildContactCommand(pending,'revoke',20000,24,()=>request)?.expectedRevision,1);
});
test('uncertain retry retains exact command and rejects changed identity or epoch',()=>{
  const c=buildContactCommand(pending,'accept',1000,24,()=>request)!;
  assert.equal(sameRetryScope(accepted,c),true);
  assert.equal(sameRetryScope({...accepted,scopeEpoch:'g2'},c),false);
  assert.equal(sameRetryScope({...accepted,contactId:id(99)},c),false);
  assert.equal(sameRetryScope({...accepted,assignmentId:id(99)},c),false);
  assert.equal(sameRetryScope({...accepted,viewer:'owner'},c),false);
  const revoke=buildContactCommand({...accepted,viewer:'owner'},'revoke',1000,24,()=>request)!;
  assert.equal(sameRetryScope(empty,revoke),true);
});
test('only exact historical ACK marks recorded decision',()=>{
  const c=buildContactCommand(pending,'accept',1000,24,()=>request)!;
  const ack={assignmentId:assignment,requestId:request,recordedAction:'accept',recordedRevision:2};
  assert.equal(matchesContactReceipt(ack,c),true);
  for(const a of [{...ack,delivery:true},{...ack,requestId:id(99)},{...ack,recordedRevision:1},{...ack,recordedAction:'revoke'}])
    assert.equal(matchesContactReceipt(a,c),false);
});
