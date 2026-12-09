import {decodePartsView, isPartsViewId, type PartsView, type PartsViewDecision} from './orderPartsRecommendationView.ts';
export type DraftRow={id:string;name:string;article:string;quantity:string;purpose:string};
export type Proposal=PartsView['recommendation'];
export type Review={proposalId:string;revision:number;rows:PartsViewDecision[]};
export type Mutation={kind:'submit';body:Proposal}|{kind:'decide';body:Review};
export function proposalPayload(current:PartsView|null,orderId:string,vehicleId:string,proposalId:string,draft:DraftRow[]):Proposal{
  if(current&&current.recommendation.id!==proposalId)throw new Error('invalid_parts_view');
  const revision=current?current.recommendation.revision+1:1;
  const value={id:proposalId,orderId,revision,rows:draft.map(row=>{
    if(!/^[1-9][0-9]*$/.test(row.quantity))throw new Error('invalid_parts_view');
    return {id:row.id,vehicleId,name:row.name.trim(),quantity:Number(row.quantity),purpose:row.purpose.trim(),
      ...(row.article.trim()?{article:row.article.trim()}:{})};
  })};
  return decodePartsView({current:{recommendation:value,decisions:null}},orderId,vehicleId)!.recommendation;
}
export function reviewPayload(current:PartsView,choices:Record<string,string>,orderId:string,vehicleId:string):Review{
  if(current.decisions!==null)throw new Error('invalid_parts_view');
  const rows=Object.entries(choices).map(([id,decision])=>({id,decision}));
  const validated=decodePartsView({current:{recommendation:current.recommendation,decisions:rows}},orderId,vehicleId)!;
  return {proposalId:validated.recommendation.id,revision:validated.recommendation.revision,rows:validated.decisions!};
}
export function verifyMutationReply(value:unknown,mutation:Mutation,orderId:string,vehicleId:string):void{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('invalid_parts_reply');
  const obj=value as Record<string,unknown>;
  if(typeof obj.replayed!=='boolean'||Object.keys(obj).length!==2)throw new Error('invalid_parts_reply');
  if(mutation.kind==='submit'){
    const result=decodePartsView({current:{recommendation:obj.recommendation,decisions:null}},orderId,vehicleId);
    if(JSON.stringify(result?.recommendation)!==JSON.stringify(mutation.body))throw new Error('invalid_parts_reply');
    return;
  }
  const received=obj.review as Review|undefined;
  if(!received||typeof received!=='object'||Object.keys(received).length!==3||
    !isPartsViewId(received.proposalId)||received.proposalId!==mutation.body.proposalId||
    received.revision!==mutation.body.revision||!Array.isArray(received.rows))throw new Error('invalid_parts_reply');
  const normalize=(rows:PartsViewDecision[])=>rows.map(row=>{
    if(!row||Object.keys(row).length!==2||!isPartsViewId(row.id)||!['accept','reject'].includes(row.decision))throw new Error('invalid_parts_reply');
    return {id:row.id,decision:row.decision};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  if(JSON.stringify(normalize(received.rows))!==JSON.stringify(normalize(mutation.body.rows)))throw new Error('invalid_parts_reply');
}

/** A successful GET proves a mutation only by exact identity, revision and payload. */
export function matchesPartsMutation(current:PartsView|null,mutation:Mutation):boolean{
  if(!current)return false;
  if(mutation.kind==='submit')return JSON.stringify(current.recommendation)===JSON.stringify(mutation.body);
  if(current.recommendation.id!==mutation.body.proposalId||current.recommendation.revision!==mutation.body.revision||!current.decisions)return false;
  const normalized=(rows:PartsViewDecision[])=>JSON.stringify([...rows].sort((a,b)=>a.id.localeCompare(b.id)));
  return normalized(current.decisions)===normalized(mutation.body.rows);
}
export function samePartsRevision(a:PartsView|null,b:PartsView|null):boolean{
  return JSON.stringify(a)===JSON.stringify(b);
}
export function validPartsQuantity(value:string):boolean{
  return /^[1-9][0-9]*$/.test(value)&&Number(value)<=10000;
}
