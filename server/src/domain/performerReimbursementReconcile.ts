// Internal candidate contract. Only an independently authorized, complete
// canonical item/settlement adapter may produce this evidence. Never parse it
// from an expense form, payment amount similarity, or performer declarations.
export type ReimbursementScope={performerId:string;expenseId:string;revision:number|null;
  sourceAmountMinor:number;targets:{orderId:string;costMinor:number}[]};
type Money={authorizedMinor:number;capturedMinor:number;refundedMinor:number};
type Share=Money&{performerId:string;expenseId:string;revision:number|null};
type Component=Money&{componentId:string;purpose:'expense_reimbursement'|'other';shares:Share[]};
type Payment=Money&{paymentId:string;currency:'RUB';verification:'independently_verified';components:Component[]};
export type ReimbursementStatus='unknown'|'no_confirmed_reimbursement'|'partial'|'full'|'refunded';
export type ReimbursementResult={status:ReimbursementStatus;confirmedClientReimbursementMinor:number|null;
  capturedMinor:number|null;refundedMinor:number|null;bankReceiptConfirmed:false;changesLedger:false};
const max=2147483647;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
const revision=(v:unknown):v is number|null=>v===null||int(v,1,max);
const keys=['authorizedMinor','capturedMinor','refundedMinor'] as const;
function money(v:unknown):v is Money{
  return object(v)&&int(v.authorizedMinor,0,max)&&int(v.capturedMinor,0,v.authorizedMinor)&&int(v.refundedMinor,0,v.capturedMinor);
}
function exact(parent:Money,children:Money[]){
  return keys.every(k=>children.reduce((n,c)=>n+BigInt(c[k]),0n)===BigInt(parent[k]));
}
function unique<T>(xs:T[]){return new Set(xs).size===xs.length;}
export function unknownReimbursement():ReimbursementResult{
  return {status:'unknown',confirmedClientReimbursementMinor:null,capturedMinor:null,refundedMinor:null,
    bankReceiptConfirmed:false,changesLedger:false};
}
function payment(raw:unknown):Payment|null{
  if(!object(raw)||!money(raw)||!uuid(raw.paymentId)||raw.currency!=='RUB'||
    raw.verification!=='independently_verified'||!Array.isArray(raw.components)||
    raw.components.length<1||raw.components.length>100)return null;
  const components:Component[]=[];
  for(const c of raw.components){
    if(!object(c)||!money(c)||typeof c.componentId!=='string'||!/^[a-zA-Z0-9._:-]{1,128}$/.test(c.componentId)||
      (c.purpose!=='expense_reimbursement'&&c.purpose!=='other')||!Array.isArray(c.shares)||c.shares.length>100)return null;
    const shares:Share[]=[];
    for(const s of c.shares){
      if(!object(s)||!money(s)||!uuid(s.performerId)||!uuid(s.expenseId)||!revision(s.revision)||s.authorizedMinor===0)return null;
      shares.push({performerId:s.performerId,expenseId:s.expenseId,revision:s.revision,
        authorizedMinor:s.authorizedMinor,capturedMinor:s.capturedMinor,refundedMinor:s.refundedMinor});
    }
    // A component may be shared across expenses, never duplicated for one expense.
    if(!unique(shares.map(s=>s.expenseId))||
      (c.purpose==='other'?shares.length!==0:shares.length===0||!exact(c,shares)))return null;
    components.push({componentId:c.componentId,purpose:c.purpose,shares,
      authorizedMinor:c.authorizedMinor,capturedMinor:c.capturedMinor,refundedMinor:c.refundedMinor});
  }
  if(!unique(components.map(c=>c.componentId))||!exact(raw,components))return null;
  return {paymentId:raw.paymentId,currency:'RUB',verification:'independently_verified',components,
    authorizedMinor:raw.authorizedMinor,capturedMinor:raw.capturedMinor,refundedMinor:raw.refundedMinor};
}

// The envelope covers ALL relevant payments for each exact current target.
// Missing coverage, malformed or duplicate evidence, stale revisions and
// over-allocation fail closed. No result is a bank receipt or ledger mutation.
export function reconcilePerformerReimbursement(scope:ReimbursementScope,raw:unknown):ReimbursementResult{
  const unknown=unknownReimbursement();
  if(!uuid(scope.performerId)||!uuid(scope.expenseId)||!revision(scope.revision)||
    !int(scope.sourceAmountMinor,1,max)||!Array.isArray(scope.targets)||scope.targets.length<1||scope.targets.length>20||
    scope.targets.some(t=>!uuid(t.orderId)||!int(t.costMinor,0,scope.sourceAmountMinor))||
    !unique(scope.targets.map(t=>t.orderId))||
    scope.targets.reduce((n,t)=>n+t.costMinor,0)!==scope.sourceAmountMinor||
    !object(raw)||raw.version!==1||raw.coverage!=='complete'||raw.performerId!==scope.performerId||
    raw.expenseId!==scope.expenseId||raw.revision!==scope.revision||
    !Array.isArray(raw.orders)||raw.orders.length!==scope.targets.length)return unknown;
  const paymentIds=new Set<string>(),orderIds=new Set<string>();
  let captured=0n,refunded=0n;
  for(const o of raw.orders){
    if(!object(o)||!uuid(o.orderId)||orderIds.has(o.orderId)||o.coverage!=='complete'||
      !Array.isArray(o.payments)||o.payments.length>100)return unknown;
    const target=scope.targets.find(t=>t.orderId===o.orderId);
    if(!target)return unknown;
    orderIds.add(o.orderId);
    let authorized=0n;
    for(const value of o.payments){
      const p=payment(value);
      if(!p||paymentIds.has(p.paymentId))return unknown;
      paymentIds.add(p.paymentId);
      for(const c of p.components)for(const s of c.shares){
        if(s.expenseId!==scope.expenseId)continue;
        if(s.performerId!==scope.performerId||s.revision!==scope.revision)return unknown;
        authorized+=BigInt(s.authorizedMinor);captured+=BigInt(s.capturedMinor);refunded+=BigInt(s.refundedMinor);
      }
    }
    // Conservative cap includes refunded authorizations; re-purchase after
    // refund needs separate policy. No synthetic second reimbursement.
    if(authorized>BigInt(target.costMinor))return unknown;
  }
  const net=captured-refunded;
  const status:ReimbursementStatus=captured===0n?'no_confirmed_reimbursement':
    net===0n?'refunded':net===BigInt(scope.sourceAmountMinor)?'full':'partial';
  return {status,confirmedClientReimbursementMinor:Number(net),capturedMinor:Number(captured),refundedMinor:Number(refunded),
    bankReceiptConfirmed:false,changesLedger:false};
}
