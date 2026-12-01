import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileShopReceiving} from '../src/domain/shopReceivingReconciliation.ts';
import {receivingOrderLines,readReceivingView} from '../../web/src/screens/shopReceivingView.ts';
import {editorScope,readEditorOptions,buildReceivingCommand,readReceivingAppend,type EditorDraft} from '../../web/src/screens/shopReceivingEditorView.ts';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),actorId=id(2),productId=id(3),ref=id(4),request=id(5),lineId=id(6);
const order={orderId,items:[{productId,name:'Filter',brand:'A',article:'123',qty:5,price:100,inStock:false}]};
const expected=receivingOrderLines(order.items)!;
const base={orderId,legalScope:'legal-1',authorityRevision:'acl-1',version:0};
const view=readReceivingView({...base,report:reconcileShopReceiving(order,[]),events:[]},orderId,expected)!;
const choices=[{referenceId:ref,kind:'photo' as const,label:'Fixture photo'}];
const draft:EditorDraft={kind:'batch',observedAt:'2026-01-01T10:00:00Z',references:[ref],confirmed:true,receiptLineId:'',quantity:'1',
  lines:[{lineId,orderProductId:productId,brand:'A',article:'123',quantity:'2',condition:'intact',decision:'accepted'}]};
test('editor options require exact version/scope and approved unique metadata',()=>{
  const result={...editorScope(view),choices};
  assert.deepEqual(readEditorOptions(result,editorScope(view)),choices);
  assert.equal(readEditorOptions({...result,authorityRevision:'other'},editorScope(view)),null);
  assert.equal(readEditorOptions({...result,choices:[...choices,...choices]},editorScope(view)),null);
  assert.equal(readEditorOptions({...result,choices:[{...choices[0],url:'https://example.test'}]},editorScope(view)),null);
});
test('batch cannot claim an alternative, unknown condition or unapproved reference',()=>{
  assert.ok(buildReceivingCommand(view,draft,choices,request));
  for(const patch of [{brand:'B'},{condition:'unknown' as const},{orderProductId:''},{quantity:'0'}])
    assert.equal(buildReceivingCommand(view,{...draft,lines:[{...draft.lines[0],...patch}]},choices,request),null);
  assert.equal(buildReceivingCommand(view,{...draft,references:[id(9)]},choices,request),null);
  assert.equal(buildReceivingCommand(view,{...draft,confirmed:false},choices,request),null);
});
function response(){
  const command=buildReceivingCommand(view,draft,choices,request)!;
  const e={...command.observation,eventId:request,orderId,actorId,sequence:1};
  const {evidenceRefs,...publicEvent}=e;
  if(e.kind!=='batch')throw Error('fixture');
  const publicLines=e.lines.map(({evidenceRefs,...l})=>({...l,evidenceCount:evidenceRefs.length}));
  return {command,response:{...base,version:1,appliedVersion:1,report:reconcileShopReceiving(order,[e]),events:[{...publicEvent,lines:publicLines,evidenceCount:evidenceRefs.length}]}};
}
test('exact append acknowledgement and independent return bounds',()=>{
  const x=response(),next=readReceivingAppend(x.response,x.command,actorId,expected)!;
  assert.ok(next);
  assert.equal(next.returnChoices[0].remaining,2);
  assert.equal(readReceivingAppend(x.response,x.command,id(99),expected),null);
  assert.equal(readReceivingAppend({...x.response,appliedVersion:2},x.command,actorId,expected),null);
  const ret={...draft,kind:'return' as const,receiptLineId:lineId,quantity:'2'};
  assert.ok(buildReceivingCommand(next,ret,choices,id(7)));
  assert.equal(buildReceivingCommand(next,{...ret,quantity:'3'},choices,id(7)),null);
  assert.equal(buildReceivingCommand(next,{...ret,references:[]},choices,id(7)),null);
});
