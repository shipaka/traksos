import type { Queryable } from '../db/index.ts';
import { techBaseAudience, techBaseDtcLinkCandidates, techBaseIllustratedVersionForRoles, techBaseModelReferencesForOrder } from '../domain/techbase.ts';
import { readPublishedDtc, matchesDtcSearchAssociation, matchesVehicle, type DtcSearchScope, type DtcKey, type PublishedDtc } from '../domain/sharedDtcCatalog.ts';
import { bad, conflict, forbidden, notFound, Raw, type Router, type AuthedCtx } from './router.ts';
import { groupDtc, type DtcGroup } from '../domain/sharedDtcGroups.ts';
import { matchPublishedDtcDiscussion } from '../domain/techBaseDtcDiscussionScope.ts';

type DiscussionScope=Parameters<typeof matchPublishedDtcDiscussion>[1];
type DiscussionFixture={accountId:string};
function value(q:URLSearchParams,k:string,max:number):string {
  const values=q.getAll(k);
  if(values.length>1)throw bad('validation','Повтор параметра '+k);
  const v=(values[0]??'').trim();
  if(v.length>max || /[\u0000-\u001f\u007f]/.test(v))throw bad('validation','Неверный параметр '+k);
  return v;
}
export function parseDtcSearch(q:URLSearchParams,roles:string[]) {
  const audience=value(q,'audience',12)||'driver';
  if(audience!=='driver'&&audience!=='master')throw bad('audience','Неизвестный раздел ТехБазы');
  if(!techBaseAudience(roles).includes(audience))throw forbidden();
  const code=value(q,'code',120),spn=value(q,'spn',6),fmi=value(q,'fmi',2),kind=value(q,'kind',12),make=value(q,'make',120),model=value(q,'model',120);
  const year=value(q,'year',4),generation=value(q,'generation',120),variant=value(q,'variant',120);
  if(year&&(!/^\d{4}$/.test(year)||Number(year)<1900||Number(year)>2100))throw bad('validation','Неверный год');
  const scope:DtcSearchScope={audience};
  if(code&&(spn||fmi)||(!spn&&fmi)||spn&&(!/^\d+$/.test(spn)||Number(spn)>524287)||
    fmi&&(!/^\d+$/.test(fmi)||Number(fmi)>31))
    throw bad('validation','Укажите либо точный код, либо SPN (0–524287) и необязательный FMI (0–31)');
  const protocol=value(q,'protocol',10);
  if(protocol){
    const pair=/^(0|[1-9]\d{0,5}):(0|[1-9]\d?)$/.exec(code);
    if(protocol!=='J1939'||!pair||Number(pair[1])>524287||Number(pair[2])>31)
      throw bad('validation','Ограничение J1939 применимо только к канонической паре SPN:FMI');
    scope.j1939Spn=Number(pair[1]);scope.code=code;
  }else if(spn){
    scope.j1939Spn=Number(spn);
    if(fmi)scope.code=scope.j1939Spn+':'+Number(fmi);
  }else if(code)scope.code=code;
  if(kind||make||model||year||generation||variant){
    if((kind!=='truck'&&kind!=='trailer'&&kind!=='component')||!make||!model)
      throw bad('validation','Укажите тип техники, марку и модель');
    scope.vehicle={kind,make,model,...(year?{year:Number(year)}:{}),...(generation?{generation}:{}),...(variant?{variant}:{})};
  }
  if(!scope.code&&scope.j1939Spn===undefined&&!scope.vehicle)throw bad('validation','Введите код ошибки или выберите модель');
  const p=value(q,'page',6)||'1',page=Number(p);
  if(!/^\d+$/.test(p)||!Number.isSafeInteger(page)||page<1||page>10000)throw bad('validation','Неверная страница');
  const group=value(q,'group',2000);
  return {scope,page,group};
}
// Raw sources stay in the editorial catalogue and are used above the DTO boundary.
const readerText=(value:string|null|undefined)=>(value??'')
  .replace(/\[([^\]\n]+)\]\((?:https?:)?\/\/[^)\s]+\)/gi,'$1')
  .replace(/(?:https?:\/\/|(?<!\S)\/\/|\bwww\.)[^\s<>]+/gi,'')
  .replace(/[ \t]+$/gm,'').trim();
