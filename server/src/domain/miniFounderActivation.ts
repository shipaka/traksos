import {createHash,timingSafeEqual} from 'node:crypto';
import {parseMiniFounderPhones,type MiniFounderSlot} from './miniFounderEligibility.ts';
const codePattern=/^[A-Z2-7]{20}$/;
const hex=/^[a-f0-9]{64}$/;
export function founderCodeDigest(phone:string,code:string):string{
  return createHash('sha256').update('TRAKSOS-MINI-FOUNDER-V1\n'+phone+'\n'+code).digest('hex');
}
export function normalizeFounderCode(raw:string):string|null{
  const c=raw.replace(/-/g,'').trim().toUpperCase();
  return codePattern.test(c)?c:null;
}
export type FounderConfig={slot:MiniFounderSlot;phone:string;digest:string};
export function founderActivationConfig(env:NodeJS.ProcessEnv):readonly FounderConfig[]{
  if(env.MINI_FOUNDER_ACTIVATION_ENABLED!=='true')return [];
  const phones=parseMiniFounderPhones(env.MINI_FOUNDER_PHONES);
  const digests=(env.MINI_FOUNDER_CODE_SHA256??'').split(',').map(s=>s.trim());
  if(phones.length!==3||digests.length!==3||digests.some(s=>!hex.test(s))||new Set(digests).size!==3)
    throw Error('Founder activation configuration invalid');
  return phones.map((phone,i)=>({slot:(i+1) as MiniFounderSlot,phone,digest:digests[i]}));
}
export function matchFounderCredential(entries:readonly FounderConfig[],phone:string,raw:string):FounderConfig|null{
  const code=normalizeFounderCode(raw);
  if(!code||entries.length!==3)return null;
  const candidate=Buffer.from(founderCodeDigest(phone,code),'hex');
  let result:FounderConfig|null=null;
  for(const entry of entries){
    const same=timingSafeEqual(candidate,Buffer.from(entry.digest,'hex'));
    if(same&&entry.phone===phone)result=entry;
  }
  return result;
}
