// Root-owned controller: no automatic mutation/replay or unprotected storage.
import type {AppendCommand} from './shopReceivingEditorView.ts';
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Obj,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const key=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const int=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const time=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
const stable=(x:unknown):string=>Array.isArray(x)?'['+x.map(stable).join(',')+']':obj(x)?
  '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}':JSON.stringify(x);
export type StockReturnPair={
  scope:{organizationId:string;skuId:string};
  stock:{eventId:string;expectedVersion:number;action:{kind:'supplier_returned';stockReceiptEventId:string;returnRef:string;quantity:number;reason:string}};
  receiving:Omit<AppendCommand,'observation'>&{observation:Extract<AppendCommand['observation'],{kind:'return'}>};
};
export type ReturnReceipt={status:'confirmed';orderId:string;receivingEventId:string;receivingVersion:number;stockEventId:string;stockVersion:number};
export function readStockReturnPair(x:unknown):StockReturnPair|null{
  if(!obj(x)||!exact(x,['scope','stock','receiving']))return null;
  const {scope:s,stock:t,receiving:r}=x;
  if(!obj(s)||!exact(s,['organizationId','skuId'])||!uuid(s.organizationId)||!uuid(s.skuId)||
    !obj(t)||!exact(t,['eventId','expectedVersion','action'])||!uuid(t.eventId)||!int(t.expectedVersion,1,9999)||
    !obj(t.action)||!obj(r)||!exact(r,['orderId','requestId','expectedVersion','legalScope','authorityRevision','observation'])||
    !uuid(r.orderId)||!uuid(r.requestId)||!int(r.expectedVersion,1,199)||!key(r.legalScope)||!key(r.authorityRevision)||!obj(r.observation))return null;
  const a=t.action,o=r.observation;
  if(!exact(a,['kind','stockReceiptEventId','returnRef','quantity','reason'])||a.kind!=='supplier_returned'||
    !uuid(a.stockReceiptEventId)||a.stockReceiptEventId===t.eventId||!uuid(a.returnRef)||!int(a.quantity,1,9999)||
    typeof a.reason!=='string'||a.reason.length<1||a.reason.length>2000||a.reason!==a.reason.trim()||
    !exact(o,['kind','receiptLineId','quantity','observedAt','evidenceRefs'])||o.kind!=='return'||!uuid(o.receiptLineId)||
    o.quantity!==a.quantity||!time(o.observedAt)||!Array.isArray(o.evidenceRefs)||o.evidenceRefs.length<1||
    o.evidenceRefs.length>20||!o.evidenceRefs.every(uuid)||new Set(o.evidenceRefs).size!==o.evidenceRefs.length)return null;
  return {scope:{organizationId:s.organizationId,skuId:s.skuId},
    stock:{eventId:t.eventId,expectedVersion:t.expectedVersion,action:{kind:'supplier_returned',stockReceiptEventId:a.stockReceiptEventId,
      returnRef:a.returnRef,quantity:a.quantity,reason:a.reason}},
    receiving:{orderId:r.orderId,requestId:r.requestId,expectedVersion:r.expectedVersion,legalScope:r.legalScope,
      authorityRevision:r.authorityRevision,observation:{kind:'return',receiptLineId:o.receiptLineId,
        quantity:a.quantity,observedAt:o.observedAt,evidenceRefs:[...o.evidenceRefs]}}};
}
export function readStockReturnReceipt(raw:unknown,p:StockReturnPair):ReturnReceipt|null{
  if(!obj(raw)||!exact(raw,['status','orderId','receivingEventId','receivingVersion','stockEventId','stockVersion'])||
    raw.status!=='confirmed'||raw.orderId!==p.receiving.orderId||raw.receivingEventId!==p.receiving.requestId||
    raw.receivingVersion!==p.receiving.expectedVersion+1||raw.stockEventId!==p.stock.eventId||
    raw.stockVersion!==p.stock.expectedVersion+1)return null;
  return {status:'confirmed',orderId:p.receiving.orderId,receivingEventId:p.receiving.requestId,
    receivingVersion:p.receiving.expectedVersion+1,stockEventId:p.stock.eventId,stockVersion:p.stock.expectedVersion+1};
}
export type ReturnGrant=Readonly<{actorId:string;sessionEpoch:string;generation:string;organizationId:string;skuId:string;
  orderId:string;legalScope:string;authorityRevision:string;canAppend:boolean;canReceipt:boolean}>;
