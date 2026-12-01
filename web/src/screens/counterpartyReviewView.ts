// Passive view: no fetch, persistence, permission issuance or finance commands.
const fields=['inn','kpp','legalName','bankDetails'] as const;
type Field=typeof fields[number];
const statuses=['matched','mismatch','conflicting','missing_document','missing_evidence','stale_evidence'] as const;
type Status=typeof statuses[number];
type Coverage='complete'|'partial'|'unavailable';
const fieldLabels:Record<Field,string>={inn:'ИНН',kpp:'КПП',legalName:'Наименование',bankDetails:'Банковские реквизиты'};
const statusLabels:Record<Status,string>={matched:'Совпадает',mismatch:'Не совпадает',conflicting:'Источники противоречат друг другу',
  missing_document:'Нет данных в документе',missing_evidence:'Нет подтверждения',stale_evidence:'Подтверждение устарело'};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const opaque=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160&&v.trim()===v&&!/[\x00-\x1f\x7f]/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const coverage=(v:unknown):v is Coverage=>v==='complete'||v==='partial'||v==='unavailable';
const field=(v:unknown):v is Field=>fields.includes(v as Field);
const status=(v:unknown):v is Status=>statuses.includes(v as Status);
function time(v:unknown):number{
  if(typeof v!=='string')return NaN;
  const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v?n:NaN;
}
export interface CounterpartyReviewContext {
  allowed:boolean;
  documentId:string;
  // Opaque local session generation; never bearer/hash or actual grant secret.
  sessionGeneration:string;
  grantGeneration:string;
  requestGeneration:string;
  expiresAtMs:number;
}
export interface CounterpartyReviewEnvelope {
  documentId:string;sessionGeneration:string;grantGeneration:string;requestGeneration:string;
  receivedAtMs:number;payload:unknown;
}
export interface CounterpartyReviewView {
  asOf:string;coverage:Coverage;snapshotCoverage:'complete'|'partial';evidenceCoverage:Coverage;
  matched:boolean;
  rows:readonly {label:string;status:Status;statusLabel:string;evidenceCount:number;latestObservedAt:string|null}[];
  missingHistoricalLabels:readonly string[];
}
export const COUNTERPARTY_REVIEW_DISPLAY_MS=30_000; // provisional, parent must enforce expiry
export function counterpartyContextValid(c:CounterpartyReviewContext,nowMs:number):boolean {
  return c.allowed===true&&typeof c.documentId==='string'&&uuid.test(c.documentId)&&
    [c.sessionGeneration,c.grantGeneration,c.requestGeneration].every(opaque)&&Number.isSafeInteger(nowMs)&&
    Number.isSafeInteger(c.expiresAtMs)&&nowMs<c.expiresAtMs;
}
/** Strict validation and minimal projection. Never render raw source/evidence IDs. */
export function decodeCounterpartyReview(c:CounterpartyReviewContext,e:CounterpartyReviewEnvelope|null,nowMs:number):CounterpartyReviewView|null{
  if(!counterpartyContextValid(c,nowMs)||!e||e.documentId!==c.documentId||
    e.sessionGeneration!==c.sessionGeneration||e.grantGeneration!==c.grantGeneration||
    e.requestGeneration!==c.requestGeneration||!Number.isSafeInteger(e.receivedAtMs)||
    e.receivedAtMs>nowMs||nowMs-e.receivedAtMs>=COUNTERPARTY_REVIEW_DISPLAY_MS)return null;
  const v=e.payload;
  if(!object(v)||!exact(v,['documentId','asOf','coverage','status','fields','source','snapshotCoverage','evidenceCoverage',
    'missingHistoricalFields','paymentAuthorized','automaticCorrection'])||v.documentId!==c.documentId||
    v.source!=='tochka_local_invoice_journal'||v.paymentAuthorized!==false||v.automaticCorrection!==false||
    !coverage(v.coverage)||!coverage(v.evidenceCoverage)||(v.snapshotCoverage!=='complete'&&v.snapshotCoverage!=='partial')||
    (v.status!=='matched_evidence'&&v.status!=='requires_review'))return null;
  const asOf=time(v.asOf);
  if(!Number.isFinite(asOf)||asOf>e.receivedAtMs||nowMs-asOf>=COUNTERPARTY_REVIEW_DISPLAY_MS)return null;
  if(!Array.isArray(v.fields)||v.fields.length<1||v.fields.length>4||
    !Array.isArray(v.missingHistoricalFields)||v.missingHistoricalFields.length>4||
    !v.missingHistoricalFields.every(field)||new Set(v.missingHistoricalFields).size!==v.missingHistoricalFields.length)return null;
  const seen=new Set<Field>(),allEvidence=new Map<string,string>();
  const rows:CounterpartyReviewView['rows'][number][]=[];
  for(const row of v.fields){
    if(!object(row)||!exact(row,['field','status','evidence'])||!field(row.field)||seen.has(row.field)||
      !status(row.status)||!Array.isArray(row.evidence)||row.evidence.length>100)return null;
    seen.add(row.field);
    const local=new Set<string>();let latest:string|null=null;
    for(const ev of row.evidence){
      if(!object(ev)||!exact(ev,['sourceId','evidenceId','observedAt'])||!opaque(ev.sourceId)||!opaque(ev.evidenceId)||
        typeof ev.observedAt!=='string'||!Number.isFinite(time(ev.observedAt))||time(ev.observedAt)>asOf)return null;
      const key=JSON.stringify([ev.sourceId,ev.evidenceId]);
      if(local.has(key)||(allEvidence.has(key)&&allEvidence.get(key)!==ev.observedAt))return null;
      local.add(key);allEvidence.set(key,ev.observedAt);
      if(latest===null||ev.observedAt>latest)latest=ev.observedAt;
    }
    if(allEvidence.size>100||(row.status==='missing_evidence'&&local.size!==0)||
      (['matched','mismatch','stale_evidence'].includes(row.status)&&local.size===0)||
      (row.status==='conflicting'&&local.size<2)||
      (v.missingHistoricalFields.includes(row.field)&&row.status!=='missing_document'))return null;
    rows.push({label:fieldLabels[row.field],status:row.status,statusLabel:statusLabels[row.status],
      evidenceCount:local.size,latestObservedAt:latest});
  }
  if(!seen.has('inn')||(v.evidenceCoverage==='unavailable'&&allEvidence.size!==0)||
    (v.snapshotCoverage==='complete'&&v.missingHistoricalFields.some(f=>seen.has(f)))||
    (v.coverage==='complete'&&(v.snapshotCoverage!=='complete'||v.evidenceCoverage!=='complete'))||
    (v.coverage==='unavailable'&&v.evidenceCoverage!=='unavailable'))return null;
  const matched=v.coverage==='complete'&&rows.every(r=>r.status==='matched');
  if(matched!==(v.status==='matched_evidence'))return null;
  return {asOf:v.asOf as string,coverage:v.coverage,snapshotCoverage:v.snapshotCoverage,evidenceCoverage:v.evidenceCoverage,
    matched,rows,missingHistoricalLabels:v.missingHistoricalFields.map(f=>fieldLabels[f as Field])};
}
