// Read-only editor inventory; not a live pinout or service limit.
import {createHash} from 'node:crypto';
type Row=Readonly<Record<string,unknown>>;
export const ELECTRICAL_FILE='mini-diagnostic/docs/research-data/hino-n04ctf-electrical-r5-20261207.json';
export const MEASUREMENT_FILE='server/data/dtc-candidates/hino-n04c-e13c-measurements-20261207.json';
export const N04C_VARIANT='N04C-TF / DENSO 101758-6580 / HINO 89660-37460 / 00400058E 2003-11';
export const E13C_VARIANT='E13C general countries / DENSO 102758-3001 / HINO 89560-6530A / 00400061E 2004-02';
const ELECTRICAL_SCOPE='Hino Dutro / Toyota Dyna N04C-TF, Denso 00400058E November 2003, 135-pin ECU only; exact installed ECU unverified';
// Explicit editorial crosswalk, never join by code, page, resistance or guessed component similarity.
const crosswalk:Readonly<Record<string,readonly string[]>>={
  "fuel-pcv": [
    "pump-coil"
  ],
  "rail-primary": [
    "rail-main"
  ],
  "rail-secondary": [
    "rail-backup"
  ],
  "sensor-supply": [
    "sensor-supply"
  ],
  "crank": [
    "crank"
  ],
  "intake-fast": [
    "iat-fast"
  ],
  "coolant": [
    "coolant"
  ],
  "intake-maf-temp": [
    "iat-maf"
  ],
  "fuel-temp": [
    "fuel-temp"
  ],
  "egr-solenoid": [
    "egr-coil"
  ],
  "exhaust-brake": [
    "exhaust-brake-coil"
  ],
  "work-accelerator": [
    "work-pedal",
    "work-pedal-supply"
  ],
  "maf": [
    "maf"
  ],
  "cam": [
    "phase",
    "phase-supply"
  ],
  "intake-throttle": [],
  "egr-lift": [
    "egr-position"
  ],
  "boost": [
    "boost"
  ],
  "idle-adjust": [
    "idle-dial"
  ],
  "glow-relay": [
    "glow-relay"
  ],
  "edu-relay": [
    "edu-relay"
  ],
  "main-relay": [
    "main-relay"
  ],
  "pedal-main": [
    "pedal-main"
  ],
  "pedal-secondary": [
    "pedal-secondary"
  ],
  "speed": [
    "vehicle-speed"
  ]
};
const holdReasons:Readonly<Record<string,string>>={
 'intake-throttle':'Archive assigns degrees to 13.5; measurement package holds VLU 13.5 without confirmed angle unit. Verify original.',
 'pedal-main':'Unusual 0.27 degree reference; original edition and graph require verification.',
 'pedal-secondary':'Unusual 0.27 degree reference; original edition and graph require verification.'
};
function obj(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Hino electrical object');return v as Row;}
function str(v:unknown,label:string):string{if(typeof v!=='string'||!v.trim()||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid Hino electrical '+label);return v;}
function rows(v:unknown):Row[]{if(!Array.isArray(v))throw Error('Invalid Hino electrical rows');return v.map(obj);}
function url(v:unknown):string{const s=str(v,'source'),u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid Hino electrical source');return s;}
function terminals(v:unknown):number[]{if(!Array.isArray(v)||v.length===0||v.some(x=>!Number.isInteger(x)||x<1||x>135)||new Set(v).size!==v.length)throw Error('Invalid historical ECU terminal list');return v as number[];}
function signalTerminals(v:unknown):number[]{const s=str(v,'signal');return [...new Set([...s.matchAll(/\((\d+)\)/g)].map(m=>Number(m[1])))];}
const norm=(s:string)=>s.trim().toUpperCase();
type Measurement={id:string;rowIndex:number;observation:Row};
export type HinoElectricalCard={id:string;variant:string;component:string;electricalId:string|null;electricalRow:Row|null;measurements:readonly Measurement[];ecuTerminals:readonly number[];terminalNamespace:'historical-ecu-terminal'|'none';reviewStatus:'candidate'|'held';holdReason:string|null;audience:'internal-editorial';publicationReady:false;fitmentVerified:false;pinoutVerified:false;serviceLimit:false};
export function buildHinoElectricalCards(electricalRaw:string,measurementRaw:string):HinoElectricalCard[]{
 const e=obj(JSON.parse(electricalRaw)),m=obj(JSON.parse(measurementRaw));
 if(e.schema!=='traksos-research-hino-electrical-r5'||e.status!=='research_only_not_importable'||m.schema!==1||m.kind!=='measurement_reference_staging')throw Error('Unexpected Hino electrical source schema');
 const ms=new Map<string,Measurement>();
 for(const [rowIndex,row] of rows(m.records).entries()){
  const id=str(row.id,'measurement id'),variant=str(row.variant,'variant');if(variant!==N04C_VARIANT&&variant!==E13C_VARIANT)throw Error('Unexpected historical variant');
  if(ms.has(id))throw Error('Duplicate historical measurement');
  if(row.evidence!=='candidate_visual_source')throw Error('Unexpected measurement evidence');
  url(row.source);str(row.locator,'locator');str(row.signal,'signal');str(row.reference,'reference');str(row.unit,'unit');
  ms.set(id,{id,rowIndex,observation:row});
 }
 const out:HinoElectricalCard[]=[],used=new Set<string>(),seen=new Set<string>();
 const make=(variant:string,component:string,electricalId:string|null,electricalRow:Row|null,measurements:Measurement[],pins:number[],holdReason:string|null):HinoElectricalCard=>({
  id:createHash('sha256').update(JSON.stringify([variant,electricalId,measurements.map(x=>x.id)])).digest('hex'),
  variant,component,electricalId,electricalRow,measurements,ecuTerminals:pins,terminalNamespace:pins.length?'historical-ecu-terminal':'none',
  reviewStatus:holdReason?'held':'candidate',holdReason,audience:'internal-editorial',publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false
 });
 for(const row of rows(e.records)){
  const id=str(row.id,'electrical id');if(seen.has(id)||!Object.hasOwn(crosswalk,id))throw Error('Unknown or duplicate electrical identity');seen.add(id);
  if(row.publish!==false||row.scope!==ELECTRICAL_SCOPE)throw Error('Unexpected electrical scope/publication flag');
  const src=obj(row.source),sourceUrl=url(src.url),page=src.printedPage;
  if(!Number.isInteger(page)||!Number.isInteger(src.pdfIndex))throw Error('Invalid electrical locator');
  const pins=terminals(row.ecuTerminals);
  for(const point of rows(row.referencePoints)){if(point.kind!=='reference_not_dtc_threshold'||typeof point.value!=='number'||!Number.isFinite(point.value))throw Error('Unexpected electrical reference point');str(point.unit,'unit');str(point.condition,'condition');}
  const measurements=crosswalk[id].map(suffix=>{
   const mid='hino-n04c-tf-'+suffix,record=ms.get(mid);if(!record||used.has(mid))throw Error('Missing or reused crosswalk measurement: '+mid);
   const v=record.observation;
   if(v.variant!==N04C_VARIANT||v.source!==sourceUrl||v.locator!=='printed p.'+page)throw Error('Crosswalk source/scope mismatch: '+mid);
   const observed=signalTerminals(v.signal);if(!observed.length||observed.some(p=>!pins.includes(p)))throw Error('Crosswalk terminal mismatch: '+mid);
   used.add(mid);return record;
  });
  out.push(make(N04C_VARIANT,str(row.component,'component'),id,row,measurements,pins,holdReasons[id]??null));
 }
 if(seen.size!==Object.keys(crosswalk).length)throw Error('Missing electrical crosswalk identity');
 for(const record of ms.values()){
  if(used.has(record.id))continue;
  const r=record.observation,variant=str(r.variant,'variant'),pins=variant===N04C_VARIANT?terminals(signalTerminals(r.signal)):[];
  out.push(make(variant,str(r.signal,'signal'),null,null,[record],pins,null));
 }
 if(new Set(out.map(x=>x.id)).size!==out.length)throw Error('Duplicate electrical card');
 return out;
}
export function findHinoElectricalCards(index:readonly HinoElectricalCard[],q:{variant:string;terminal?:number;electricalId?:string;measurementId?:string;includeHeld?:boolean}){
 const variant=norm(str(q.variant,'query variant'));
 if(q.terminal!==undefined&&(!Number.isInteger(q.terminal)||q.terminal<1||q.terminal>135))throw Error('Invalid historical ECU terminal query');
 return index.filter(r=>norm(r.variant)===variant&&(q.includeHeld||r.reviewStatus!=='held')&&(q.terminal===undefined||r.ecuTerminals.includes(q.terminal))&&(q.electricalId===undefined||r.electricalId===q.electricalId)&&(q.measurementId===undefined||r.measurements.some(m=>m.id===q.measurementId)));
}
export function summarizeHinoElectricalCards(index:readonly HinoElectricalCard[]){
 return {cards:index.length,electricalRows:index.filter(r=>r.electricalRow!==null).length,measurementRows:index.reduce((n,r)=>n+r.measurements.length,0),crosswalkRows:index.filter(r=>r.electricalRow!==null).reduce((n,r)=>n+r.measurements.length,0),held:index.filter(r=>r.reviewStatus==='held').length,n04c:index.filter(r=>r.variant===N04C_VARIANT).length,e13c:index.filter(r=>r.variant===E13C_VARIANT).length,publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false};
}
