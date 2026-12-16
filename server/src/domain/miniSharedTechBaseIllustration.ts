import {readFile} from 'node:fs/promises';

const illustrationsUrl=new URL('../../generated/mini-techbase-illustrations.json',import.meta.url);
const blocked=/<(?:script|foreignObject|iframe|style|a)\b|(?:href|src)\s*=|\bon\w+\s*=|url\s*\(/i;
type IllustrationMap=Record<string,readonly string[]>;
export const MINI_ILLUSTRATION_MAX_KEYS=256;
export const MINI_ILLUSTRATION_MAX_BYTES=1_500_000;

export function parseMiniTechBaseIllustrations(raw:string):IllustrationMap{
 if(Buffer.byteLength(raw,'utf8')>MINI_ILLUSTRATION_MAX_BYTES)throw new Error('Illustration manifest exceeds limit');
 const parsed:unknown=JSON.parse(raw);
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).length>MINI_ILLUSTRATION_MAX_KEYS)
  throw new Error('Invalid illustration manifest');
 const safe=Object.create(null) as IllustrationMap;
 for(const [key,panels] of Object.entries(parsed)){
  if(!/^r[1-9][0-9]{0,5}:[a-z0-9][a-z0-9-]{0,95}$/.test(key)||!Array.isArray(panels)||panels.length<1||panels.length>4
     ||panels.some(panel=>typeof panel!=='string'||panel.length>18000||!panel.startsWith('<svg xmlns="http://www.w3.org/2000/svg" ')||!panel.endsWith('</svg>')||blocked.test(panel)))
   throw new Error('Invalid illustration vector');
  safe[key]=panels;
 }
 return safe;
}
let cached:IllustrationMap|undefined;
export async function readMiniTechBaseIllustration(key:string,version:string){
 if(!cached){
  try{cached=parseMiniTechBaseIllustrations(await readFile(illustrationsUrl,'utf8'));}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}
 }
 const exact=version+":"+key;
 return Object.hasOwn(cached,exact)?cached[exact]:null;
}
