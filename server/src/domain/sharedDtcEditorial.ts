// Author-entered editorial text for the existing canonical DTC, not a second catalog.
import { inspectIntake } from './sharedDtcIntake.ts';
const sections=['scope','meaning','location','checks','measurements','wiring','illustrations'] as const;
type Language={scope:string;meaning:string;checks:string;location:string|null;measurements:string|null;wiring:string|null;illustrations:string|null};
export interface EditorialContent { sourceLocator:string; ru:Language; en:Language }
function obj(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid editorial object');
  return v as Record<string,unknown>;
}
function exact(v:Record<string,unknown>,keys:readonly string[]){
  if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Error('Unexpected editorial fields');
}
function text(v:unknown,max:number):string{
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid editorial text');
  return v.trim();
}
function lang(value:unknown):Language{
  const v=obj(value);exact(v,sections);
  function required(key:'scope'|'meaning'|'checks'){
    if(v[key]===null)throw Error('Required editorial section: '+key);
    return text(v[key],2000);
  }
  function optional(key:'location'|'measurements'|'wiring'|'illustrations'){
    return v[key]===null?null:text(v[key],2000);
  }
  return {scope:required('scope'),meaning:required('meaning'),checks:required('checks'),
    location:optional('location'),measurements:optional('measurements'),wiring:optional('wiring'),illustrations:optional('illustrations')};
}
export function normalizeEditorial(value:unknown):EditorialContent{
  const v=obj(value);exact(v,['sourceLocator','ru','en']);
  return {sourceLocator:text(v.sourceLocator,500),ru:lang(v.ru),en:lang(v.en)};
}
export function editorialDetails(value:EditorialContent){
  const ru=['Применимость','Расшифровка','Расположение','Проверки','Измерения','Проводка','Иллюстрации'];
  const en=['Scope','Meaning','Location','Checks','Measurements','Wiring','Illustrations'];
  function render(l:Language,labels:string[],missing:string,source:string){
    return sections.map((k,i)=>labels[i]+': '+(l[k]??missing)).join('\n')+'\n'+source+': '+value.sourceLocator;
  }
  return {detailRu:render(value.ru,ru,'Нет подтверждённых данных','Локатор источника'),
    detailEn:render(value.en,en,'No confirmed data','Source locator')};
}
export function prepareEditorialPacket(raw:unknown,packages:ReadonlyMap<string,string>){
  const p=obj(raw);exact(p,['schema','cards']);
  if(p.schema!==1||!Array.isArray(p.cards)||p.cards.length<1||p.cards.length>500)throw Error('Invalid editorial packet');
  const ids=new Set<string>(),keys=new Set<string>();
  const cache=new Map<string,ReturnType<typeof inspectIntake>>();
  return p.cards.map((value:unknown)=>{
    const v=obj(value);exact(v,['package','protocol','make','ecu','variant','code','expectedDescription','sourceUrl','titleRu','titleEn','editorial']);
    const file=text(v.package,120);
    if(!/^[a-z0-9-]+\.json$/.test(file))throw Error('Invalid source package name');
    let pack=cache.get(file);
    if(!pack){const data=packages.get(file);if(!data)throw Error('Missing source package');pack=inspectIntake(data);cache.set(file,pack);}
    const identity=JSON.stringify(['protocol','make','ecu','variant','code'].map(k=>text(v[k],180)));
    const candidates=pack.unique.filter(([,r])=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code])===identity);
    if(candidates.length!==1||pack.conflictingIdentities.includes(identity))throw Error('Missing or ambiguous source row: '+identity);
    const [candidateId,r]=candidates[0];
    const editorial=normalizeEditorial(v.editorial);
    if(r.description!==v.expectedDescription||r.source!==v.sourceUrl||r.locator!==editorial.sourceLocator)throw Error('Source row changed: '+identity);
    if(ids.has(candidateId)||keys.has(identity))throw Error('Duplicate editorial identity');
    ids.add(candidateId);keys.add(identity);
    const canonicalId=JSON.stringify([r.protocol,r.make,JSON.stringify([r.ecu,r.variant]),r.code]);
    return {candidateId,canonicalId,sourcePackage:file,sourceUrl:r.source,sourceLocator:r.locator,inputEvidence:r.evidence,
      scope:{protocol:r.protocol,make:r.make,ecu:r.ecu,variant:r.variant,code:r.code},
      reviewDraft:{candidateId,decision:'accepted' as const,titleRu:text(v.titleRu,250),titleEn:text(v.titleEn,250),editorial},
      publicationAudience:'master' as const,publicationReady:false,rightsConfirmationRequired:true};
  });
}
