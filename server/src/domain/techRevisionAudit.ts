// P12-14. Metadata lifecycle for the existing TechBase document identity.
// This projection cannot authorize publication, serve content or deliver notifications.
export type TechRevisionSeverity = 'editorial'|'technical'|'safety_critical';
export type TechRightsMode = 'link_only'|'licensed_excerpt'|'licensed_document';
export type TechRevisionChange = 'initial'|'correction'|'replacement'|'restoration';
type BaseEvent = {documentId:string;eventId:string;sequence:number;atMs:number;actorId:string};
export type TechRevisionEvent = BaseEvent & (
  | {kind:'submit';revisionId:string;predecessorId:string|null;change:TechRevisionChange;
     sourceRef:string;sourceEdition:string;sourceReviewedOn:string;metadataDigest:string;
     rightsMode:TechRightsMode;rightsEvidenceRef:string;severity:TechRevisionSeverity;summary:string}
  | {kind:'review';revisionId:string;decision:'approve'|'reject';reviewType:'technical'|'rights';evidenceRef:string}
  | {kind:'publish';revisionId:string}
  | {kind:'withdraw';revisionId:string;severity:TechRevisionSeverity;summary:string;evidenceRef:string}
);
type Submission = Extract<TechRevisionEvent,{kind:'submit'}>;
type Review = Extract<TechRevisionEvent,{kind:'review'}>;
export interface TechRevisionRecord {
  submission:Submission;
  technicalReview:Review|null;
  rightsReview:Review|null;
  state:'pending'|'rejected'|'published'|'superseded'|'withdrawn';
}
export interface TechRevisionNotice {
  documentId:string;eventId:string;revisionId:string;previousRevisionId:string|null;
  kind:'correction'|'replacement'|'restoration'|'withdrawal';severity:TechRevisionSeverity;summary:string;
}
export type TechRevisionProjection =
  | {ok:false;reason:'invalid_stream'|'invalid_transition'|'resource_limit'}
  | {ok:true;currentRevisionId:string|null;lastPublishedRevisionId:string|null;lastSequence:number;
     history:TechRevisionRecord[];notices:TechRevisionNotice[]};

const MAX_EVENTS=10_000;
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(v);
const bounded=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/u.test(v);
const oneOf=(v:unknown,choices:readonly string[])=>typeof v==='string'&&choices.includes(v);
const severity=(v:unknown):v is TechRevisionSeverity=>oneOf(v,['editorial','technical','safety_critical']);
const date=(v:unknown):v is string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const t=Date.parse(v+'T00:00:00.000Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v;
};
function fail(reason:Extract<TechRevisionProjection,{ok:false}>['reason']):TechRevisionProjection{return {ok:false,reason};}
function validEvent(e:TechRevisionEvent,doc:string,seq:number,previousMs:number):boolean{
  return !!e&&e.documentId===doc&&identifier(e.eventId)&&identifier(e.actorId)&&identifier(e.revisionId)&&
    Number.isSafeInteger(e.sequence)&&e.sequence===seq&&Number.isSafeInteger(e.atMs)&&
    e.atMs>=0&&e.atMs>=previousMs&&e.atMs<=8_640_000_000_000_000;
}
export function projectTechRevisions(documentId:string,events:readonly TechRevisionEvent[]):TechRevisionProjection{
  if(!identifier(documentId)||!Array.isArray(events))return fail('invalid_stream');
  if(events.length>MAX_EVENTS)return fail('resource_limit');
  const history=new Map<string,TechRevisionRecord>(), ids=new Set<string>();
  const notices:TechRevisionNotice[]=[];
  let current:string|null=null,last:string|null=null,previousMs=0;
  for(let i=0;i<events.length;i++){
    const e=events[i]!;
    if(!validEvent(e,documentId,i+1,previousMs)||ids.has(e.eventId))return fail('invalid_stream');
    ids.add(e.eventId);previousMs=e.atMs;
    const r=history.get(e.revisionId);
    if(e.kind==='submit'){
      if(r||!oneOf(e.change,['initial','correction','replacement','restoration'])||
         !identifier(e.sourceRef)||!bounded(e.sourceEdition,160)||!date(e.sourceReviewedOn)||
         e.sourceReviewedOn>new Date(e.atMs).toISOString().slice(0,10)||
         typeof e.metadataDigest!=='string'||! /^[a-f0-9]{64}$/.test(e.metadataDigest)||
         !oneOf(e.rightsMode,['link_only','licensed_excerpt','licensed_document'])||
         !identifier(e.rightsEvidenceRef)||!severity(e.severity)||!bounded(e.summary,500))return fail('invalid_stream');
      if(e.predecessorId!==last||
         (last===null&&e.change!=='initial')||
         (last!==null&&current===null&&e.change!=='restoration')||
         (current!==null&&!(e.change==='correction'||e.change==='replacement')))return fail('invalid_transition');
      history.set(e.revisionId,{submission:{...e},technicalReview:null,rightsReview:null,state:'pending'});
    }else if(e.kind==='review'){
      if(!oneOf(e.reviewType,['technical','rights'])||!oneOf(e.decision,['approve','reject'])||!identifier(e.evidenceRef))return fail('invalid_stream');
      if(!r||r.state!=='pending'||e.actorId===r.submission.actorId)return fail('invalid_transition');
      const other=e.reviewType==='technical'?r.rightsReview:r.technicalReview;
      if(other?.actorId===e.actorId||(e.reviewType==='technical'?r.technicalReview:r.rightsReview))return fail('invalid_transition');
      if(e.reviewType==='technical')r.technicalReview={...e};else r.rightsReview={...e};
      if(e.decision==='reject')r.state='rejected';
    }else if(e.kind==='publish'){
      if(!r||r.state!=='pending'||r.technicalReview?.decision!=='approve'||r.rightsReview?.decision!=='approve'||
         r.submission.predecessorId!==last||
         (last!==null&&current===null&&r.submission.change!=='restoration')||
         (current!==null&&r.submission.change==='restoration'))return fail('invalid_transition');
      // A stale candidate cannot overwrite a subsequently published or withdrawn revision.
      if(current!==null)history.get(current)!.state='superseded';
      const previous=last;
      current=e.revisionId;last=e.revisionId;r.state='published';
      const s=r.submission;
      if(s.change!=='initial')notices.push({documentId,eventId:e.eventId,revisionId:e.revisionId,previousRevisionId:previous,
        kind:s.change,severity:s.severity,summary:s.summary});
    }else if(e.kind==='withdraw'){
      if(!severity(e.severity)||!bounded(e.summary,500)||!identifier(e.evidenceRef))return fail('invalid_stream');
      if(!r||r.state!=='published'||current!==e.revisionId)return fail('invalid_transition');
      r.state='withdrawn';current=null;
      notices.push({documentId,eventId:e.eventId,revisionId:e.revisionId,previousRevisionId:e.revisionId,
        kind:'withdrawal',severity:e.severity,summary:e.summary});
    }else return fail('invalid_stream');
  }
  return {ok:true,currentRevisionId:current,lastPublishedRevisionId:last,lastSequence:events.length,
    history:[...history.values()],notices};
}
