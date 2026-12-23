import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {shopSearchPlan,shopSearchContainsVin} from '../domain/shopSearchTerms.ts';
import {validAutokontinentArticle} from './autokontinent.ts';
import type {Original} from './shopOriginals.ts';

const opened=new Map<string,DatabaseSync>();
// Only open the large mixed directory for exact article queries.
function open(key:'index'|'reserve'){
  const ready=opened.get(key);
  if(ready)return ready;
  const dir=new URL('../shop-data/',import.meta.url);
  const info=JSON.parse(readFileSync(new URL('manifest.json',dir),'utf8'))[key];
  const bytes=gunzipSync(Buffer.concat(Array.from({length:info.count},(_,i)=>
    readFileSync(new URL(key+'.'+i+'.gzpart',dir)))),{maxOutputLength:info.size});
  if(createHash('sha256').update(bytes).digest('hex')!==info.sha)throw Error('shop archive checksum');
  const folder=mkdtempSync(join(tmpdir(),'traksos-parts-'));
  const file=join(folder,'catalog.db');
  try{
    writeFileSync(file,bytes,{mode:0o600});
    const db=new DatabaseSync(file,{readOnly:true});
    db.exec('pragma query_only=on; pragma temp_store=memory; pragma trusted_schema=off');
    opened.set(key,db);
    return db;
  }finally{
    // Linux keeps the read-only descriptor alive without a shared writable path.
    if(process.platform!=='win32')rmSync(folder,{recursive:true,force:true});
    else process.once('exit',()=>{opened.get(key)?.close();rmSync(folder,{recursive:true,force:true});});
  }
}
export const numberKey=(s:string)=>s.toUpperCase().replace(/[ ._/-]/g,'');
const lower=(s:string)=>s.toLowerCase().replace(/ё/g,'е');
export type ArchivePart={brand:string;article:string;category:string;name:string};
const stems:Record<string,string>={
  'болты':'болт','гайки':'гайк','шайбы':'шайб','винты':'винт','хомуты':'хомут','втулки':'втулк','подшипники':'подшипник',
  'печка':'отопител','печки':'отопител','печку':'отопител','выжимной':'выжимн','фара':'фар','колодки':'колодк','колодка':'колодк','фонари':'фонар','фонарь':'фонар','фильтры':'фильтр','фары':'фар','лампы':'ламп','датчики':'датчик','сцепление':'сцеплен'};
export function archivePage(category:string,q:string,offset:number,limit:number){
  const all=!category||category==='all';
  const empty={rows:[] as ArchivePart[],total:0};
  const text=q.trim(),num=numberKey(text);
  if((all&&text.length<2)||['traksos','kit'].includes(category)||text.length>100||shopSearchContainsVin(text)||shopSearchContainsVin(num))return empty;
  const plan=shopSearchPlan(text);
  if(plan.requiresClarification)return empty;
  const db=open('index');
  const exact=/^[A-ZА-Я0-9+]{4,24}$/.test(num)&&/\d{3}/.test(num)&&!plan.nameTerms;
  if(exact){
    const hits=db.prepare('select brand,article,category,name from items where number=?').all(num) as ArchivePart[];
    const ref=open('reserve');
    const refs=ref.prepare(`select m.make brand,d.number article,s.category,'' name from makes m
      cross join directory d join sections s on s.id=d.section_id where d.make_id=m.id and d.number=?`).all(num) as ArchivePart[];
    const found=[...hits,...refs];
    const unique=[...new Map(found.reverse().map(p=>[p.brand+':'+numberKey(p.article),p])).values()].filter(p=>all||p.category===category);
    return {rows:unique.slice(offset,offset+limit),total:unique.length};
  }
  const filters:string[]=[],args:string[]=[];
  if(!all){filters.push('category=?');args.push(category);}
  if(plan.requiredCategory){filters.push('category=?');args.push(plan.requiredCategory);}
  if(plan.categories){filters.push('category in ('+plan.categories.map(()=>'?').join(',')+')');args.push(...plan.categories);}
  for(const w of [...plan.terms,...(plan.nameTerms??[])]){
    filters.push('instr(words,?)>0');const t=lower(w);args.push(Object.hasOwn(stems,t)?stems[t]:t);
  }
  if(plan.anyNameTerms?.length){filters.push('('+plan.anyNameTerms.map(()=>'instr(words,?)>0').join(' or ')+')');args.push(...plan.anyNameTerms);}
  for(const w of plan.blockedNameTerms??[]){filters.push('instr(words,?)=0');args.push(w);}
  if(!filters.length)return empty;
  const from=' from items where '+filters.join(' and ');
  const total=Number(db.prepare('select count(*) n'+from).get(...args)?.n);
  // Interleave manufacturers after filtering, before taking the supplier page.
  const rows=db.prepare('select brand,article,category,name'+from+
    ' order by row_number() over (partition by brand order by category,article),brand limit ? offset ?')
    .all(...args,limit,offset) as ArchivePart[];
  return {rows,total};
}
export function archiveSeed(p:ArchivePart):Original{
  return {...p,id:'archive:'+p.brand+':'+p.article,price:0,active:false,inStock:false};
}
export function safePart(p:ArchivePart){
  return !!p.brand&&validAutokontinentArticle(p.article)&&!shopSearchContainsVin(numberKey(p.article));
}
// The following results are for review only. Never infer fitment from a series or a cross-reference.
export function suggestions(make:string,model:string,category:string,q:string){
  const db=open('index'),key=numberKey(q);
  const list=db.prepare(`select distinct m.make brand,m.number article,m.category,
    coalesce((select case when count(distinct i.name)=1 then min(i.name) end from comparison13 r join items i on i.brand=r.brand and i.article=r.article
          where r.make=m.make and r.number=m.number and i.category=m.category and i.name<>'' ),'') name,
    (select conditions from constraints14 u where u.make=m.make and u.number=m.number and u.category=m.category and instr(upper(u.conditions),upper(m.series))>0 limit 1) note
    from model m where m.make=? collate nocase and m.category=? and
    (upper(m.series)=upper(?) or upper(?) like upper(m.series)||' %') and instr(m.number,?)>0
    order by m.number limit 50`).all(make,category,model,model,key);
  return list;
}

