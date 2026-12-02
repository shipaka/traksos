// Offline inspection of a particular dataset encoding, not an ECU protocol decoder.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const RAW='02fab48dde533fb1f66ad1a03ddae6fca790b7d7';
const EVIDENCE='dbb04f7d5009a946808161ee458f73bc5dc2b8c9';
const families=new Set(['KNORREBS','KNORRABS8','ECAS_KNORR']);
const offsets={P:0,C:64,B:128,U:192};
const scalar=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
function decimal(v,max){
  const s=scalar(v);
  if(!/^\d+$/.test(s)||s.length>10||!Number.isSafeInteger(Number(s))||Number(s)>max)return null;
  return Number(s);
}
export function inspectKnorrSourceFormat(row){
  if(!row||!families.has(row.system))throw Error('Explicit supported source family required');
  const rawDtc=row.dtc??null,rawSpn=row.spn??null,rawFmi=row.fmi??null;
  const dtc=scalar(rawDtc).toUpperCase();
  // First displayed hex digit represents only the low six bits of the first byte.
  const match=/^([PCBU])([0-3][0-9A-F])([0-9A-F]{2})([0-9A-F]{2})$/.exec(dtc);
  const spn=decimal(rawSpn,524287),fmi=decimal(rawFmi,31);
  const inRange=spn!==null&&fmi!==null;
  const ru=typeof row.description_ru==='string'?row.description_ru.trim():'';
  const base={system:row.system,rawDtc,rawSpn,rawFmi,syntax:match?'pcbu_6hex':'unrecognized',
    decimalPairInRange:inRange,descriptionStartsWithFmi:/^FMI\s+\d+\s*:/i.test(ru),
    missingRu:!ru,transport:null,protocol:null,exactEcuGeneration:null,oemMeaningVerified:false,
    disposition:'held_pending_exact_ecu_evidence'};
  if(!match)return {...base,packingStatus:'unsupported_syntax',sourcePackingMatch:null,sourcePackingObservation:null};
  // This formula is evidenced ONLY as a source-file pattern for KNORREBS.
  if(row.system!=='KNORREBS')return {...base,packingStatus:'family_not_supported',sourcePackingMatch:null,sourcePackingObservation:null};
  const first=parseInt(match[2],16)+offsets[match[1]],second=parseInt(match[3],16),third=parseInt(match[4],16);
  const observed={sourcePairFirst:second*256+first,sourcePairSecond:third};
  const firstValue=decimal(rawSpn,65535),secondValue=decimal(rawFmi,255);
  const agrees=firstValue!==null&&secondValue!==null?firstValue===observed.sourcePairFirst&&secondValue===observed.sourcePairSecond:null;
  return {...base,packingStatus:agrees===null?'source_pair_unavailable':agrees?'source_pair_matches':'source_pair_differs',
    sourcePackingMatch:agrees,sourcePackingObservation:observed};
}
export function inspectKnorrEdition(raw,evidence){
  if(!Array.isArray(raw)||raw.length!==8042||evidence?.schema!==1||
    evidence.status!=='audit_only_not_importable_not_oem_verified'||evidence.sourceGitBlob!==RAW||
    evidence.reviewedRows!==1547||!Array.isArray(evidence.entries)||evidence.entries.length!==1547)throw Error('Invalid pinned edition');
  const seen=new Set(),stats={},rows=[],keys=new Map();
  for(const entry of evidence.entries){
    const n=entry.row,x=raw[n-1];
    if(!Number.isSafeInteger(n)||!x||seen.has(n)||x.system!==entry.system||
      (x.dtc??null)!==entry.rawDtc||(x.spn??null)!==entry.rawSpn||(x.fmi??null)!==entry.rawFmi||
      entry.oemMeaningVerified!==false||entry.transport!==null||entry.exactEcuGeneration!==null||
      entry.disposition!=='held_pending_exact_ecu_evidence')throw Error('Invalid evidence identity');
    seen.add(n);
    const r=inspectKnorrSourceFormat(x),s=stats[r.system]??={rows:0,matched:0,notSupported:0,fmiPrefix:0,missingRu:0};
    if(r.syntax!=='pcbu_6hex'||!r.decimalPairInRange||entry.decimalPairInRange!==r.decimalPairInRange||
      entry.descriptionStartsWithFmi!==r.descriptionStartsWithFmi)throw Error('Unexpected source observations');
    if(r.system==='KNORREBS'&&(r.sourcePackingMatch!==true||entry.sourcePackingMatch!==true))throw Error('EBS observation changed');
    // Prior research reported nonmatches for other families; never calculate or use that formula here.
    if(r.system!=='KNORREBS'&&(r.packingStatus!=='family_not_supported'||entry.sourcePackingMatch!==false))throw Error('Unexpected family observation');
    const k=JSON.stringify([r.system,scalar(r.rawDtc).toUpperCase()]);
    if(keys.has(k))throw Error('Duplicate family-scoped identifier');keys.set(k,n);
    s.rows++;if(r.sourcePackingMatch===true)s.matched++;if(r.packingStatus==='family_not_supported')s.notSupported++;
    if(r.descriptionStartsWithFmi)s.fmiPrefix++;if(r.missingRu)s.missingRu++;
    rows.push({row:n,...r});
  }
  if(raw.some((x,i)=>families.has(x.system)&&!seen.has(i+1)))throw Error('Incomplete family coverage');
  const counts={KNORREBS:[1192,1192,0,0,0],KNORRABS8:[236,0,236,123,0],ECAS_KNORR:[119,0,119,0,1]};
  for(const [family,expected] of Object.entries(counts)){
    const s=stats[family];
    if(!s||JSON.stringify([s.rows,s.matched,s.notSupported,s.fmiPrefix,s.missingRu])!==JSON.stringify(expected))throw Error('Edition counts changed');
  }
  return {status:'audit_only_not_importable_not_oem_verified',inputRows:raw.length,reviewedRows:rows.length,stats,rows};
}
function verify(bytes,expected){
  if(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!==expected)throw Error('Pinned input changed');
}
async function main(){
  const [source,evidence,...extra]=process.argv.slice(2);
  if(!source||!evidence||extra.length)throw Error('Usage: source.json knorr-evidence.json');
  const [a,b]=await Promise.all([readFile(source),readFile(evidence)]);verify(a,RAW);verify(b,EVIDENCE);
  const report=inspectKnorrEdition(JSON.parse(a.toString('utf8')),JSON.parse(b.toString('utf8')));
  // Summary only. No package generation, aliases, DB writes or ECU access.
  const {rows,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