// Strip only the reserved editorial locator from reader-facing text. Internal
// publication, hashes, review records and stored content keep the original.
const readerDetail=(value:string|null|undefined)=>readerText(value?.split(/\r?\n/)
  .filter(line=>!/^\s*(?:Локатор источника|Source locator):(?:\s|$)/i.test(line))
  .join('\n'));
function dtcForReader<T extends PublishedDtc>(row:T){
  const {source_url: _source, source_license: _license, applicability, ...record}=row;
  return {...record,title_en:readerText(row.title_en),title_ru:readerText(row.title_ru)||null,
    detail_en:readerDetail(row.detail_en)||null,detail_ru:readerDetail(row.detail_ru)||null,
    applicability:applicability.map(({evidence_url: _evidence,...a})=>a)};
}
export async function searchTechBaseDtc(db:Queryable,roles:string[],q:URLSearchParams,discussionFixture?:DiscussionFixture){
  const {scope,page,group}=parseDtcSearch(q,roles);
  const rows=await readPublishedDtc(db,roles,scope);
  const matches=rows.filter(r=>r.audience===scope.audience &&
    (!scope.code||r.code.toUpperCase()===scope.code.toUpperCase()) &&
    (scope.j1939Spn===undefined||(r.protocol==='J1939'&&/^(?:0|[1-9]\d{0,5}):(?:[0-9]|[12][0-9]|3[01])$/.test(r.code)&&
      r.code.split(':')[0]===String(scope.j1939Spn))) &&
    (!scope.vehicle||r.applicability.some(a=>matchesDtcSearchAssociation(a,scope.vehicle!))));
  const catalog=groupDtc(matches,scope.vehicle);
  const selected=group?catalog.find(g=>g.group.id===group):undefined;
  const filtered=group?(selected?.records??[]):matches;
  const groups:DtcGroup[]=catalog.map(g=>g.group);
  const size=50;
  const {vehicle,code}=scope;
  // A general code/model search is only a list of candidates, not evidence for a specific diagram.
  const linkable=code&&vehicle&&vehicle.year!==undefined?techBaseDtcLinkCandidates(roles,scope.audience):[];
  const records:(PublishedDtc&{relatedMaterials?:{id:string;version:string;label:string}[]})[]=filtered.slice((page-1)*size,page*size).map(record=>{
    if(!vehicle||vehicle.year===undefined||!linkable.length)return record;
    const eq=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
    const relatedMaterials=linkable.flatMap(({doc,version,bindings})=>{
      const year=vehicle.year!;
      const relevant=doc.kind===vehicle.kind&&eq(doc.vehicleMake??doc.componentMake??'',vehicle.make)&&
        doc.models.some(model=>eq(model,vehicle.model))&&doc.modelYearFrom!==undefined&&doc.modelYearTo!==undefined&&
        year>=doc.modelYearFrom&&year<=doc.modelYearTo;
      if(!relevant||!bindings.some(link=>link.recordId===record.id&&link.recordRevision===record.revision&&
        record.applicability.some(a=>a.id===link.applicabilityId&&matchesVehicle(a,vehicle)&&
          eq(a.system_name,doc.system)&&(!group||selected?.group.system===a.system_name.trim()))))return [];
      return [{id:doc.id,version,label:doc.title}];
    });
    return relatedMaterials.length?{...record,relatedMaterials}:record;
  });
  const visible=discussionFixture?await attachDiscussion(db,roles,scope,records,discussionFixture):records;
  return {page,pageSize:size,total:filtered.length,unfilteredTotal:matches.length,groups,
    hasMore:page*size<filtered.length,records:visible.map(dtcForReader)};
}
const eqField=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
function materialDtcKey(id:string):DtcKey|null{
  try{
    const p:unknown=JSON.parse(id);
    if(!Array.isArray(p)||p.length!==4||!p.every(x=>typeof x==='string'&&x.length>0&&x.length<=160))return null;
    const [protocol,make,ecu,code]=p;
    return {protocol,make,ecu,code};
  }catch{return null;}
}

