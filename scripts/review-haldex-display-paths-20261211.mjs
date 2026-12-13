// Editorial display-key index. No import, firmware, physical parameters, or raw DTC inference.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url),k='mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
const read=(p)=>fs.readFileSync(new URL(p,root),'utf8');
const editions={
 gen1:['HaldexEarlyReference','HALDEX_GEN1_2005','haldex-eb1'],
 gen3:['HaldexGen3DiagReference','HALDEX_GEN3_DIAG','haldex-eb3'],
 diag4:['HaldexEb4DiagReference','HALDEX_EB4_DIAG_EXAMPLE','haldex-eb4'],
 tpms2:['HaldexTpms2Reference','HALDEX_TPMS2',null],
};
const block=(s,a,b)=>{
  assert.ok(s.includes(a),a);const result=s.split(a)[1];assert.ok(result.includes(b),b);return result.split(b)[0];
};
const matches=(s,pattern)=>Array.from(s.matchAll(pattern),v=>v.slice(1));
const source=(code,name='SOURCE')=>{
  const url=code.match(new RegExp('const val '+name+'="([^"]+)"'))?.[1];
  assert.ok(url&&new URL(url).protocol==='https:');return url;
};
function sourceCheck(){
 const exporter=read(k+'LegacyTrailerReferenceExport.kt'),lookup=read(k+'DisplayReferenceLookup.kt');
 const domain=read('server/src/domain/miniReferenceSnapshot.ts'),gaps=read('server/src/services/miniDisplayResearch.ts');
 const matrix=read('mini-diagnostic/docs/trailer-module-coverage-matrix-2026-12-04.tsv').split('\n').map(s=>s.split('\t'));
 for(const [klass,id,target] of Object.values(editions)){
   assert.ok(exporter.includes('lookupRows(DisplayReferenceEdition.'+id+','+klass+'.exportKeys())'));
   assert.ok(lookup.includes('edition==DisplayReferenceEdition.'+id));
   assert.ok(gaps.includes('"'+id+'"'));
   const targetRow=matrix.find(row=>row[0]===target);
   if(target!==null)assert.ok(targetRow?.[3]?.split(';').includes(id)&&targetRow[4]==='not_verified');
   else assert.ok(!matrix.some(row=>row[3]?.split(';').includes(id)));
 }
 for(const format of ['display_reference','display_reference_partial'])assert.ok(domain.includes("'"+format+"'"));
}
function groupGen1(key){
 if(/^S[12][AB] /.test(key))return 'Колёсные датчики';
 if(/^EPRV|^BRK APPLY/.test(key))return 'Модулятор и клапаны';
 if(/^DEMAND|^RESR|^SUSP|^PNEUMATIC|^REV SWITCH/.test(key))return 'Давление и пневматика';
 if(/^PWR|^ECU|^TOWED CAN/.test(key))return 'Питание, ЭБУ и связь';
 if(/^SLAVE/.test(key))return 'Ведомый блок';
 return 'Остальные сигналы и оснащение';
}
export function reviewHaldex(){
 sourceCheck();
 const rows=[];
 const add=(scope,code,locator,group,{aliasOf=null,partial=false,sourceStatus='recorded'}={})=>{
   const [file,edition,target]=editions[scope];
   const url=new URL(locator); assert.equal(url.protocol,'https:');
   assert.ok(code===code.trim()&&code.length&&code.length<=64);
   rows.push({scope,edition,target,code,aliasOf,group,locator,sourceStatus,miniSource:file+'.kt',
     serverFormat:partial?'display_reference_partial':'display_reference',
     readoutOnly:true,hardwareVerified:false,publishable:false});
 };
 const get=(s)=>read(k+editions[s][0]+'.kt');
 const g1=get('gen1');
 for(const [key] of matches(block(g1,'private val rows=mapOf(', 'fun lookup('),/^\s*"([^"]+)" to \(/gm))
   add('gen1',key,source(g1),groupGen1(key),{sourceStatus:'recorded mirror; exact page not mapped'});
 const g3=get('gen3');
 for(const [key,page] of matches(block(g3,'private val rows=mapOf(', 'private const val EN_COPY'),/^\s*"([^"]+)" to Entry\([^\n]+,(110|111)\),?$/gm))
   add('gen3',key,source(g3)+'#page='+page,'Отдельная запись DIAG+');
 const d4=get('diag4');
 for(const [code,label] of matches(block(d4,'private val rows=listOf(', 'private val byCode'),/Entry\("(0x[0-9A-F]{2})","([^"]+)"/g)){
   add('diag4',code,source(d4),'Колёсные датчики DIAG++');
   add('diag4',label,source(d4),'Колёсные датчики DIAG++',{aliasOf:code});
 }
 for(const [alias,key] of matches(block(d4,'private val fullNames=mapOf(', 'init {'),/"([^"]+)" to "(0x[0-9A-F]{2})"/g))
   add('diag4',alias,source(d4),'Колёсные датчики DIAG++',{aliasOf:key});
 for(const [key,line] of matches(block(d4,'private val named=mapOf(', 'fun lookup('),/^ {8}"([^"]+)" to ([^\n]+(?:\n {12}[^\n]+)?)/gm)){
   const page=line.startsWith('electrical(')?'26':line.match(/#page=(\d+)/)?.[1];
   assert.ok(page,'Named locator: '+key);
   add('diag4',key,source(d4,'GUIDE')+'#page='+page,'Именованные сообщения DIAG++');
 }
 const tp=get('tpms2');
 assert.ok(tp.includes('if(key=="81F5FF") REPORT_SOURCE else SOURCE,false'));
 for(const [key] of matches(block(tp,'private val rows=mapOf(', 'val count'),/^\s*"([^"]+)" to \(/gm))
   add('tpms2',key,source(tp,key==='81F5FF'?'REPORT_SOURCE':'SOURCE'),'Ограниченные примеры TPMS 2.0',
    {partial:true,sourceStatus:'visual verification pending in Mini'});
 const index=new Map();
 for(const r of rows){const key=r.scope+'|'+r.code;assert.ok(!index.has(key),key);index.set(key,r);}
 for(const r of rows.filter(r=>r.aliasOf))assert.ok(index.has(r.scope+'|'+r.aliasOf),r.code);
 return {rows,publishable:false};
}
export function exactKey(index,scope,code){
 if(!Object.hasOwn(editions,scope)||typeof code!=='string')return null;
 return index.rows.find(r=>r.scope===scope&&r.code===code)??null;
}
export function summarize(index){
 return Object.fromEntries(Object.keys(editions).map(s=>{
   const r=index.rows.filter(row=>row.scope===s);
   return [s,{keys:r.length,direct:r.filter(x=>!x.aliasOf).length,aliases:r.filter(x=>x.aliasOf).length,
      partial:r.filter(x=>x.serverFormat==='display_reference_partial').length,uniqueSources:new Set(r.map(x=>x.locator)).size}];
 }));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const index=reviewHaldex(),args=process.argv.slice(2);
 const result=args[0]==='--json'?index:args[0]==='--find'?exactKey(index,args[1],args[2]):summarize(index);
 console.log(JSON.stringify(result,null,2));
}
