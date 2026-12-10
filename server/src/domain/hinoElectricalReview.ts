// Editor-only view of existing observations. No vehicle-fitment, routing or service-limit authority.
import {createHash} from 'node:crypto';
type Row=Readonly<Record<string,unknown>>;
type Category='electrical'|'mechanical'|'monitor-context'|'network-topology'|'network-pattern'|'unresolved-measurement';
const candidate=(n:string)=>'server/data/dtc-candidates/hino-'+n+'-20261207.json';
const research=(n:number)=>'mini-diagnostic/docs/research-data/hino-truck-r'+n+'-20261207.json';
const a09=candidate('a09c-2008'),j08=candidate('j08e-denso-gap'),r7=research(7),r3=research(3);
export const HINO_ELECTRICAL_REVIEW_FILES=Object.freeze([a09,j08,r7,r3]);
const A09_SCOPE='A09C workshop manual, November 2008 edition; exact ECU part number unresolved';
const J08_SCOPE='US Hino 238/258/268/338 MY2013–2014; SB-14-029 P2214';
export const J05_NETWORK_SCOPE='S7-LXJE03C-1 J05E CAN topology';
export const J08_HELD_SCOPE='JP300021606010xx J08E chapter 16; exact identity unresolved';
const mechanical=new Set(['a09c-compression','a09c-valve-clearance-intake','a09c-valve-clearance-exhaust','a09c-radiator-test-limit']);
const monitors=new Set(['a09c-egr-coolant-overheat','a09c-oil-pressure-switch']);
const heldNetwork=new Set(['U010A','U010C']);
function obj(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid Hino electrical review object');return v as Row;}
function str(v:unknown,label:string):string{if(typeof v!=='string'||!v.trim()||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid Hino electrical review '+label);return v;}
function rows(v:unknown):Row[]{if(!Array.isArray(v))throw Error('Missing Hino electrical review rows');return v.map(obj);}
function url(v:unknown):string{const s=str(v,'source'),u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)throw Error('Invalid Hino review URL');return s;}
function codes(v:unknown):string[]{if(!Array.isArray(v))throw Error('Invalid review code list');const list=v.map(c=>str(c,'code'));if(list.some(c=>!/^[PCBU][0-9A-F]{4}$/.test(c))||new Set(list).size!==list.length)throw Error('Invalid or duplicate review code');return list;}
const norm=(s:string)=>s.trim().toUpperCase();
export type HinoElectricalReview={id:string;file:string;section:string;rowIndex:number;category:Category;scope:string;ecu:string|null;component:string;sourceUrl:string;sourceLocator:string;codes:readonly string[];heldCodes:readonly string[];reviewStatus:'candidate'|'held';holdReason:string|null;observation:Row;audience:'internal-editorial';publicationReady:false;fitmentVerified:false;pinoutVerified:false;serviceLimit:false;routeAuthority:false};
export function buildHinoElectricalReview(files:ReadonlyMap<string,string>):HinoElectricalReview[]{
 const docs=new Map<string,Row>();for(const file of HINO_ELECTRICAL_REVIEW_FILES){const raw=files.get(file);if(raw===undefined)throw Error('Missing Hino electrical review source: '+file);const d=obj(JSON.parse(raw));if(d.schema!==(file===r7?'traksos-research-hino-r7':file===r3?'traksos-research-hino-r3':1))throw Error('Unexpected Hino electrical review schema');if((file===r7||file===r3)&&d.status!=='research_only_not_importable')throw Error('Unexpected research status');docs.set(file,d);}
 const out:HinoElectricalReview[]=[];
 function add(file:string,section:string,rowIndex:number,category:Category,scope:string,ecu:string|null,component:string,row:Row,sourceUrl:string,list:string[],holdReason:string|null,heldCodes:string[]=[]){
  out.push({id:createHash('sha256').update(JSON.stringify([file,section,rowIndex])).digest('hex'),file,section,rowIndex,category,scope,ecu,component,sourceUrl,sourceLocator:str(row.locator,'locator'),codes:list,heldCodes,reviewStatus:holdReason?'held':'candidate',holdReason,observation:row,audience:'internal-editorial',publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false,routeAuthority:false});
 }
 for(const file of [a09,j08]){
  const seen=new Set<string>();
  for(const [i,row] of rows(docs.get(file)!.measurement_observations).entries()){
   const id=str(row.id,'id');if(seen.has(id))throw Error('Duplicate measurement id');seen.add(id);
   const scope=str(row.variant,'variant'),ecu=str(row.ecu,'ECU');
   if(scope!==(file===a09?A09_SCOPE:J08_SCOPE))throw Error('Unexpected measurement scope');
   if(file===a09?!['A09C ENGINE CONTROL','A09C VEHICLE CONTROL'].includes(ecu):ecu!=='ENGINE CONTROL J08E')throw Error('Unexpected measurement ECU');
   if(row.evidence!==(file===a09?'candidate_html_transcription':'candidate_visual_source'))throw Error('Unexpected measurement evidence');
   str(row.signal,'signal');str(row.unit,'unit');str(row.reference,'reference');
   const category=mechanical.has(id)?'mechanical':monitors.has(id)?'monitor-context':'electrical';
   add(file,'measurement_observations',i,category,scope,ecu,id,row,url(row.source),codes(row.linked_codes??[row.code]),null);
  }
 }
 const network=docs.get(r7)!,networkSource=url(obj(obj(network.sources).N).url);
 for(const section of ['networks','network_patterns'] as const){
  for(const [i,row] of rows(network[section]).entries()){
   if(row.source!=='N'||row.publish!==false)throw Error('Unexpected network source/publication flag');
   if(section==='networks'){
    if(row.bitrate!==250000&&row.bitrate!==500000)throw Error('Unexpected historical network bitrate');
    if(!Array.isArray(row.nodes)||!row.nodes.length)throw Error('Missing historical nodes');row.nodes.forEach(n=>str(n,'node'));
    add(r7,section,i,'network-topology',J05_NETWORK_SCOPE,null,str(row.role,'role'),row,networkSource,[],null);
   }else{
    const list=codes(row.codes),held=list.filter(c=>heldNetwork.has(c));const scope=str(row.scope,'network pattern scope');
    add(r7,section,i,'network-pattern',J05_NETWORK_SCOPE,null,scope,row,networkSource,list,held.length?'R7/R8 disagree on EGR/VNT code assignment; whole pattern withheld by default.':null,held);
   }
  }
 }
 const held=docs.get(r3)!,heldSource=url(obj(obj(held.sources).J).url);
 for(const [i,row] of rows(held.spec_candidates).entries()){
  if(row.source!=='J'||row.publish!==false||row.identity_status!=='unresolved_hold')throw Error('Unexpected unresolved measurement status');
  str(row.quantity,'quantity');str(row.conditions,'conditions');
  add(r3,'spec_candidates',i,'unresolved-measurement',J08_HELD_SCOPE,null,str(row.component,'component'),row,heldSource,codes(row.codes),'Exact manual edition, ECU identity, diagrams and/or units unresolved.');
 }
 if(new Set(out.map(r=>r.id)).size!==out.length)throw Error('Duplicate Hino electrical review row');
 return out;
}
export function findHinoElectricalReview(index:readonly HinoElectricalReview[],q:{scope:string;ecu?:string;code?:string;category?:Category;includeHeld?:boolean}){
 const scope=norm(str(q.scope,'query scope')),ecu=q.ecu===undefined?null:norm(str(q.ecu,'query ECU')),code=q.code===undefined?null:codes([norm(str(q.code,'query code'))])[0];
 return index.filter(r=>norm(r.scope)===scope&&(q.includeHeld||r.reviewStatus!=='held')&&(ecu===null||(r.ecu!==null&&norm(r.ecu)===ecu))&&(code===null||r.codes.includes(code))&&(q.category===undefined||r.category===q.category));
}
export function summarizeHinoElectricalReview(index:readonly HinoElectricalReview[]){
 const categories:Record<Category,number>={electrical:0,mechanical:0,'monitor-context':0,'network-topology':0,'network-pattern':0,'unresolved-measurement':0};for(const r of index)categories[r.category]++;
 return {observations:index.length,categories,held:index.filter(r=>r.reviewStatus==='held').length,publicationReady:false,fitmentVerified:false,pinoutVerified:false,serviceLimit:false,routeAuthority:false};
}