/** Reverse the same versioned editorial relation, not a fuzzy code search. */
export async function readTechMaterialDtc(db:Queryable,roles:string[],id:string,version:string,q:URLSearchParams){
  const audience=value(q,'audience',12);
  if(audience!=='driver'&&audience!=='master')throw bad('audience','Неизвестный раздел ТехБазы');
  if(!techBaseAudience(roles).includes(audience))throw forbidden();
  if(!/^[a-z0-9][a-z0-9-]{0,95}$/.test(id)||!/^r[1-9][0-9]{0,5}$/.test(version))
    throw bad('validation','Неверный ID или версия материала');
  if(!techBaseIllustratedVersionForRoles(roles,audience,id,version))throw notFound('Материал этой версии недоступен');
  const related=techBaseDtcLinkCandidates(roles,audience).find(x=>x.doc.id===id&&x.version===version);
  if(!related)return {id,version,audience,codes:[]};
  const {doc,bindings}=related;
  if(doc.modelYearFrom===undefined||doc.modelYearTo===undefined)return {id,version,audience,codes:[]};
  if(bindings.length>40)throw bad('validation','Для этого материала требуется редакционная разбивка кодов');
  const unique=[...new Set(bindings.map(link=>link.recordId))];
  const keys=unique.map(materialDtcKey).filter((k):k is DtcKey=>k!==null);
  const records=await readPublishedDtc(db,roles,{audience,exactKeys:keys});
  const byId=new Map(records.map(row=>[row.id,row]));
  const seen=new Set<string>();
  const codes=bindings.flatMap(binding=>{
    const row=byId.get(binding.recordId);
    if(!row||row.revision!==binding.recordRevision)return [];
    const scope=row.applicability.find(a=>a.id===binding.applicabilityId);
    if(!scope||!scope.evidence_url.trim()||scope.vehicle_kind!==doc.kind||
      !eqField(scope.vehicle_make,doc.vehicleMake??doc.componentMake??'')||
      !doc.models.some(model=>eqField(scope.vehicle_model,model))||!eqField(scope.system_name,doc.system)||
      scope.year_from===null||scope.year_to===null)return [];
    const from=Math.max(doc.modelYearFrom!,scope.year_from),to=Math.min(doc.modelYearTo!,scope.year_to);
    if(from>to)return [];
    const key=JSON.stringify([row.id,scope.id]);
    if(seen.has(key))return [];
    seen.add(key);
    return [{key,code:row.code,ecu:row.ecu,protocol:row.protocol,title:readerText(row.title_ru)||readerText(row.title_en),
      detail:readerDetail(row.detail_ru)||readerDetail(row.detail_en)||null,make:scope.vehicle_make,model:scope.vehicle_model,
      system:scope.system_name,generation:scope.generation,variant:scope.component_variant,from,to}];
  });
  return {id,version,audience,codes};
}

