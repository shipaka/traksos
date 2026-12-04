// Strict read projection for the optional parts recommendation card.
export type PartsViewRow={id:string;vehicleId:string;name:string;article?:string;quantity:number;purpose:string};
export type PartsViewDecision={id:string;decision:'accept'|'reject'};
export type PartsView={recommendation:{id:string;orderId:string;revision:number;rows:PartsViewRow[]};decisions:PartsViewDecision[]|null};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function isPartsViewId(value:unknown):value is string {return typeof value==='string'&&uuid.test(value);}
function object(value:unknown, required:string[], optional:string[]=[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('invalid_parts_view');
  const item=value as Record<string,unknown>;
  if(required.some(key=>!Object.prototype.hasOwnProperty.call(item,key))||
     Object.keys(item).some(key=>!required.includes(key)&&!optional.includes(key))) throw new Error('invalid_parts_view');
  return item;
}
function id(value:unknown):string {
  if(!isPartsViewId(value)) throw new Error('invalid_parts_view');
  return value;
}
function text(value:unknown,max:number):string{
  if(typeof value!=='string'||!value.length||value!==value.trim()||value.length>max) throw new Error('invalid_parts_view');
  return value;
}
function integer(value:unknown,max:number):number{
  if(typeof value!=='number'||!Number.isInteger(value)||value<1||value>max) throw new Error('invalid_parts_view');
  return value;
}
function rows(value:unknown):unknown[]{
  if(!Array.isArray(value)||value.length<1||value.length>100) throw new Error('invalid_parts_view');
  return value;
}
export function decodePartsView(value:unknown,orderId:string,vehicleId:string):PartsView|null{
  id(orderId);id(vehicleId);
  const envelope=object(value,['current']);
  if(envelope.current===null)return null;
  const current=object(envelope.current,['recommendation','decisions']);
  const proposal=object(current.recommendation,['id','orderId','revision','rows']);
  if(proposal.orderId!==orderId)throw new Error('invalid_parts_view');
  const seen=new Set<string>();
  const parsedRows=rows(proposal.rows).map((value):PartsViewRow=>{
    const row=object(value,['id','vehicleId','name','quantity','purpose'],['article']);
    const rowId=id(row.id);
    if(row.vehicleId!==vehicleId||seen.has(rowId))throw new Error('invalid_parts_view');
    seen.add(rowId);
    return {id:rowId,vehicleId,name:text(row.name,160),quantity:integer(row.quantity,10000),
      purpose:text(row.purpose,500),...(Object.prototype.hasOwnProperty.call(row,'article')?{article:text(row.article,80)}:{})};
  });
  let decisions:PartsViewDecision[]|null=null;
  if(current.decisions!==null){
    decisions=rows(current.decisions).map((value):PartsViewDecision=>{
      const row=object(value,['id','decision']);
      const rowId=id(row.id);
      if(!seen.delete(rowId)||(row.decision!=='accept'&&row.decision!=='reject'))throw new Error('invalid_parts_view');
      return {id:rowId,decision:row.decision};
    });
    if(seen.size!==0)throw new Error('invalid_parts_view');
  }
  return {recommendation:{id:id(proposal.id),orderId,revision:integer(proposal.revision,2147483647),rows:parsedRows},decisions};
}