import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,conflict,forbidden,notFound,parse,type AuthUser} from '../http/router.ts';

const batch=z.object({
  vehicleId:z.string().uuid(),category:z.string().min(1),query:z.string().max(100).default(''),
  action:z.enum(['preview','add','remove']),revision:z.string().length(64).optional(),
  evidence:z.string().trim().min(3).max(400).optional(),
  articles:z.array(z.string().trim().min(3).max(64)).max(100).default([])
}).strict();
export async function reviewArchive(db:Db,user:AuthUser,input:unknown,categories:Record<string,string>){
  if(!user.roles.includes('admin'))throw forbidden();
  const b=parse(batch,input);
  if(!Object.hasOwn(categories,b.category)||['kit','traksos'].includes(b.category))throw bad('category','Выберите узел');
  return db.tx(async q=>{
    const v=await q.one('select id,brand,model,year,vin,engine,xmin::text as version from vehicles where id=$1 for update',[b.vehicleId]);
    if(!v)throw notFound('Карточка не найдена');
    const current=await q.query('select article,name,evidence from shop_vehicle_oe where vehicle_id=$1 and category=$2 order by article',[v.id,b.category]);
    const revision=createHash('sha256').update(JSON.stringify([v.id,v.version,b.category,current])).digest('hex');
    const list=suggestions(v.brand.trim(),v.model?.trim()||'',b.category,b.query);
    if(b.action==='preview')return {revision,current,list,vehicle:[v.brand,v.model,v.year,v.engine].filter(Boolean).join(' '),vinEnd:v.vin?.slice(-6)};
    if(revision!==b.revision||!b.evidence||!b.articles.length)throw conflict('review','Сначала обновите сверку');
    const ids=[...new Set(b.articles.map(numberKey))];
    if(b.action==='add'){
      if(!v.vin?.trim())throw bad('vin','Заполните VIN в карточке');
      for(const n of ids){
        const row=open('index').prepare(`select m.make brand,m.number article,m.category,
          coalesce((select case when count(distinct i.name)=1 then min(i.name) end from comparison13 r join items i on i.brand=r.brand and i.article=r.article
          where r.make=m.make and r.number=m.number and i.category=m.category and i.name<>'' ),'') name
          from model m where m.make=? collate nocase and m.category=? and m.number=? and
          (upper(m.series)=upper(?) or upper(?) like upper(m.series)||' %') limit 1`).get(v.brand.trim(),b.category,n,v.model?.trim()||'',v.model?.trim()||'') as ArchivePart|undefined;
        if(!row||!safePart(row))throw bad('unknown_oe','Номер не найден для этой модели и узла: '+n);
        await q.query(`insert into shop_vehicle_oe(vehicle_id,category,brand,article,name,evidence,reviewed_by)
          values($1,$2,$3,$4,$5,$6,$7) on conflict(vehicle_id,category,article) do update set
          evidence=excluded.evidence,reviewed_by=excluded.reviewed_by`,[v.id,b.category,row.brand,n,row.name||categories[b.category],b.evidence,user.id]);
      }
    }else{
      await q.query('delete from shop_vehicle_oe where vehicle_id=$1 and category=$2 and article=any($3::text[])',[v.id,b.category,ids]);
    }
    await q.query('insert into audit_log(actor_id,action,target,data) values ($1,$2,$3,$4)',[user.id,'shop.archive_'+b.action,v.id,{ids,category:b.category,evidence:b.evidence}]);
    return {ok:true};
  });
}
