import { consultSpecialties, type ConsultSpecialty } from './consultSpecialtyTariff.ts';

const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validSpecialty=(v:unknown):v is ConsultSpecialty=>typeof v==='string'&&(consultSpecialties as readonly string[]).includes(v);
const revision=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,80}$/.test(v);
export type ConsultDispatchMode =
  {kind:'legacy'}|{kind:'invalid'}|{kind:'specialized';specialty:ConsultSpecialty;revision:string;total:number};

/** Only a server-created, frozen estimate can carry this marker. */
export function consultDispatchMode(service:string,estimate:unknown):ConsultDispatchMode {
  if(!object(estimate)||!Object.hasOwn(estimate,'remoteConsultation'))return {kind:'legacy'};
  const m=estimate.remoteConsultation;
  if(service!=='consult'||!object(m)||Object.keys(m).some(k=>!['specialty','revision','total'].includes(k))||
    !validSpecialty(m.specialty)||!revision(m.revision)||typeof m.total!=='number'||
    !Number.isSafeInteger(m.total)||m.total<=0||m.total>100_000_000||
    estimate.callOut!==m.total||estimate.base!==m.total||estimate.consult!==true||
    estimate.zoneId!=='phone'||estimate.km!==0||estimate.roadKm!==0||estimate.road!==0||
    estimate.hour!==null||estimate.night!==false||estimate.group!==false)return {kind:'invalid'};
  return {kind:'specialized',specialty:m.specialty,revision:m.revision,total:m.total};
}

export function remotePreferenceMatches(extras:unknown,roles:unknown,specialty:ConsultSpecialty):boolean {
  if(!Array.isArray(roles)||!roles.includes('master')||!object(extras))return false;
  const p=extras.remoteConsultation;
  if(!object(p)||Object.keys(p).some(k=>!['revision','enabled','specialties'].includes(k))||
    !revision(p.revision)||p.enabled!==true||!Array.isArray(p.specialties)||
    p.specialties.length>consultSpecialties.length||!p.specialties.every(validSpecialty)||
    new Set(p.specialties).size!==p.specialties.length)return false;
  return p.specialties.includes(specialty);
}
