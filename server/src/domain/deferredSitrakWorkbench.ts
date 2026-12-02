import { z } from 'zod';
import { inspectDeferredSitrakEvidence } from './deferredSitrakEvidence.ts';

const queueSchema=z.object({rows:z.array(z.object({
  sourceRow:z.number().int().positive(),sourceSystem:z.string(),
  rawIdentifier:z.object({spn:z.string().nullable(),fmi:z.string().nullable(),dtc:z.string().nullable()}),
  reason:z.string(),relatedSourceRows:z.array(z.number().int().positive()),
  requiredEvidence:z.array(z.string()),priorJournalFinding:z.string().optional(),draftRuTitle:z.string().optional()
}))});
const keyFields={protocol:z.string().min(1),make:z.string().min(1),ecu:z.string().min(1),code:z.string().min(1)};
const snapshotSchema=z.object({
  schema:z.literal('traksos.dtc.operator-snapshot.v1'),
  capturedAt:z.string().datetime({offset:true}),
  canonical:z.array(z.object({...keyFields,title_ru:z.string().nullable(),review_state:z.string()}).strict()).max(250000),
  staging:z.array(z.object({...keyFields,id:z.string().min(1),variant:z.string(),review_state:z.enum(['pending','accepted','rejected'])}).strict()).max(250000)
}).strict();
type Snapshot=z.infer<typeof snapshotSchema>;
function norm(protocol:string,code:string):string|null {
  if(protocol.toUpperCase()==='J1939'){
    const m=/^(\d{1,6}):(\d{1,2})$/.exec(code.trim());
    if(!m||Number(m[1])>524287||Number(m[2])>31)return null;
    return Number(m[1])+':'+Number(m[2]);
  }
  if(protocol.toUpperCase()==='UDS')return /^[0-9A-F]{6}$/i.test(code.trim())?code.trim().toUpperCase():null;
  return null;
}
function index<T extends {protocol:string;code:string}>(rows:T[]){
  const result=new Map<string,T[]>();
  for(const row of rows){
    const code=norm(row.protocol,row.code);
    if(code===null)continue;
    const k=JSON.stringify([row.protocol.toUpperCase(),code]);
    const list=result.get(k)??[];list.push(row);result.set(k,list);
  }
  return result;
}
const relation=(make:string)=>make.trim().toUpperCase()==='SITRAK'?'same_make':'other_or_generic_make';

// A local editing aid. The blank form is deliberately NOT a valid evidence dossier.
export function buildDeferredSitrakWorkbench(source:Buffer,registry:Buffer,evidence:unknown,snapshotInput?:unknown){
  const report=inspectDeferredSitrakEvidence(source,registry,evidence);
  const rows=queueSchema.parse(JSON.parse(registry.toString('utf8'))).rows;
  const snapshot:Snapshot|null=snapshotInput===undefined?null:snapshotSchema.parse(snapshotInput);
  const canonical=index(snapshot?.canonical??[]);
  const staging=index(snapshot?.staging??[]);
  const entriesByRow=new Map<number,typeof report.entries>();
  for(const e of report.entries){
    const list=entriesByRow.get(e.sourceRow)??[];list.push(e);entriesByRow.set(e.sourceRow,list);
  }
  const workItems=rows.map(row=>{
    const proposals=(entriesByRow.get(row.sourceRow)??[]).map(e=>{
      const radixMatches=(e.proposed.protocol==='J1939'&&e.proposed.radix==='decimal')||(e.proposed.protocol==='UDS'&&e.proposed.radix==='hex');
      const code=radixMatches?norm(e.proposed.protocol,e.proposed.code):null;
      const key=code===null?null:JSON.stringify([e.proposed.protocol,code]);
      const c=key===null?[]:canonical.get(key)??[];
      const s=key===null?[]:staging.get(key)??[];
      return {scope:e.scope,proposed:e.proposed,blockers:e.blockers,
        comparison:!snapshot?'snapshot_not_supplied':key===null?'unsupported_identifier':c.length||s.length?'matches_require_review':'no_matches_in_supplied_snapshot',
        canonicalMatches:c.map(x=>({...x,makeRelation:relation(x.make)})),
        stagingMatches:s.map(x=>({...x,makeRelation:relation(x.make)}))};
    });
    const kind=row.reason==='missing_identifier_placeholder'?'rejection_review':row.reason==='possible_cause_link_not_independent_dtc'?'linked_cause_review':'evidence_review';
    return {...row,kind,proposals,publicationAllowed:false,
      nextAction:kind==='rejection_review'?'confirm_placeholder_rejection':kind==='linked_cause_review'?'review_as_context_not_independent_dtc':proposals.length?'review_existing_proposals':'collect_evidence'};
  });
  return {total:rows.length,publishable:0,snapshotCapturedAt:snapshot?.capturedAt??null,
    snapshotCoverage:'operator_supplied_snapshot_only',workItems};
}

export function deferredSitrakDraftForm(source:Buffer,registry:Buffer,evidence:unknown,sourceRow:number){
  const workbench=buildDeferredSitrakWorkbench(source,registry,evidence);
  const row=workbench.workItems.find(x=>x.sourceRow===sourceRow);
  if(!row)throw Error('Unknown source row '+sourceRow);
  if(row.kind!=='evidence_review')throw Error('This row is not an independent DTC candidate');
  const scope={make:'SITRAK',vehicleModel:'',ecuManufacturer:'',ecuFamily:'',partNumber:'',softwareVersion:''};
  return {schema:'traksos.dtc.operator-draft.v1',sourceRow,row,
    draft:{sourceRow,scope,document:{issuer:'',documentId:'',edition:'',url:'',artifact:{sha256:'',locator:''},access:'unconfirmed',rights:'unconfirmed',rightsReference:''},
      proposed:{protocol:'',code:'',radix:'',formatReference:''},proposedTitleRu:'',mappingExplanation:'',
      observation:{scope:{...scope},artifact:{sha256:'',locator:''},identifier:{protocol:'',code:'',radix:''},provenance:'unconfirmed'},
      ...(row.priorJournalFinding==='spn_conflict_reported'?{conflictResolution:{documentReference:'',explanation:''}}:{})},
    instructions:'Fill from authorized evidence only; no inferred code, version or permission. Copy the completed draft object into dossiers of a separate local evidence ledger. A draft cannot be imported or published.'};
}
