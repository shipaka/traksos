import {createHash} from 'node:crypto';
import {matchesDtcSearchAssociation, type PublishedDtc} from './sharedDtcCatalog.ts';
import {bad, conflict, notFound} from '../http/router.ts';

const fields=new Set(['kind','make','model','year','variant','generation']);
function val(q:URLSearchParams,key:string,optional=false){
  const values=q.getAll(key);
  if(optional&&!values.length)return '';
  if(values.length!==1)throw bad('validation','Ожидается один параметр '+key);
  const x=values[0].trim();
  if(!/^[\p{L}\p{N}][\p{L}\p{N} ._()\/+\-]{0,79}$/u.test(x))throw bad('validation','Неверный параметр '+key);
  return x;
}
export function parseMiniOfflineDtcScope(q:URLSearchParams){
  if([...q.keys()].some(k=>!fields.has(k)))throw bad('validation','Неверный фильтр пакета');
  const kind=val(q,'kind'),year=val(q,'year');
  if((kind!=='truck'&&kind!=='trailer')||!/^\d{4}$/.test(year)||+year<1900||+year>2100)throw bad('validation','Неверный тип техники или год');
  return {kind,make:val(q,'make'),model:val(q,'model'),year:Number(year),variant:val(q,'variant'),generation:val(q,'generation')} as const;
}

const ceiling=128*1024;
export const OFFLINE_TTL_MS=24*60*60*1000;
function typedCode(protocol:string,code:string){
  if(protocol==='UDS')return /^[0-9A-F]{6}$/.test(code);
  if(protocol==='J1939'){const m=/^(0|[1-9][0-9]{0,5}):(0|[1-9][0-9]?)$/.exec(code);return !!m&&+m[1]<=524286&&+m[2]<=31;}
  return false;
}
const label=(s:string|null|undefined)=>{
  const t=(s??'').trim();
  return t.length<=160&&!/[\p{C}\u2028\u2029]/u.test(t)&&!/(?:https?:\/\/|www\.|\]\(|<|>)/iu.test(t)?t:'';
};
export function buildMiniOfflineDtcPack(rows:PublishedDtc[], scope:ReturnType<typeof parseMiniOfflineDtcScope>,accountId:string,expiresAt:number){
  const generation=scope.generation.toLowerCase();
  const records=rows.flatMap(row=>{
    if(row.audience!=='driver'||!typedCode(row.protocol,row.code)||!row.applicability.some(a=>a.generation.toLowerCase()===generation&&matchesDtcSearchAssociation(a,scope)))return [];
    const title=label(row.title_ru)||label(row.title_en);
    if(!title||![row.protocol,row.make,row.ecu,row.code].every(v=>v.length>0&&label(v)===v))return [];
    return [{protocol:row.protocol,make:row.make,ecu:row.ecu,code:row.code,title}];
  }).sort((a,b)=>{
    const x=JSON.stringify([a.protocol,a.make,a.ecu,a.code]),y=JSON.stringify([b.protocol,b.make,b.ecu,b.code]);
    return x<y?-1:x>y?1:0;
  });
  if(!records.length)throw notFound('Пакет для точной комплектации недоступен');
  if(records.length>512)throw conflict('mini_offline_pack_size','Пакет превышает размер для офлайн-загрузки');
  const blob={schema:1,scope,records,accountId,expiresAt};
  const version=createHash('sha256').update(JSON.stringify(blob),'utf8').digest('hex');
  const response={...blob,version};
  if(Buffer.byteLength(JSON.stringify(response),'utf8')>ceiling)throw conflict('mini_offline_pack_size','Пакет превышает размер для офлайн-загрузки');
  return response;
}
