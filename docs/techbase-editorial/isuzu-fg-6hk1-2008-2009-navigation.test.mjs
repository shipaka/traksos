import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const here=(p)=>new URL(p,import.meta.url);
const raw=readFileSync(here('../../mini-diagnostic/docs/research-data/isuzu-fg-6hk1-2008-2009-r9-20261207.json'));
const archive=JSON.parse(raw);
const path=here('isuzu-fg-6hk1-2008-2009-navigation.json');
const groups=[
 ['synchronization','Синхронизация и скорость',['sync','speed','overspeed']],
 ['intake','Впуск и наддув',['airflow','baro','boost','iat','map','throttle']],
 ['fuel','Подача топлива и форсунки',['frp','ft','injector','rail','regulator']],
 ['thermal','Температура и запуск',['ect','glow']],
 ['exhaust','Выпуск и очистка',['dpd','egr','egt','exhaustvalve']],
 ['control','Управление и вспомогательные функции',['brake','idle','pedal','pto']],
 ['electrical','Электрика, ЭБУ и связь',['ecu','immobilizer','lamp','network','power','reference']],
];
const holdScope='MG6HKED-WE-0871:6HK1:F/G:2008-2009';
function build(){
 const byNode=new Map();
 for(const row of archive.code_pointers){
  assert.equal(row.scope,holdScope);assert.equal(row.publish,false);
  assert.match(row.code,/^[PU][0-9A-F]{4}$/);
  assert.match(row.table_page,/^1A-[6-8]$/);
  assert.match(row.section,/^1A-\d+$/);
  assert.ok(Object.hasOwn(archive.triage_cards,row.card));
  if(!byNode.has(row.card))byNode.set(row.card,[]);
  byNode.get(row.card).push({id:row.id,oemCode:row.code,flashValue:row.flash,
   tablePage:row.table_page,section:row.section,review:row.hold?'HOLD_SUBTYPE_OR_VARIANT':'ARCHIVE_LOCATOR_ONLY'});
 }
 const byFlash=new Map();
 for(const row of archive.code_pointers){
  if(!byFlash.has(row.flash))byFlash.set(row.flash,[]);
  byFlash.get(row.flash).push(row.code);
 }
 const nodes=groups.flatMap(g=>g[2]);
 assert.equal(nodes.length,new Set(nodes).size);
 assert.deepEqual([...nodes].sort(),[...byNode.keys()].sort());
 return {documentKind:'EDITORIAL_NAVIGATION_ONLY',publish:false,import:false,
  scope:{manufacturer:'Isuzu',series:'F/G',engine:'6HK1',document:'MG6HKED-WE-0871',documentModelYears:[2008,2009],market:null,vehicleModel:null,ecu:null},
  archive:{path:'mini-diagnostic/docs/research-data/isuzu-fg-6hk1-2008-2009-r9-20261207.json',
   sha256:createHash('sha256').update(raw).digest('hex'),sourceStatus:'SAME_MANUAL_HTML_TRANSCRIPTIONS_ORIGINAL_PAGES_NOT_VERIFIED'},
  systems:groups.map(([id,title,children])=>({id,title,nodes:children.map(key=>({key,codes:byNode.get(key)}))})),
  flashIndex:[...byFlash].sort(([a],[b])=>a-b).map(([flash,codes])=>({flash,codes,review:codes.length>1?'AMBIGUOUS_USE_EXACT_OEM_CODE':'SINGLE_ARCHIVE_MATCH_NOT_APPLICABILITY'})),
  figureLocators:archive.component_locators.map(x=>({id:x.id,node:x.card,section:x.section,review:'CAPTION_ONLY_ORIGINAL_NOT_VERIFIED'})),
  crossEditionWarnings:archive.cross_scope_flash_differences.map(x=>({id:x.id,current:x.current_id,comparison:x.prior_id,review:'DO_NOT_LINK_OR_CONVERT'}))};
}
if(process.argv.includes('--write'))writeFileSync(path,JSON.stringify(build(),null,2)+'\n');
const index=JSON.parse(readFileSync(path,'utf8'));

test('index is an exact projection of all archive identifiers, nodes and locators',()=>{
 assert.deepEqual(index,build());
 const rows=index.systems.flatMap(system=>system.nodes.flatMap(node=>node.codes));
 assert.equal(index.systems.length,7);assert.equal(index.systems.flatMap(s=>s.nodes).length,30);
 assert.equal(rows.length,104);assert.equal(new Set(rows.map(x=>x.id)).size,104);
 assert.equal(rows.filter(x=>x.review==='HOLD_SUBTYPE_OR_VARIANT').length,6);
 assert.ok(rows.every(r=>!Object.hasOwn(r,'procedure')&&!Object.hasOwn(r,'measurement')));
});
test('77 flash values never collapse their 22 multi-code lists',()=>{
 assert.equal(index.flashIndex.length,77);
 const multi=index.flashIndex.filter(x=>x.review==='AMBIGUOUS_USE_EXACT_OEM_CODE');
 assert.equal(multi.length,22);
 assert.deepEqual(multi.map(x=>[x.flash,[...x.codes].sort()]),
  [...archive.flash_collisions].sort((a,b)=>a.flash-b.flash).map(x=>[x.flash,[...x.codes].sort()]));
});
test('22 figure references and both other-edition collisions are explicitly not confirmed',()=>{
 assert.equal(index.figureLocators.length,22);
 assert.ok(index.figureLocators.every(x=>x.review==='CAPTION_ONLY_ORIGINAL_NOT_VERIFIED'));
 assert.equal(index.crossEditionWarnings.length,2);
 assert.ok(index.crossEditionWarnings.every(x=>x.review==='DO_NOT_LINK_OR_CONVERT'));
});
test('no deployment, vehicle fitment or source rights inferred',()=>{
 assert.equal(index.publish,false);assert.equal(index.import,false);
 assert.equal(index.scope.market,null);assert.equal(index.scope.ecu,null);assert.equal(index.scope.vehicleModel,null);
 assert.match(index.archive.sourceStatus,/ORIGINAL_PAGES_NOT_VERIFIED$/);
});
