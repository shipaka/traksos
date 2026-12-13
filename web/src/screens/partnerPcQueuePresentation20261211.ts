// Keep explicit selection identity; never silently replace it after revalidation.
export function partnerPcSelected<T extends {id:unknown}>(items:readonly T[],chosen:string):T|undefined {
  return chosen?items.find(row=>String(row.id)===chosen):items[0];
}
export function partnerPcPolicyExpiry(value:unknown):string|null {
  if(typeof value!=='string')return null;
  const match=/^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(value);
  if(!match)return null;
  const [,y,m,d]=match;
  const date=new Date(y+'-'+m+'-'+d+'T00:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==y+'-'+m+'-'+d)return null;
  return d+'.'+m+'.'+y;
}
