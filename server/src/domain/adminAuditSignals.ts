// P11-19. Internal advisory signals over existing audit_log, never an enforcement decision.
export const auditCategories=['role_change','financial_adjustment','sensitive_settings'] as const;
export type AuditCategory=typeof auditCategories[number];
export type AuditSeverity='warning'|'critical';
export interface AuditObservation {
  // Decimal text avoids precision loss for PostgreSQL bigint IDs.
  id:string; actorId:string|null; action:string; target:string; occurredAtMs:number;
}
export interface AuditSignalPolicy {
  revision:string;
  windowMs:number;
  thresholds:Record<AuditCategory,{warning:number;critical:number}>;
}
export interface AuditSignal {
  // Internal restricted metadata only; never send actor IDs in external notifications.
  actorId:string; category:AuditCategory; severity:AuditSeverity; eventCount:number;
  firstAtMs:number; lastAtMs:number; dedupKey:string;
}
export interface AuditSignalReport {
  status:'complete'|'partial'|'unavailable'|'invalid';
  signals:AuditSignal[];
  unclassifiedEvents:number|null;
  unattributedSensitiveEvents:number|null;
}
const MAX_ROWS=20_000, MAX_WINDOW=31*24*60*60*1000;
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const time=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=8_640_000_000_000_000;
const empty=(status:AuditSignalReport['status']):AuditSignalReport=>({status,signals:[],unclassifiedEvents:null,unattributedSensitiveEvents:null});
const sensitiveSettings=new Set(['pricing','fees','payments','referral','cancel','amount','dispatch']);
const financialActions=new Set(['balance.adjust','client.fee','client.bonus','order.discount','payment.refund','payment.invoice_refund_confirmed']);
function classify(e:AuditObservation):AuditCategory|null {
  if(e.action==='user.roles')return 'role_change';
  if(e.action==='settings.update'&&sensitiveSettings.has(e.target))return 'sensitive_settings';
  if(financialActions.has(e.action))return 'financial_adjustment';
  return null;
}
export function summarizeAdminAuditSignals(input:{
  fromMs:number;toMs:number;coverage:'complete'|'partial'|'unavailable';
  observations:readonly AuditObservation[];policy:AuditSignalPolicy;
}):AuditSignalReport {
  if(!input||!time(input.fromMs)||!time(input.toMs)||input.fromMs>=input.toMs||
    !['complete','partial','unavailable'].includes(input.coverage)||!Array.isArray(input.observations)||
    input.observations.length>MAX_ROWS)return empty('invalid');
  const p=input.policy;
  if(!p||!token(p.revision)||!Number.isSafeInteger(p.windowMs)||p.windowMs<=0||p.windowMs>MAX_WINDOW||
    input.toMs-input.fromMs!==p.windowMs||input.fromMs%p.windowMs!==0||
    !p.thresholds||!auditCategories.every(k=>{
      const t=p.thresholds[k];return !!t&&Number.isSafeInteger(t.warning)&&Number.isSafeInteger(t.critical)&&
        t.warning>=1&&t.critical>=t.warning&&t.critical<=MAX_ROWS;
    }))return empty('invalid');
  // No aggregate or alert decision from an incomplete audit window.
  if(input.coverage!=='complete')return empty(input.coverage);
  const seen=new Map<string,AuditObservation>();
  for(const e of input.observations){
    if(!e||!id(e.id)||!(e.actorId===null||uuid(e.actorId))||!token(e.action)||!token(e.target)||
       !time(e.occurredAtMs)||e.occurredAtMs<input.fromMs||e.occurredAtMs>=input.toMs)return empty('invalid');
    const prev=seen.get(e.id);
    if(prev&&(prev.actorId!==e.actorId||prev.action!==e.action||prev.target!==e.target||prev.occurredAtMs!==e.occurredAtMs))
      return empty('invalid');
    if(!prev)seen.set(e.id,e);
  }
  const groups=new Map<string,{actorId:string;category:AuditCategory;count:number;first:number;last:number}>();
  let unclassified=0,unattributed=0;
  for(const e of seen.values()){
    const category=classify(e);
    if(!category){unclassified++;continue;}
    if(e.actorId===null){unattributed++;continue;}
    const key=JSON.stringify([e.actorId,category]),g=groups.get(key);
    if(g){g.count++;g.first=Math.min(g.first,e.occurredAtMs);g.last=Math.max(g.last,e.occurredAtMs);}
    else groups.set(key,{actorId:e.actorId,category,count:1,first:e.occurredAtMs,last:e.occurredAtMs});
  }
  const signals:AuditSignal[]=[];
  for(const g of groups.values()){
    const t=p.thresholds[g.category];
    if(g.count<t.warning)continue;
    signals.push({actorId:g.actorId,category:g.category,severity:g.count>=t.critical?'critical':'warning',
      eventCount:g.count,firstAtMs:g.first,lastAtMs:g.last,
      dedupKey:JSON.stringify(['admin-audit-v1',p.revision,input.fromMs,input.toMs,g.actorId,g.category])});
  }
  signals.sort((a,b)=>Number(b.severity==='critical')-Number(a.severity==='critical')||
    b.eventCount-a.eventCount||a.dedupKey.localeCompare(b.dedupKey));
  return {status:'complete',signals,unclassifiedEvents:unclassified,unattributedSensitiveEvents:unattributed};
}
