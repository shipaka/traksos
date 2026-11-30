export const isHandoffId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function record(v:unknown,keys:string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||
    !keys.every(k=>Object.prototype.hasOwnProperty.call(v,k)))throw new Error('handoff_response');
  return v as Record<string,unknown>;
}
const stamp=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)&&Number.isFinite(Date.parse(v));
const rev=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=2147483647;
export type ConsentView={activeDecision:{id:string;matchesScope:boolean}|null;bookingId:string;towOrderId:string;centerId:string;recipientId:string;scopeHash:string};
export type EtaView={bookingId:string;towOrderId:string;revision:number;eta:{estimatedArrivalAt:string;observedAt:string;guaranteed:false;elapsed:boolean}|null;receipt:{receivedAt:string}|null};

export function decodeConsent(v:unknown,booking:string,tow:string,center:string):ConsentView{
  const x=record(v,['activeDecision','bookingId','towOrderId','centerId','recipientId','scopeHash']);
  if(x.bookingId!==booking||x.towOrderId!==tow||x.centerId!==center||!isHandoffId(x.recipientId)||
    typeof x.scopeHash!=='string'||!/^[a-f0-9]{64}$/.test(x.scopeHash))throw new Error('handoff_scope');
  if(x.activeDecision!==null){
    const a=record(x.activeDecision,['id','matchesScope']);
    if(!isHandoffId(a.id)||typeof a.matchesScope!=='boolean')throw new Error('handoff_response');
  }
  return x as ConsentView;
}

export function decodeEta(v:unknown,booking:string,tow:string):EtaView{
  const x=record(v,['bookingId','towOrderId','revision','eta','receipt']);
  if(x.bookingId!==booking||x.towOrderId!==tow||!rev(x.revision))throw new Error('handoff_scope');
  if(x.eta!==null){
    const e=record(x.eta,['estimatedArrivalAt','observedAt','guaranteed','elapsed']);
    if(x.revision===0||!stamp(e.estimatedArrivalAt)||!stamp(e.observedAt)||
      Date.parse(e.estimatedArrivalAt)<Date.parse(e.observedAt)||e.guaranteed!==false||typeof e.elapsed!=='boolean'||x.receipt!==null)
      throw new Error('handoff_response');
  }
  if(x.receipt!==null&&!stamp(record(x.receipt,['receivedAt']).receivedAt))throw new Error('handoff_response');
  return x as EtaView;
}

export type HandoffAction={path:string;body:Record<string,unknown>;kind:'grant'|'revoke'|'estimate';expected:string|number};
export function grantAction(path:string,v:ConsentView,requestId:string,checked:boolean):HandoffAction{
  if(!checked||v.activeDecision!==null||!isHandoffId(requestId))throw new Error('handoff_consent_required');
  return {path:path+'/consent',body:{decisionId:requestId,scopeHash:v.scopeHash,explicitConsent:true},kind:'grant',expected:requestId};
}
export function revokeAction(v:ConsentView):HandoffAction{
  if(!v.activeDecision)throw new Error('handoff_no_decision');
  const id=v.activeDecision.id;
  return {path:'/api/tow-handoff/consent/'+id+'/revoke',body:{},kind:'revoke',expected:id};
}
export function estimateAction(path:string,v:EtaView,requestId:string,value:string|null):HandoffAction{
  if(v.receipt||v.revision>=2147483647||!isHandoffId(requestId)||value!==null&&!stamp(value))throw new Error('handoff_eta_invalid');
  return {path:path+'/estimate',body:{requestId,expectedRevision:v.revision,estimatedArrivalAt:value},kind:'estimate',expected:v.revision+1};
}
export function confirmHandoffAction(action:HandoffAction,response:unknown){
  if(action.kind==='estimate'){
    const x=record(response,['revision','observedAt']);
    if(x.revision!==action.expected||!stamp(x.observedAt))throw new Error('handoff_unknown_result');
  }else{
    const flag=action.kind==='grant'?'granted':'revoked';
    const x=record(response,['id',flag]);
    if(x.id!==action.expected||x[flag]!==true)throw new Error('handoff_unknown_result');
  }
}
