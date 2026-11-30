import { randomUUID } from 'node:crypto';
import type { Db, Queryable } from '../db/index.ts';
import { bad, conflict, forbidden, HttpError } from '../http/router.ts';
import { defaultSettings, type Settings } from '../domain/defaults.ts';
import { consultSpecialties, parseConsultTariffPolicy, type ConsultSpecialty,
  type ConsultTariffPolicy } from '../domain/consultSpecialtyTariff.ts';

const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const version=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(x);
export const tariffKey='consultSpecialtyTariff';
const profileKey='remoteConsultation';
const availableSpecialties=new Set<string>(consultSpecialties);
function requirePg(db:Db) { if(db.driver!=='pg')throw new HttpError(503,'consult_config_unavailable'); }
async function live(q:Queryable,id:string,role:'admin'|'master',lock=false) {
  const u=await q.one(`select id from users where id=$1::uuid and status='active'
    and deleted_at is null and $2=any(roles) ${lock?'for share':''}`,[id,role]);
  if(!u)throw forbidden();
}
export async function lockConsultPricing(q:Queryable) {
  await q.query('select pg_advisory_xact_lock(hashtext($1))',['traksos-settings:pricing']);
}
function storedPolicy(pricing:Record<string,unknown>):ConsultTariffPolicy|null {
  if(!Object.hasOwn(pricing,tariffKey))return null;
  try{return parseConsultTariffPolicy(pricing[tariffKey]);}
  catch {throw new HttpError(503,'consult_tariff_invalid','Тариф требует проверки администратором');}
}
export async function readConsultTariffSnapshot(q:Queryable) {
  const row=await q.one<{value:unknown}>("select value from settings where key='pricing'");
  if(row&&!record(row.value))throw new HttpError(503,'consult_tariff_invalid');
  const stored=(row?.value??{}) as Record<string,unknown>;
  return {pricing:{...defaultSettings.pricing,...stored} as Settings['pricing'],policy:storedPolicy(stored)};
}
export function parseTariffEdit(raw:unknown) {
  if(!record(raw)||Object.keys(raw).some(k=>!['expectedRevision','prices'].includes(k))||
    !(raw.expectedRevision===null||version(raw.expectedRevision)))
    throw bad('bad_consult_tariff','Укажите ревизию и тарифы');
  try {
    const parsed=parseConsultTariffPolicy({revision:'candidate',prices:raw.prices});
    return {expectedRevision:raw.expectedRevision,prices:parsed.prices};
  }catch{throw bad('bad_consult_tariff','Проверьте специализации и цены в копейках');}
}
export type RemotePreference={revision:string|null;enabled:boolean;specialties:ConsultSpecialty[]};
const disabled=():RemotePreference=>({revision:null,enabled:false,specialties:[]});
function parsePreference(raw:unknown,revision:string|null):RemotePreference {
  if(!record(raw)||typeof raw.enabled!=='boolean'||!Array.isArray(raw.specialties)||
    raw.specialties.length>consultSpecialties.length||
    raw.specialties.some(s=>typeof s!=='string'||!availableSpecialties.has(s))||
    new Set(raw.specialties).size!==raw.specialties.length||
    (raw.enabled&&raw.specialties.length===0))
    throw bad('bad_remote_preference','Выберите удалённые специализации');
  return {revision,enabled:raw.enabled,specialties:consultSpecialties.filter(s=> (raw.specialties as unknown[]).includes(s))};
}
export function parseRemotePreferenceEdit(raw:unknown) {
  if(!record(raw)||Object.keys(raw).some(k=>!['expectedRevision','enabled','specialties'].includes(k))||
    !(raw.expectedRevision===null||version(raw.expectedRevision)))throw bad('bad_remote_preference');
  return {expectedRevision:raw.expectedRevision,preference:parsePreference(raw,null)};
}
export function readRemotePreference(extras:unknown):RemotePreference {
  if(!record(extras)||!Object.hasOwn(extras,profileKey))return disabled();
  const raw=extras[profileKey];
  if(!record(raw)||!version(raw.revision)||Object.keys(raw).some(k=>!['revision','enabled','specialties'].includes(k)))
    throw new HttpError(503,'remote_preference_invalid');
  try{return parsePreference(raw,raw.revision);}catch{throw new HttpError(503,'remote_preference_invalid');}
}
async function ownProfile(q:Queryable,id:string,lock=false) {
  const p=await q.one<{extras:unknown}>(`select extras from performer_profiles
    where user_id=$1::uuid and kind='master' ${lock?'for update':''}`,[id]);
  if(!p)throw forbidden('Требуется профиль выездного мастера');
  if(!record(p.extras))throw new HttpError(503,'remote_preference_invalid');
  return p;
}
export class ConsultSpecialtyConfig {
  constructor(private db:Db){}
  async adminRead(id:string) {
    requirePg(this.db);
    return this.db.tx(async q=>{await live(q,id,'admin',true);return (await readConsultTariffSnapshot(q)).policy;});
  }
  async adminWrite(id:string,raw:unknown) {
    requirePg(this.db);const edit=parseTariffEdit(raw);
    return this.db.tx(async q=>{
      await live(q,id,'admin',true);await lockConsultPricing(q);
      const old=await q.one<{value:unknown}>("select value from settings where key='pricing' for update");
      if(old&&!record(old.value))throw new HttpError(503,'consult_tariff_invalid');
      const stored=(old?.value??{}) as Record<string,unknown>;
      const previous=storedPolicy(stored);
      if((previous?.revision??null)!==edit.expectedRevision)throw conflict('consult_tariff_stale','Обновите тарифы');
      const policy={revision:randomUUID(),prices:edit.prices};
      await q.query(`insert into settings(key,value,updated_by) values('pricing',$1,$2)
        on conflict(key) do update set value=excluded.value,updated_at=now(),updated_by=excluded.updated_by`,
        [{...stored,[tariffKey]:policy},id]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [id,'settings.consult_specialty_tariff','pricing',{previous,policy}]);
      return policy;
    });
  }
  async masterRead(id:string) {
    requirePg(this.db);
    return this.db.tx(async q=>{await live(q,id,'master',true);return readRemotePreference((await ownProfile(q,id)).extras);});
  }
  async masterWrite(id:string,raw:unknown) {
    requirePg(this.db);const edit=parseRemotePreferenceEdit(raw);
    return this.db.tx(async q=>{
      await live(q,id,'master',true);const p=await ownProfile(q,id,true);
      const previous=readRemotePreference(p.extras);
      if(previous.revision!==edit.expectedRevision)throw conflict('remote_preference_stale','Обновите настройки');
      const next={...edit.preference,revision:randomUUID()};
      await q.query('update performer_profiles set extras=extras || $2::jsonb,updated_at=now() where user_id=$1',
        [id,JSON.stringify({[profileKey]:next})]);
      await q.query('insert into audit_log(actor_id,action,target,data) values($1,$2,$3,$4)',
        [id,'profile.remote_consultation',id,{previous,next}]);
      return next;
    });
  }
}