type OrderScope={id:string;brand:string|null;model:string|null;year:number|null;service:string;specialties:string[]};
async function readOrderTechBaseScope(db:Queryable,userId:string,id:string,requestedService?:string){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw notFound('Контекст заявки недоступен');
  // One scoped SELECT: current assignment, current role profile and the
  // order's saved vehicle fields. A changed garage is not the order itself.
  const row=await db.one<OrderScope>(
    `select o.id,o.brand,o.model,o.year,o.service,p.specialties from orders o
       join performer_profiles p on p.user_id=o.performer_id
      where o.id=$1 and o.performer_id=$2 and o.status in ('arrived','working')
        and p.kind='master' and o.service not in ('tow','consult') and o.service=any(p.specialties)
        and not exists (select 1 from order_unilateral_closures u
           where u.order_id=o.id and u.status in ('pending_client','disputed'))`,[id,userId]);
  if(!row)throw notFound('Контекст заявки недоступен');
  // Authorization still requires holding the original job specialty. Alternate
  // references are read-only and restricted to the same current profile.
  const allowed=['electric','diag','air','autonomy','tyre','hydraulics','ecu'];
  const services=[row.service,...allowed.filter(s=>s!==row.service&&row.specialties?.includes(s))];
  const selectedService=requestedService||row.service;
  if(!services.includes(selectedService))throw notFound('Контекст заявки недоступен');
  const brand=row.brand?.trim()??'',model=row.model?.trim()??'',year=row.year;
  const context=brand&&model&&typeof year==='number'&&Number.isInteger(year)&&year>=1900&&year<=2100
    ?{make:brand,model,year}:null;
  return {id:row.id,context,service:row.service,materials:context?techBaseModelReferencesForOrder(context.make,context.model,context.year,selectedService):[], ...(services.length>1?{referenceServices:services,referenceService:selectedService,originalService:row.service}:{})};
}

export async function readOrderTechBase(db:Queryable,userId:string,id:string,requestedService?:string){
  const {service:_,...visible}=await readOrderTechBaseScope(db,userId,id,requestedService);
  return visible;
}

export async function reportOrderTechBaseGap(db:Queryable,userId:string,id:string){
  const {context,materials,service}=await readOrderTechBaseScope(db,userId,id);
  if(!context||materials.length||!(/^[a-z][a-z_]{1,39}$/.test(service)))
    throw conflict('techbase_gap_unconfirmed','Сейчас нельзя подтвердить отсутствие материала.');
  // Recheck the assignment and all compared context in the INSERT statement.
  // Never persist raw order strings, a requester, a VIN, or an order identifier.
  const row=await db.one<{recorded:boolean}>(`
    with matches as (
      select distinct b.brand_key,m.model_key,o.year,o.service
      from orders o
      join performer_profiles p on p.user_id=o.performer_id
      join vehicle_ref_snapshots s on s.state='active'
      join vehicle_ref_sources src on src.source_key=s.source_key
        and src.state='approved' and src.redistribution_approved
      join vehicle_ref_brands b on b.snapshot_id=s.id and b.category='truck'
        and lower(btrim(b.display_name))=lower(btrim(o.brand))
      join vehicle_ref_models m on m.snapshot_id=s.id and m.category=b.category and m.brand_key=b.brand_key
        and lower(btrim(m.display_name))=lower(btrim(o.model))
        and (m.year_from is null or m.year_from<=o.year)
        and (m.year_to is null or m.year_to>=o.year)
      where o.id=$1 and o.performer_id=$2 and o.status in ('arrived','working')
        and p.kind='master' and o.service not in ('tow','consult') and o.service=any(p.specialties)
        and not exists (select 1 from order_unilateral_closures u
           where u.order_id=o.id and u.status in ('pending_client','disputed'))
        and btrim(o.brand)=$3 and btrim(o.model)=$4 and o.year=$5 and o.service=$6
    ), unambiguous as (
      select brand_key,model_key,year,service from matches where (select count(*) from matches)=1
    ), recorded as (
      insert into techbase_order_material_gaps(brand_key,model_key,model_year,service)
      select brand_key,model_key,year,service from unambiguous on conflict do nothing
    )
    select exists(select 1 from unambiguous) recorded`,
    [id,userId,context.make,context.model,context.year,service]);
  if(!row?.recorded)throw conflict('techbase_gap_unconfirmed','Совпадение с утверждённым справочником не подтверждено; запись не создана.');
  return {recorded:true};
}