type Pending={actorId:string;pair:StockReturnPair};
type JournalRead={state:'empty'}|{state:'pending';entry:Pending};
type JournalHistory={state:'confirmed';receipt:ReturnReceipt};
// Trusted protected durable journal, not localStorage/sessionStorage.
// reserve MUST atomically reject ANY unresolved entry for the actor, even
// the same command, across tabs/processes; commit before returning true.
// complete MUST CAS exact pending actor/pair, retain minimal positive receipt
// and clear pending atomically. No timeout or logout clear. No network replay.
// Access under current verified grant; provider handles protected storage,
// retention, logout isolation and multi-process synchronization.
export interface ReturnJournal{
  read(grant:ReturnGrant):Promise<JournalRead>;
  reserve(grant:ReturnGrant,entry:Pending):Promise<boolean>;
  complete(grant:ReturnGrant,entry:Pending,receipt:ReturnReceipt):Promise<boolean>;
  history(grant:ReturnGrant):Promise<unknown>;
}
export interface ReturnTransport{
  send(operation:'append'|'receipt',grant:ReturnGrant,pair:StockReturnPair):Promise<unknown>;
}
export type ReturnClientView={state:'disabled'|'idle'|'busy'|'unresolved'|'blocked'}|JournalHistory;
const matches=(g:ReturnGrant,p:StockReturnPair)=>g.organizationId===p.scope.organizationId&&g.skuId===p.scope.skuId&&
  g.orderId===p.receiving.orderId&&g.legalScope===p.receiving.legalScope&&g.authorityRevision===p.receiving.authorityRevision;
function validGrant(g:ReturnGrant|null):g is ReturnGrant{
  return !!g&&uuid(g.actorId)&&key(g.sessionEpoch)&&key(g.generation)&&uuid(g.organizationId)&&uuid(g.skuId)&&
    uuid(g.orderId)&&key(g.legalScope)&&key(g.authorityRevision)&&typeof g.canAppend==='boolean'&&typeof g.canReceipt==='boolean';
}
export class ShopStockReturnClient{
  private busy=false;private generation=0;
  private view:ReturnClientView={state:'disabled'};
  constructor(private readonly current:()=>ReturnGrant|null,private readonly live:()=>boolean,
    private readonly journal:ReturnJournal,private readonly transport:ReturnTransport,private readonly enabled=false){}
  invalidate(){this.generation++;this.view={state:'disabled'};}
  snapshot():ReturnClientView{return this.view.state==='confirmed'?{state:'confirmed',receipt:{...this.view.receipt}}:{...this.view};}
  private async run(operation:'append'|'receipt'|'refresh',raw?:unknown,reviewed=false):Promise<ReturnClientView>{
    if(this.busy)return {state:'busy'};
    const candidate=this.current();
    if(!this.enabled||!this.live()||!validGrant(candidate))return this.snapshotDisabled();
    const grant=Object.freeze({...candidate}),epoch=this.generation;
    const active=()=>{const now=this.current();return this.enabled&&this.live()&&epoch===this.generation&&
      validGrant(now)&&stable(now)===stable(grant);};
    const publish=(v:ReturnClientView)=>{if(active())this.view=v;return active()?this.snapshot():{state:'disabled'} as ReturnClientView;};
    if(!grant.canReceipt||(operation==='append'&&!grant.canAppend))return publish({state:'blocked'});
    this.busy=true;publish({state:'busy'});
    try{
      const saved=await this.journal.read(grant);
      if(!active())return {state:'disabled'};
      if(!obj(saved)||!['empty','pending'].includes(String(saved.state)))return publish({state:'blocked'});
      let entry:Pending;
      if(saved.state==='pending'){
        const pair=readStockReturnPair(saved.entry?.pair);
        if(!pair||saved.entry.actorId!==grant.actorId||!matches(grant,pair))return publish({state:'blocked'});
        if(operation!=='receipt')return publish({state:'unresolved'});
        entry={actorId:grant.actorId,pair};
      }else{
        if(operation==='refresh')return publish({state:'idle'});
        if(operation==='receipt')return publish({state:'idle'});
        const pair=readStockReturnPair(raw);
        if(!reviewed||!pair||!matches(grant,pair)||Date.parse(pair.receiving.observation.observedAt)>Date.now())return publish({state:'blocked'});
        entry={actorId:grant.actorId,pair};
        // Reservation is one-way even if the app dies before the send.
        if(await this.journal.reserve(grant,entry)!==true)return publish({state:'blocked'});
        if(!active())return {state:'disabled'};
      }
      const ack=readStockReturnReceipt(await this.transport.send(operation,grant,entry.pair),entry.pair);
      if(!active())return {state:'disabled'};
      if(!ack)return publish({state:'unresolved'});
      if(await this.journal.complete(grant,entry,ack)!==true)return publish({state:'unresolved'});
      return publish({state:'confirmed',receipt:ack});
    }catch{return publish({state:'unresolved'});}
    finally{this.busy=false;}
  }
  private snapshotDisabled():ReturnClientView{this.view={state:'disabled'};return this.snapshot();}
  refresh(){return this.run('refresh');}
  submit(raw:unknown,reviewed:boolean){return this.run('append',raw,reviewed);}
  checkReceipt(){return this.run('receipt');}
}
