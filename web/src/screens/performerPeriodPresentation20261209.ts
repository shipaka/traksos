export type Movements = {earnings:string;payouts:string;adjustments:string;refundCharges:string;points:string;legacyCashCommission:string;legacyCashCommissionPaid:string;other:string;net:string;entries:string;otherEntries:string};
export type Report={fromDate:string;untilDate:string;movements:Movements};
export type Comparison={current:Report;reference:Report;periodsOverlap:boolean};
type Group=Movements&{orderId:string|null};
export type OrderPage={totalOrderGroups:string;unallocated:Group|null;groups:Group[];nextAfterOrderId:string|null};
const moneyKeys=['earnings','payouts','adjustments','refundCharges','points','legacyCashCommission','legacyCashCommissionPaid','other','net'] as const;
const count=/^[0-9]+$/,amount=/^-?[0-9]+$/,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function object(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('invalid object');
 return value as Record<string,unknown>;
}
function text(value:unknown,pattern:RegExp):string{
 if(typeof value!=='string'||!pattern.test(value))throw Error('invalid field');return value;
}
function movements(raw:unknown):Movements{
 const x=object(raw),m={} as Movements;
 for(const key of moneyKeys)m[key]=text(x[key],amount);
 m.entries=text(x.entries,count);m.otherEntries=text(x.otherEntries,count);
 const entries=BigInt(m.entries),otherEntries=BigInt(m.otherEntries),zero=BigInt(0);
 const sum=moneyKeys.filter(key=>key!=='net').reduce((total,key)=>total+BigInt(m[key]),zero);
 if(sum!==BigInt(m.net)||otherEntries>entries||(otherEntries===zero&&BigInt(m.other)!==zero)
    ||(entries===zero&&moneyKeys.some(key=>BigInt(m[key])!==zero)))throw Error('inconsistent movements');
 return m;
}
function scope(x:Record<string,unknown>,from:string|null,until:string|null){
 if(!from||!until||x.fromDate!==from||x.untilDate!==until||x.currency!=='RUB'||x.timeZone!=='Europe/Moscow'||x.bankReceiptConfirmed!==false||x.expenseCoverage!=='unknown')throw Error('invalid scope');
}
function report(raw:unknown,from:string|null,until:string|null):Report{
 const x=object(raw);scope(x,from,until);
 return {fromDate:from!,untilDate:until!,movements:movements(x.movements)};
}
export function decodePeriodResult(raw:unknown,query:string):Report|Comparison{
 const p=new URLSearchParams(query),from=p.get('fromDate'),until=p.get('untilDate'),rf=p.get('referenceFromDate'),ru=p.get('referenceUntilDate');
 if(!rf&&!ru)return report(raw,from,until);
 const x=object(raw),current=report(x.current,from,until),reference=report(x.reference,rf,ru);
 const overlap=current.fromDate<reference.untilDate&&reference.fromDate<current.untilDate;
 if(x.periodsOverlap!==overlap)throw Error('invalid overlap');
 return {current,reference,periodsOverlap:overlap};
}
export function decodeOrderPage(raw:unknown,query:string):OrderPage{
 const x=object(raw),p=new URLSearchParams(query);scope(x,p.get('fromDate'),p.get('untilDate'));
 const totalOrderGroups=text(x.totalOrderGroups,count);
 if(!Array.isArray(x.groups)||x.groups.length>20)throw Error('invalid groups');
 const group=(raw:unknown,unallocated:boolean):Group=>{const g=object(raw);if(unallocated&&g.orderId!==null)throw Error('invalid unallocated');return {...movements(g),orderId:unallocated?null:text(g.orderId,uuid)};};
 const groups=x.groups.map(g=>group(g,false)),ids=groups.map(g=>g.orderId!.toLowerCase());
 if(BigInt(totalOrderGroups)<BigInt(groups.length)||groups.some(g=>BigInt(g.entries)===BigInt(0)))throw Error('inconsistent groups');
 const after=p.get('afterOrderId')?.toLowerCase()??'';
 if(ids.some((id,i)=>id<=(i?ids[i-1]:after)))throw Error('invalid cursor order');
 const nextAfterOrderId=x.nextAfterOrderId===null?null:text(x.nextAfterOrderId,uuid);
 if(nextAfterOrderId!==null&&(groups.length!==20||nextAfterOrderId.toLowerCase()!==ids[ids.length-1]))throw Error('invalid next cursor');
 if(nextAfterOrderId!==null&&BigInt(totalOrderGroups)<=BigInt(groups.length))throw Error('inconsistent next cursor');
 const unallocated=x.unallocated===null?null:group(x.unallocated,true);
 if(unallocated&&BigInt(unallocated.entries)===BigInt(0))throw Error('empty unallocated group');
 return {totalOrderGroups,unallocated,groups,nextAfterOrderId};
}
export function periodLabel(p:Pick<Report,'fromDate'|'untilDate'>){
 const start=Date.parse(p.fromDate+'T00:00:00Z'),end=Date.parse(p.untilDate+'T00:00:00Z');
 const show=(s:string)=>s.split('-').reverse().join('.');
 return show(p.fromDate)+' — '+show(new Date(end-86400000).toISOString().slice(0,10))+' МСК, включительно · дней: '+((end-start)/86400000);
}
export function referenceQuery(query:string){
 const p=new URLSearchParams(query);return new URLSearchParams({fromDate:p.get('referenceFromDate')??'',untilDate:p.get('referenceUntilDate')??''}).toString();
}