type GapSummary={brand_key:string;model_key:string;model_year:number;service:string};
export function buildTechBaseGapCsv(rows:readonly GapSummary[]){
  // Columns contain only the canonical product identifiers enforced by the database schema.
  const safe=(s:string)=>/^[a-z0-9][a-z0-9_-]*$/.test(s)?s:'';
  return ['brand_key,model_key,model_year,service',...rows.map(r=>
    [safe(r.brand_key),safe(r.model_key),Number.isInteger(r.model_year)?r.model_year:'',safe(r.service)].join(','))].join('\r\n')+'\r\n';
}

async function listOrderTechBaseGaps(db:Queryable,q:URLSearchParams){
  const raw=q.get('offset')??'0';
  if(!/^(?:0|[1-9][0-9]{0,5})$/.test(raw))throw bad('techbase_gap_page','Неверная страница журнала.');
  const offset=Number(raw);
  const items=await db.query<GapSummary>(`
    select brand_key,model_key,model_year,service from techbase_order_material_gaps
    order by brand_key,model_key,model_year,service limit 501 offset $1`,[offset]);
  return {items:items.slice(0,500),nextOffset:items.length>500?offset+500:null};
}

async function attachDiscussion<T extends PublishedDtc>(db:Queryable,roles:string[],search:DtcSearchScope,records:T[],fixture:DiscussionFixture){
  const v=search.vehicle;
  if(!search.code||!v||typeof v.year!=='number'||!v.variant)return records;
  const vehicle={...v,year:v.year,variant:v.variant};
  const scopes=new Map<string,DiscussionScope>();
  for(const row of records){
    const choices=row.applicability.filter(a=>matchesVehicle(a,vehicle));
    if(choices.length!==1)continue;
    const q={audience:row.audience,recordId:row.id,revision:row.revision,code:row.code,
      associationId:choices[0].id,vehicle:{...vehicle,system:choices[0].system_name}};
    if(matchPublishedDtcDiscussion(records,q))scopes.set(row.id,q);
  }
  if(!scopes.size)return records;
  const write=roles.some(r=>r==='master'||r==='service')?await db.one<{approved:boolean}>(
    "select true as approved from users u join performer_profiles p on p.user_id=u.id where u.id=$1 and u.status='active' and u.deleted_at is null and p.verification='approved' and ('master'=any(u.roles) or 'service'=any(u.roles))",
    [fixture.accountId]):null;
  return records.map(row=>{const scope=scopes.get(row.id);return scope?{...row,discussion:{scope,canSubmit:write?.approved===true,canReport:true}}:row;});
}
export function registerTechBaseDtcRoutes(r:Router,db:Queryable,discussionFixture=false){
  r.post('/api/techbase/orders/:id/material-gap',['master'],(c:AuthedCtx)=>reportOrderTechBaseGap(db,c.user.id,c.params.id));
  r.get('/api/admin/techbase/material-gaps',['admin'],(c:AuthedCtx)=>listOrderTechBaseGaps(db,c.query));
  r.get('/api/admin/techbase/material-gaps/export',['admin'],async (c:AuthedCtx)=>{
    const {items,nextOffset}=await listOrderTechBaseGaps(db,c.query);
    return new Raw('text/csv; charset=utf-8',Buffer.from(buildTechBaseGapCsv(items)),{
      'content-disposition':'attachment; filename="traksos-techbase-material-gaps.csv"',
      ...(nextOffset===null?{}:{link:'</api/admin/techbase/material-gaps/export?offset='+nextOffset+'>; rel="next"'}),
    });
  });
  r.get('/api/techbase/orders/:id/materials',['master'],(c:AuthedCtx)=>readOrderTechBase(db,c.user.id,c.params.id,value(c.query,'specialty',40)||undefined));
  r.get('/api/techbase/dtc',true,(c:AuthedCtx)=>searchTechBaseDtc(db,c.user.roles,c.query,discussionFixture?{accountId:c.user.id}:undefined));
  r.get('/api/techbase/materials/:id/:version/codes',true,(c:AuthedCtx)=>
    readTechMaterialDtc(db,c.user.roles,c.params.id,c.params.version,c.query));
}
