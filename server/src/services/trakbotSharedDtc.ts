import type { Queryable } from '../db/index.ts';
import { readPublishedDtc,matchesVehicle,isDeferredScopedDtc,dtcIdentity,dtcRevision,type PublishedDtc } from '../domain/sharedDtcCatalog.ts';
import { techBaseAudience } from '../domain/techbase.ts';
import type { VehicleContext } from './trakbot.ts';

export function hasTruckDtcMarker(text:string):boolean{
  return /\b(?:SPN|FMI)\b/i.test(text);
}
// Exactly one explicitly labelled pair. Never infer the missing value, pick one of
// several pairs, truncate an out-of-range value, or treat an OBD code as J1939.
export function parseTruckDtc(text:string):string|null{
  if((text.match(/\bSPN\b/gi)??[]).length!==1||(text.match(/\bFMI\b/gi)??[]).length!==1||
    /\b[PBCU][0-3][0-9A-F]{3}\b/i.test(text))return null;
  const m=/\bSPN\s*[:#]?\s*(\d{1,6})\s*[,;/]?\s*FMI\s*[:#]?\s*(\d{1,2})(?![\w:/-]|[.,]\d)/i.exec(text);
  if(!m||Number(m[1])>524287||Number(m[2])>31)return null;
  return Number(m[1])+':'+Number(m[2]);
}
export type TruckDtcResult=
  | {status:'invalid_code'|'missing_context'|'not_found'|'ambiguous'|'not_allowed'}
  | {status:'matched';record:PublishedDtc};

export async function lookupTruckDtc(db:Queryable,roles:string[],text:string,context:VehicleContext):Promise<TruckDtcResult>{
  const code=parseTruckDtc(text);
  if(!code)return {status:'invalid_code'};
  if(!techBaseAudience(roles).includes('driver'))return {status:'not_allowed'};
  const make=context.make?.trim(),model=context.model?.trim(),system=context.ecu?.trim(),variant=context.variant?.trim();
  if(!make||!model||!system||!variant||!Number.isInteger(context.year)||context.year!<1980||context.year!>2100||
    [make,model,system,variant].some(v=>/[\u0000-\u001f\u007f*]/.test(v)||/^(unknown|any|all|неизвестно|любой|-)$/i.test(v)))return {status:'missing_context'};
  const kind=context.kind??'truck';
  if(kind!=='truck'&&kind!=='trailer')return {status:'missing_context'};
  // Driver-published reference only. Never fetch master-only or quarantine material
  // into chat; do not broaden to generic/component rows if a vehicle match is absent.
  const rows=await readPublishedDtc(db,roles,{audience:'driver',code,protocol:'J1939',vehicle:{kind,make,model}});
  const matches=rows.filter(r=>r.audience==='driver'&&r.protocol==='J1939'&&r.code===code&&r.review_state==='approved'&&
    !isDeferredScopedDtc(r)&&r.id===dtcIdentity(r)&&r.revision===dtcRevision(r)&&
    r.applicability.some(a=>!!a.component_variant.trim()&&!!a.system_name.trim()&&matchesVehicle(a,{
      kind,make,model,system,variant,year:context.year,generation:context.generation?.trim()
    })));
  if(matches.length!==1)return {status:matches.length?'ambiguous':'not_found'};
  return {status:'matched',record:matches[0]};
}
export function composeTruckDtcReply(result:TruckDtcResult):string{
  const safety='\n\nПри нарушении работы тормозов, рулевого управления или подвески не продолжайте движение до проверки специалистом.';
  if(result.status==='matched'){
    const r=result.record;
    // Render the catalogue title only; no repair instructions or external AI.
    return 'SPN '+r.code.replace(':',' FMI ')+' — '+(r.title_ru||r.title_en)+'.\n\nИсточник: '+r.source_url+
      '\nСправочная расшифровка по указанным данным автомобиля и блока, не диагноз. Проверьте фактическую идентификацию ЭБУ и параметры. При нарушении работы тормозов, рулевого управления или подвески не продолжайте движение до проверки специалистом.';
  }
  if(result.status==='missing_context')return 'Для поиска J1939 в ТехБазе укажи тип техники, марку, модель, год, систему и точный вариант ЭБУ (при наличии — поколение). Без совпадения применимости наугад не дам.'+safety;
  if(result.status==='ambiguous')return 'В ТехБазе несколько подходящих записей J1939. Нужна дополнительная идентификация блока; выбирать расшифровку наугад не буду.'+safety;
  if(result.status==='invalid_code')return 'Напиши одну полную пару SPN и FMI, без других кодов. Неполные или некорректные значения не расшифровываю.'+safety;
  return 'В доступной ТехБазе нет опубликованной расшифровки J1939 для указанной комплектации. Наугад не дам; уточни данные блока или обратись к специалисту.'+safety;
}
