// Offline editorial index. The same displayed code is not the same diagnosis.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareEditorialPacket} from '../domain/sharedDtcEditorial.ts';

const data=new URL('../../data/',import.meta.url);
const packet='hino-a09c-abs-at-cards.json';
const asset='illustrations/hino-a09c-abs-at.svg';
const scopes=[
  ['a09c-engine','A09C ENGINE CONTROL','Двигатель и управление A09C','A09C engine control','hino-a09c-2008-20261207.json',60],
  ['a09c-vehicle','A09C VEHICLE CONTROL','Управление автомобилем A09C','A09C vehicle control','hino-a09c-2008-20261207.json',12],
  ['hydraulic-abs','HYDRAULIC ABS BRAKE ACTUATOR','Гидравлический блок ABS','Hydraulic ABS brake actuator','hino-abs-transmission-20261207.json',37],
  ['aisin-tcm','AISIN 450-43LE TCM','Блок коробки AISIN 450-43LE','AISIN 450-43LE TCM','hino-abs-transmission-20261207.json',11],
] as const;
const note={ru:'Индекс четырёх отдельных блоков. Это не схема подключения и не указание комплектации одной машины.',
  en:'Index of four separate controller scopes, not wiring or a single vehicle configuration.'};
type ScopeID=(typeof scopes)[number][0];
type Row={code:string;canonicalId:string;candidateId:string;scopeId:ScopeID;title:{ru:string;en:string};
  source:{package:string;locator:string};illustration:string|null};
const asSort=(a:string,b:string)=>a<b?-1:a>b?1:0;
function svgRef(text:string|null){
  if(text===null)return null;
  if(!/^illustrations\/hino-a09c-abs-at\.svg\s+—\s+\S/u.test(text))throw Error('Unexpected Hino asset locator');
  return asset;
}

export async function collectHinoScopedOemIndex(){
  const files=[...new Set(scopes.map(s=>s[4]))].sort();
  const [raw,svg,sourceTexts]=await Promise.all([
    readFile(new URL('dtc-editorial/'+packet,data),'utf8'),
    readFile(new URL('dtc-editorial/'+asset,data)),
    Promise.all(files.map(async path=>[path,await readFile(new URL('dtc-candidates/'+path,data),'utf8')] as const)),
  ]);
  if(!/<svg\b/i.test(svg.toString('utf8',0,512)))throw Error('Expected existing functional SVG');
  const prepared=prepareEditorialPacket(JSON.parse(raw),new Map(sourceTexts));
  const byCode=new Map<string,Row[]>(),buckets=new Map<ScopeID,{variant:string;rows:Row[]}>();
  for(const ref of prepared){
    const [protocol,make,scopedEcu,code]=JSON.parse(ref.canonicalId) as [string,string,string,string];
    const [ecu,variant]=JSON.parse(scopedEcu) as [string,string];
    const scope=scopes.find(s=>s[1]===ecu&&s[4]===ref.sourcePackage);
    if(protocol!=='OEM'||make!=='HINO'||!scope||!/^([PCU])[0-9A-F]{4}$/.test(code))throw Error('Unexpected code scope');
    const [scopeId]=scope;
    const bucket=buckets.get(scopeId)??{variant,rows:[]};
    if(bucket.variant!==variant)throw Error('Mixed variants for '+scopeId);
    const {editorial,titleRu,titleEn}=ref.reviewDraft;
    const ru=svgRef(editorial.ru.illustrations),en=svgRef(editorial.en.illustrations);
    if(ru!==en)throw Error('Divergent illustration references for '+code);
    const row:Row={code,canonicalId:ref.canonicalId,candidateId:ref.candidateId,scopeId,
      title:{ru:titleRu,en:titleEn},source:{package:ref.sourcePackage,locator:ref.sourceLocator},illustration:ru};
    bucket.rows.push(row);
    buckets.set(scopeId,bucket);
    const group=byCode.get(code)??[];
    group.push(row);byCode.set(code,group);
  }
  const paths=scopes.map(([id,ecu,ru,en,source,expected])=>{
    const bucket=buckets.get(id);
    if(!bucket||bucket.rows.length!==expected)throw Error('Unexpected coverage at '+id);
    return {id,ecu,label:{ru,en},variant:bucket.variant,modelFitment:null,vehicleYear:null,source,
      materialType:'oem-code-reference',rows:bucket.rows.sort((a,b)=>asSort(a.code,b.code))};
  });
  const exact=Object.fromEntries([...byCode].sort(([a],[b])=>asSort(a,b))
    .map(([code,rows])=>[code,rows.sort((a,b)=>asSort(a.scopeId,b.scopeId))]));
  const ambiguous=Object.keys(exact).filter(k=>exact[k].length>1);
  return {schema:1,make:'HINO',publicationReady:false,rights:'manual-review-required',
    scope:'editorial-only',records:prepared.length,uniqueSpellings:byCode.size,ambiguous,paths,exact,
    illustration:{path:asset,sha256:createHash('sha256').update(svg).digest('hex'),kind:'editorial-index-not-wiring',note,
      linkedRecords:paths.flatMap(p=>p.rows).filter(row=>row.illustration!==null).length}};
}
type Index=Awaited<ReturnType<typeof collectHinoScopedOemIndex>>;
export function lookupHinoScopedOem(index:Index,input:string,scopeId?:ScopeID){
  const code=input.trim().toUpperCase();
  if(!/^([PCU])[0-9A-F]{4}$/.test(code))return {outcome:'unsupported-format',rows:[]} as const;
  const rows=(index.exact[code]??[]).filter(r=>!scopeId||r.scopeId===scopeId);
  return {outcome:rows.length>1?'choose-controller':rows.length===1?'editorial-candidate':'not-in-packet',rows} as const;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  collectHinoScopedOemIndex().then(data=>console.log(JSON.stringify(data,null,2)))
    .catch(e=>{console.error(e);process.exitCode=1;});
}
