import { createHash } from 'node:crypto';
import { z } from 'zod';

const identifier = z.object({ spn:z.string().nullable(), fmi:z.string().nullable(), dtc:z.string().nullable() });
const reasons = z.enum(['fmi_out_of_range','missing_identifier_placeholder','hex_pair_protocol_unconfirmed','single_number_without_confirmed_oem_format','spn_out_of_19bit_range','oem_number_without_confirmed_format','possible_cause_link_not_independent_dtc']);
const rowNumber = z.number().int().positive();
const sourceSchema = z.array(z.object({row:rowNumber, original:identifier.extend({system:z.string().min(1)})}));
const reviewRow = z.object({
  sourceRow:rowNumber, sourceSystem:z.string().min(1), rawIdentifier:identifier.strict(),
  canonicalKey:z.null(), publicationAllowed:z.literal(false),
  status:z.enum(['hold','reject_proposed']), reason:reasons,
  relatedSourceRows:z.array(rowNumber), requiredEvidence:z.array(z.string().min(1)).min(1),
  priorJournal:z.enum(['R2','R3']).optional(),
  priorJournalFinding:z.enum(['spn_conflict_reported','spn_match_reported']).optional(),
  draftRuTitle:z.string().min(1).optional()
});
const registrySchema = z.object({
  schema:z.literal('traksos.dtc.deferred-review.v1'),
  source:z.object({path:z.literal('server/data/dtc-candidates/sitrak/unresolved.json'),blobSha:z.string().regex(/^[0-9a-f]{40}$/),commit:z.string().regex(/^[0-9a-f]{40}$/)}),
  summary:z.object({total:z.number().int().nonnegative(),publishable:z.literal(0),counts:z.record(z.number().int().positive()),priorJournalSpnConflicts:z.number().int().nonnegative(),newDraftTitles:z.number().int().nonnegative()}),
  rows:z.array(reviewRow)
});
type Row=z.infer<typeof reviewRow>;
type Reason=z.infer<typeof reasons>;
const required:Record<Reason,string[]> = {
  fmi_out_of_range:['licensed_oem_table','ecu_hw_sw_family','wire_identifier_format'],
  missing_identifier_placeholder:['operator_rejection'],
  hex_pair_protocol_unconfirmed:['licensed_oem_table','ecu_hw_sw_family','wire_identifier_format'],
  single_number_without_confirmed_oem_format:['terminal_manufacturer_and_model','licensed_oem_table','wire_identifier_format'],
  spn_out_of_19bit_range:['gateway_part_number_and_sw','licensed_oem_table','wire_identifier_format_and_radix'],
  oem_number_without_confirmed_format:['licensed_oem_table','ecu_hw_sw_family','wire_identifier_format'],
  possible_cause_link_not_independent_dtc:['licensed_oem_table','ecu_hw_sw_family','wire_identifier_format']
};
const sameSet=(a:string[],b:string[])=>a.length===b.length && new Set(a).size===a.length && a.every(x=>b.includes(x));
const decimal=(x:string|null)=>x!==null && /^\d+$/.test(x);
const absent=(x:string|null)=>x===null||x==='';
const hex=(x:string|null)=>x!==null && /^0x[0-9a-f]+$/i.test(x);
function checkReason(x:Row) {
  const {spn,fmi,dtc}=x.rawIdentifier;
  const noDtc=absent(dtc);
  switch(x.reason) {
    case 'fmi_out_of_range':return x.sourceSystem==='AMT_ZF_DTCs'&&decimal(fmi)&&Number(fmi)>31&&noDtc;
    case 'missing_identifier_placeholder':return x.sourceSystem==='ECAS'&&absent(spn)&&absent(fmi)&&noDtc;
    case 'hex_pair_protocol_unconfirmed':return x.sourceSystem==='ECAS'&&hex(spn)&&hex(fmi)&&noDtc;
    case 'single_number_without_confirmed_oem_format':return x.sourceSystem==='GPS'&&decimal(spn)&&absent(fmi)&&noDtc;
    case 'spn_out_of_19bit_range':return x.sourceSystem==='GatewayBosch'&&decimal(spn)&&Number(spn)>524287&&noDtc;
    case 'oem_number_without_confirmed_format':
    case 'possible_cause_link_not_independent_dtc':return x.sourceSystem==='ZF_GearBox'&&decimal(spn)&&absent(fmi)&&noDtc;
  }
}

