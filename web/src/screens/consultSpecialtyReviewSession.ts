import {leaseQuote,visibleQuote,validSpecialties,type QuoteLease,type QuoteContext,type SpecialtyOption} from './consultSpecialtyQuoteView.ts';
import {buildConsultTermsRequest,decodeConsultTermsView,type TermsDraft,type TermsView,CONSULT_TERMS_PATH} from './consultSpecialtyTermsView.ts';
import {receiptKey,type ReceiptGrant} from './consultSpecialtyConsentView.ts';
export type ReviewGrant=Readonly<ReceiptGrant&{vehicleId:string|null;specialties:readonly SpecialtyOption[];skewMs:number;
  methods:readonly ('online'|'invoice')[];
  offers:Readonly<{clientOfferId:string;privacyOfferId:string;clientLabel:string;privacyLabel:string}>}>;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export function reviewGrantKey(g:ReviewGrant|null):string|null{
  if(!g||!receiptKey(g)||!(g.vehicleId===null||uuid(g.vehicleId))||(g.scope.actorId!==g.scope.clientId&&g.vehicleId===null)||
    !validSpecialties(g.specialties)||!Number.isSafeInteger(g.skewMs)||g.skewMs<0||g.skewMs>30000||
    !Array.isArray(g.methods)||g.methods.length<1||g.methods.length>2||new Set(g.methods).size!==g.methods.length||
    !g.methods.every(m=>m==='online'||m==='invoice')||!g.offers||!uuid(g.offers.clientOfferId)||!uuid(g.offers.privacyOfferId)||
    g.offers.clientOfferId===g.offers.privacyOfferId||![g.offers.clientLabel,g.offers.privacyLabel].every(s=>typeof s==='string'&&!!s.trim()&&s.length<=200))return null;
  return JSON.stringify([receiptKey(g),g.vehicleId,g.specialties.map(s=>[s.id,s.name]),g.skewMs,g.methods,
    g.offers.clientOfferId,g.offers.privacyOfferId,g.offers.clientLabel,g.offers.privacyLabel]);
}
type Deps=Readonly<{grant:()=>ReviewGrant|null;active:()=>boolean;wall:()=>number;mono:()=>number;
  post:(path:string,body:unknown,signal:AbortSignal)=>Promise<unknown>}>;
export type ReviewState=Readonly<{lease:QuoteLease|null;terms:TermsView|null;busy:boolean;notice:string}>;
const empty=():ReviewState=>({lease:null,terms:null,busy:false,notice:''});
export class ConsultSpecialtyReviewSession{
  private epoch=0;private controller:AbortController|null=null;private key:string|null=null;private state=empty();
  constructor(private d:Deps){}
  invalidate(){this.epoch++;this.controller?.abort();this.controller=null;this.key=null;this.state=empty();}
  private grant(){const g=this.d.grant();return this.d.active()&&reviewGrantKey(g)?g:null;}
  private context(g:ReviewGrant,specialty:string):QuoteContext{
    return {actorId:g.scope.actorId,sessionMarker:g.sessionMarker,generation:g.generation,vehicleId:g.vehicleId,specialty};
  }
  snapshot():ReviewState{
    const g=this.grant(),key=reviewGrantKey(g);
    if(!g||!key||key!==this.key)return empty();
    const l=this.state.lease;
    if(l&&!visibleQuote(l,this.context(g,l.quote.specialty),this.d.wall(),this.d.mono(),g.skewMs))
      return {lease:null,terms:null,busy:this.state.busy,notice:'Срок предложения истёк. Запросите стоимость заново.'};
    return this.state;
  }
  private start(key:string){
    this.invalidate();this.key=key;const controller=new AbortController();this.controller=controller;
    return {epoch:this.epoch,controller};
  }
  private live(epoch:number,key:string){return epoch===this.epoch&&key===this.key&&reviewGrantKey(this.grant())===key;}
  async quote(specialty:string){
    const g=this.grant(),key=reviewGrantKey(g);
    if(!g||!key||this.state.busy||!g.specialties.some(s=>s.id===specialty))return;
    const {epoch,controller}=this.start(key),c=this.context(g,specialty);
    this.state={...empty(),busy:true};
    const wall=this.d.wall(),mono=this.d.mono();
    try{
      const raw=await this.d.post('/api/consult/specialty/quote',{vehicleId:c.vehicleId,specialty},controller.signal);
      if(!this.live(epoch,key))return;
      const lease=leaseQuote(raw,c,wall,this.d.wall(),mono,this.d.mono(),g.skewMs);
      this.state={lease,terms:null,busy:false,notice:lease?'':'Стоимость пока недоступна.'};
    }catch{if(this.live(epoch,key))this.state={...empty(),notice:'Стоимость пока недоступна.'};}
    finally{if(epoch===this.epoch){this.controller=null;this.state={...this.state,busy:false};}}
  }
  async review(draft:TermsDraft){
    const g=this.grant(),key=reviewGrantKey(g),state=this.snapshot(),l=state.lease;
    if(!g||!key||!l||state.busy||!g.methods.includes(draft.paymentMethod))return;
    const c=this.context(g,l.quote.specialty),body=buildConsultTermsRequest(l,c,g,draft,this.d.wall(),this.d.mono(),g.skewMs);
    if(!body)return;
    const {epoch,controller}=this.start(key);
    this.state={lease:l,terms:null,busy:true,notice:''};
    try{
      const raw=await this.d.post(CONSULT_TERMS_PATH,body,controller.signal);
      if(!this.live(epoch,key))return;
      const v=decodeConsultTermsView(raw,l,c,g,body.draft,this.d.wall(),this.d.mono(),g.skewMs);
      const terms=v&&v.clientOfferId===g.offers.clientOfferId&&v.privacyOfferId===g.offers.privacyOfferId?v:null;
      this.state={lease:l,terms,busy:false,notice:terms?'':'Условия недоступны или изменились. Запросите стоимость заново.'};
    }catch{if(this.live(epoch,key))this.state={lease:l,terms:null,busy:false,notice:'Не удалось получить условия.'};}
    finally{if(epoch===this.epoch){this.controller=null;this.state={...this.state,busy:false};}}
  }
}
