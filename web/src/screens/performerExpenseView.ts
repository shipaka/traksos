export const expenseCategories = {
  fuel:'Топливо',materials:'Материалы',tolls:'Платные дороги',parking:'Парковка',other:'Прочее',
} as const;
export type ExpenseCategory=keyof typeof expenseCategories;
export type ExpensePeriod={fromDate:string;untilDate:string};
export type ExpenseCursor={spentOn:string;id:string};
export type ExpenseEntry={id:string;spentOn:string;category:ExpenseCategory;amountMinor:number;
  orderId:string|null;voided:boolean;replacesExpenseId:string|null};
export type ExpenseItem=ExpenseEntry&{replaced:boolean;linkedToOrder?:boolean};
export type ExpensePage={items:ExpenseItem[];next:ExpenseCursor|null};
export type ExpenseSummary={totalMinor:string|null;entries:string;categories:{category:ExpenseCategory;amountMinor:string;entries:string}[]};
export type ExpenseDraft={spentOn:string;category:ExpenseCategory;amount:string;orderId:string|null};
export type ExpensePayload={requestId:string;spentOn:string;category:ExpenseCategory;amountMinor:number;orderId:string|null};
export type ExpenseAction={kind:'create'|'correct';id:string|null;body:ExpensePayload}|{kind:'void';id:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const category=(v:unknown):v is ExpenseCategory=>typeof v==='string'&&Object.hasOwn(expenseCategories,v);
const integer=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(v);
function date(v:unknown):v is string {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000-'))return false;
  const n=Date.parse(v+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===v;
}
export function validExpensePeriod(p:ExpensePeriod) {
  return date(p.fromDate)&&date(p.untilDate)&&p.fromDate<p.untilDate&&
    Date.parse(p.untilDate+'T00:00:00Z')-Date.parse(p.fromDate+'T00:00:00Z')<=366*86400000;
}
export function expenseMinor(raw:string):number|null {
  if(!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(raw.trim()))return null;
  const [whole,fraction='']=raw.trim().replace(',','.').split('.');
  const n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return n>0n&&n<=2147483647n?Number(n):null;
}
export function expenseAmount(v:string|number) {
  const s=String(v);
  if(!integer(s))return 'Неизвестно';
  const d=s.padStart(3,'0');
  return d.slice(0,-2)+','+d.slice(-2)+' ₽';
}
export function expenseDraftPayload(d:ExpenseDraft,today:string,requestId:string):ExpensePayload|null {
  const amountMinor=expenseMinor(d.amount);
  if(!date(today)||!date(d.spentOn)||d.spentOn>today||!category(d.category)||amountMinor===null||
    !isId(requestId)||(d.orderId!==null&&!isId(d.orderId)))return null;
  return {requestId,spentOn:d.spentOn,category:d.category,amountMinor,orderId:d.orderId};
}
function entry(v:unknown):v is ExpenseEntry {
  return object(v)&&isId(v.id)&&date(v.spentOn)&&category(v.category)&&typeof v.amountMinor==='number'&&
    Number.isInteger(v.amountMinor)&&v.amountMinor>0&&v.amountMinor<=2147483647&&
    (v.orderId===null||isId(v.orderId))&&typeof v.voided==='boolean'&&
    (v.replacesExpenseId===null||isId(v.replacesExpenseId));
}
function scope(v:Record<string,unknown>,p:ExpensePeriod) {
  return v.fromDate===p.fromDate&&v.untilDate===p.untilDate&&v.timeZone==='Europe/Moscow'&&v.currency==='RUB'&&v.complete===false;
}
export function decodeExpensePage(raw:unknown,p:ExpensePeriod,after:ExpenseCursor|null,limit=30):ExpensePage|null {
  if(!object(raw)||!scope(raw,p)||raw.coverage!=='self_reported_partial'||!Array.isArray(raw.items)||raw.items.length>limit)return null;
  const items:ExpenseItem[]=[];
  let previous=after;
  for(const item of raw.items){
    if(!entry(item)||typeof (item as ExpenseItem).replaced!=='boolean'||((item as ExpenseItem).replaced&&!item.voided)||
      ((item as ExpenseItem).linkedToOrder!==undefined&&(typeof (item as ExpenseItem).linkedToOrder!=='boolean'||(item.orderId!==null&&!(item as ExpenseItem).linkedToOrder)))||
      item.spentOn<p.fromDate||item.spentOn>=p.untilDate||
      (previous&&(item.spentOn>previous.spentOn||(item.spentOn===previous.spentOn&&item.id.toLowerCase()>=previous.id.toLowerCase())))||
      items.some(x=>x.id===item.id))return null;
    items.push({id:item.id,spentOn:item.spentOn,category:item.category,amountMinor:item.amountMinor,orderId:item.orderId,
      voided:item.voided,replacesExpenseId:item.replacesExpenseId,replaced:(item as ExpenseItem).replaced,
      ...((item as ExpenseItem).linkedToOrder===undefined?{}:{linkedToOrder:(item as ExpenseItem).linkedToOrder})});
    previous={spentOn:item.spentOn,id:item.id};
  }
  if(raw.next!==null&&(!object(raw.next)||!previous||items.length!==limit||
      raw.next.spentOn!==previous.spentOn||raw.next.id!==previous.id))return null;
  return {items,next:raw.next===null?null:previous};
}
export function decodeExpenseSummary(raw:unknown,p:ExpensePeriod):ExpenseSummary|null {
  if(!object(raw)||!scope(raw,p)||raw.bankReceiptConfirmed!==false||!integer(raw.entries)||!Array.isArray(raw.categories))return null;
  if(raw.entries==='0')return raw.totalMinor===null&&raw.coverage==='unknown'&&raw.categories.length===0?
    {totalMinor:null,entries:'0',categories:[]}:null;
  if(!integer(raw.totalMinor)||raw.coverage!=='self_reported_partial')return null;
  const categories:ExpenseSummary['categories']=[];
  for(const c of raw.categories){
    if(!object(c)||!category(c.category)||!integer(c.amountMinor)||c.amountMinor==='0'||!integer(c.entries)||c.entries==='0'||
      categories.some(x=>x.category===c.category))return null;
    categories.push({category:c.category,amountMinor:c.amountMinor,entries:c.entries});
  }
  if(categories.reduce((s,c)=>s+BigInt(c.amountMinor),0n)!==BigInt(raw.totalMinor)||
    categories.reduce((s,c)=>s+BigInt(c.entries),0n)!==BigInt(raw.entries))return null;
  return {totalMinor:raw.totalMinor,entries:raw.entries,categories};
}
export function confirmsExpenseAction(raw:unknown,a:ExpenseAction):boolean {
  if(!entry(raw))return false;
  if(a.kind==='void')return raw.id===a.id&&raw.voided;
  return raw.spentOn===a.body.spentOn&&raw.category===a.body.category&&raw.amountMinor===a.body.amountMinor&&
    raw.orderId===a.body.orderId&&raw.replacesExpenseId===(a.kind==='correct'?a.id:null);
}

export type ExpenseExportItem={spentOn:string;category:ExpenseCategory;amountMinor:number;
  status:'active'|'voided'|'replaced';linkedToOrder:boolean};
export function decodeExpenseExport(raw:unknown,p:ExpensePeriod) {
  if(!validExpensePeriod(p)||!object(raw)||!scope(raw,p)||raw.version!==1||raw.historyTruncated!==false||
    !Array.isArray(raw.items)||raw.items.length>1000)return null;
  const items:ExpenseExportItem[]=[];
  for(const row of raw.items){
    if(!object(row)||!date(row.spentOn)||row.spentOn<p.fromDate||row.spentOn>=p.untilDate||
      !category(row.category)||typeof row.amountMinor!=='number'||!Number.isInteger(row.amountMinor)||
      row.amountMinor<1||row.amountMinor>2147483647||
      (row.status!=='active'&&row.status!=='voided'&&row.status!=='replaced')||
      typeof row.linkedToOrder!=='boolean'||(items.length>0&&row.spentOn>items[items.length-1]!.spentOn))return null;
    items.push({spentOn:row.spentOn,category:row.category,amountMinor:row.amountMinor,status:row.status,linkedToOrder:row.linkedToOrder});
  }
  const active=items.filter(row=>row.status==='active');
  const totalMinor=active.length?active.reduce((sum,row)=>sum+BigInt(row.amountMinor),0n).toString():null;
  const coverage=active.length?'self_reported_partial':'unknown';
  if(raw.totalMinor!==totalMinor||raw.coverage!==coverage)return null;
  return {version:1,...p,timeZone:'Europe/Moscow',currency:'RUB',complete:false,historyTruncated:false,
    coverage,totalMinor,items};
}

export type ExpenseOrderOption={id:string;createdOn:string};
export type ExpenseOrderCursor=ExpenseOrderOption;
export type ExpenseOrderPage={items:ExpenseOrderOption[];next:ExpenseOrderCursor|null};
export function decodeExpenseOrders(raw:unknown,p:ExpensePeriod,after:ExpenseOrderCursor|null,limit=30):ExpenseOrderPage|null {
  if(!validExpensePeriod(p)||!object(raw)||raw.version!==1||raw.fromDate!==p.fromDate||
    raw.untilDate!==p.untilDate||raw.timeZone!=='Europe/Moscow'||!Array.isArray(raw.items)||
    !Number.isInteger(limit)||limit<1||limit>50||raw.items.length>limit)return null;
  let previous=after;
  const items:ExpenseOrderOption[]=[];
  for(const item of raw.items){
    if(!object(item)||!isId(item.id)||!date(item.createdOn)||item.createdOn<p.fromDate||item.createdOn>=p.untilDate||
      (previous&&(item.createdOn>previous.createdOn||(item.createdOn===previous.createdOn&&item.id.toLowerCase()>=previous.id.toLowerCase())))||
      items.some(x=>x.id.toLowerCase()===item.id.toLowerCase()))return null;
    items.push({id:item.id,createdOn:item.createdOn});
    previous=items[items.length-1]!;
  }
  if(raw.next!==null&&(!object(raw.next)||!previous||items.length!==limit||
    raw.next.createdOn!==previous.createdOn||raw.next.id!==previous.id))return null;
  return {items,next:raw.next===null?null:previous};
}
export function expenseOrderLabel(item:ExpenseOrderOption){
  return item.createdOn+' · '+item.id;
}