// Checks a quarantined audit artifact only. Never returns import records or approval.
export function auditDeferredSitrak(sourceBytes:Buffer, input:unknown) {
  const src=sourceSchema.parse(JSON.parse(sourceBytes.toString('utf8')));
  const registry=registrySchema.parse(input);
  const errors:string[]=[];
  const blob=createHash('sha1').update('blob '+sourceBytes.length+'\0').update(sourceBytes).digest('hex');
  if(blob!==registry.source.blobSha) errors.push('source blob SHA mismatch');
  const originals=new Map(src.map(x=>[x.row,x.original]));
  const rows=new Map(registry.rows.map(x=>[x.sourceRow,x]));
  if(originals.size!==src.length) errors.push('duplicate source row');
  if(rows.size!==registry.rows.length) errors.push('duplicate review row');
  if(rows.size!==originals.size) errors.push('review/source row count mismatch');
  for(const id of originals.keys()) if(!rows.has(id)) errors.push('missing review row '+id);
  const ids=new Map<string,number>();
  const counts:Record<string,number>={};
  let conflicts=0,titles=0,links=0;
  for(const x of registry.rows) {
    const fail=(m:string)=>errors.push('row '+x.sourceRow+': '+m);
    const original=originals.get(x.sourceRow);
    const {spn,fmi,dtc}=x.rawIdentifier;
    if(!original||original.system!==x.sourceSystem||original.spn!==spn||original.fmi!==fmi||original.dtc!==dtc) fail('raw identifier mismatch');
    const key=JSON.stringify([x.sourceSystem,spn,fmi,dtc]);
    if(ids.has(key)) fail('duplicate raw identifier with row '+ids.get(key)); else ids.set(key,x.sourceRow);
    counts[x.reason]=(counts[x.reason]??0)+1;
    if(!checkReason(x)) fail('reason inconsistent with raw identifier');
    if(!sameSet(x.requiredEvidence,required[x.reason])) fail('required evidence mismatch');
    if((x.status==='reject_proposed')!==(x.reason==='missing_identifier_placeholder')) fail('invalid rejection status');
    if(x.priorJournalFinding==='spn_conflict_reported') conflicts++;
    if(x.draftRuTitle!==undefined) titles++;
    const isAmt=x.reason==='fmi_out_of_range';
    const isCause=x.reason==='possible_cause_link_not_independent_dtc';
    if(isAmt&&(!x.priorJournal||!x.priorJournalFinding)) fail('missing prior journal finding');
    if(!isAmt&&x.priorJournalFinding) fail('unexpected prior journal finding');
    if(isAmt||isCause) {
      if(x.relatedSourceRows.length!==1) fail('expected exactly one reciprocal ZF link');
      else {
        const y=rows.get(x.relatedSourceRows[0]);
        if(!y||y.relatedSourceRows.length!==1||y.relatedSourceRows[0]!==x.sourceRow) fail('missing reciprocal ZF link');
        else if(isAmt&&(y.reason!=='possible_cause_link_not_independent_dtc'||y.rawIdentifier.spn!==fmi)) fail('invalid AMT to cause link');
        else if(isCause&&(y.reason!=='fmi_out_of_range'||y.rawIdentifier.fmi!==spn)) fail('invalid cause to AMT link');
        else if(isAmt) links++;
      }
    } else if(x.relatedSourceRows.length!==0) fail('unexpected relationship');
  }
  const s=registry.summary;
  if(s.total!==registry.rows.length||s.priorJournalSpnConflicts!==conflicts||s.newDraftTitles!==titles||
     !sameSet(Object.keys(counts),Object.keys(s.counts))||Object.entries(counts).some(([k,v])=>s.counts[k]!==v)) errors.push('summary mismatch');
  return {ok:errors.length===0,errors,total:registry.rows.length,publishable:0,counts,conflictsReported:conflicts,draftTitles:titles,reciprocalZfLinks:links};
}
