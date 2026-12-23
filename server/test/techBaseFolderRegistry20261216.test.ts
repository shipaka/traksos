import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {techBaseDirectoryForRoles} from '../src/domain/techbase.ts';

test('folder tree exists independently of available and allowed cards',()=>{
 const empty=makeTechFolderDirectory([]);
 const live=makeTechFolderDirectory(techBaseDirectoryForRoles(['master'],'master'));
 assert.deepEqual(empty.brands,live.brands);
 assert.deepEqual(empty.systems,live.systems);
 const scania=empty.brands.find(b=>b.id==='scania')!;
 assert.ok(['p','g','r','s','l','r420','p420'].every(id=>scania.series.some(m=>m.id===id)));
 assert.ok(empty.knownBlockLabels.some(b=>b.brand==='scania'&&b.series==='r420'&&b.block==='tcm'&&b.label.includes('GMS')));
 assert.ok(empty.systems.some(s=>s.id==='electric'&&s.blocks.some(b=>b.id==='lighting'&&b.subtypes.some(t=>t.id==='front'))));
 assert.equal(empty.placements.length,0);
 assert.ok(new Set(live.placements.map(p=>p.ref.id)).size>500);
 assert.ok(!empty.placements.some(p=>p.brand==='scania'));
});

test('existing code and diagrams automatically map to their exact declared catalogue folders',()=>{
 const live=makeTechFolderDirectory(techBaseDirectoryForRoles(['master'],'master'));
 const actros=live.placements.filter(p=>p.ref.id==='actros-door-dtc-a16-40f0e3');
 assert.deepEqual(actros.map(p=>[p.brand,p.series,p.system,p.block,p.subtype,p.channel,p.ref.version]),
  [['mercedes','actros-mp4','body','cab','door-a16','codes','r1']]);
 const a17=live.placements.find(p=>p.ref.id==='actros-door-dtc-a17-40f0e3');
 assert.equal(a17?.subtype,'door-a17');
 const maz=live.placements.filter(p=>p.ref.id==='maz-5440-s-battery-pair');
 assert.deepEqual(maz.map(p=>[p.brand,p.series,p.system,p.block]),[
  ['maz','5440c5','electric','battery'],['maz','5440c9','electric','battery']]);
 assert.equal(live.placements.some(p=>p.ref.id==='maz-dch8167-1-can-reference'),false);
 const f19=live.placements.filter(p=>['ford-fline-electrical-wiper-motor','ford-fline-electrical-air-conditioner-control'].includes(p.ref.id));
 assert.deepEqual(f19.map(p=>p.subtype).sort(),['main','small']);
 assert.equal(new Set(live.placements.map(p=>JSON.stringify([p.brand,p.series,p.system,p.block,p.subtype,p.channel,p.ref]))).size,live.placements.length);
});

test('Volvo FH4 exact aliases and source-specific groups place all existing r1 cards without reaching FH or FH3',()=>{
 const docs=techBaseDirectoryForRoles(['master'],'master');
 const originals=docs.filter(d=>d.id.startsWith('volvo-fh4-')&&'illustratedRef' in d&&d.illustratedRef?.version==='r1');
 const placements=makeTechFolderDirectory(docs).placements;
 const volvo=placements.filter(p=>originals.some(d=>d.id===p.ref.id));
 assert.ok(originals.length>=81);
 assert.deepEqual(volvo.map(p=>p.ref.id).sort(),originals.map(d=>d.id).sort());
 assert.ok(volvo.every(p=>p.brand==='volvo'&&p.series==='fh4'&&p.ref.version==='r1'));
 for(const [suffix,system,block,subtype] of [
  ['cab-io-ip-a156','network','sid','general'],
  ['cab-io-ip-h02','electric','acoustic','general'],
  ['body-lights-ne-nf-k31','electric','lighting','work-lights'],
  ['body-lights-ne-nf-f11','electric','lighting','warning-lights'],
 ]){
  const found=volvo.find(p=>p.ref.id==='volvo-fh4-'+suffix);
  assert.deepEqual(found&&[found.system,found.block,found.subtype,found.channel],[system,block,subtype,'diagrams']);
 }
 const did=docs.find(d=>d.id==='volvo-fh4-cab-io-ip-a156')!;
 for(const wrong of ['FH','FH3','FH Electric','FH Aero'])assert.deepEqual(placeTechFolderEntry({...did,models:[wrong]}),[]);
 assert.deepEqual(placeTechFolderEntry({...did,vehicleMake:'Ford Trucks'}),[]);
});

test('new editorial record fills only a registered slot; wrong make, model, component or unknown slot never leaks into it',()=>{
 const raw={
  id:'scania-new-test-r420-diagram',kind:'truck',vehicleMake:'Scania',models:['R420'],type:'wiring',
  system:'Трансмиссия',applicability:'model',illustratedRef:{id:'scania-new-test-r420-diagram',version:'r1'},
  catalogFolder:{brand:'scania',series:'r420',system:'transmission',block:'tcm',subtype:'controllers'}
 } as const;
 assert.deepEqual(placeTechFolderEntry(raw).map(p=>[p.series,p.channel]),[['r420','diagrams']]);
 for(const x of [{...raw,models:['R']},{...raw,vehicleMake:'Volvo'},{...raw,kind:'component' as const},
  {...raw,catalogFolder:{...raw.catalogFolder,block:'wrong'}},{...raw,illustratedRef:{...raw.illustratedRef,version:'draft'}}])
  assert.deepEqual(placeTechFolderEntry(x),[]);
});

test('structure route returns only permitted placements and no source URLs or full materials',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79997623301','client'),master=await t.login('+79997623302','master');
  const route='/api/techbase/structure?audience=';
  assert.equal((await t.api('GET',route+'master')).status,401);
  assert.equal((await t.api('GET',route+'master',undefined,owner.token)).status,403);
  const a=await t.api('GET',route+'master',undefined,master.token);
  const b=await t.api('GET',route+'driver',undefined,owner.token);
  assert.equal(a.status,200);assert.equal(b.status,200);
  assert.deepEqual(a.body.brands,b.body.brands);
  assert.ok(a.body.placements.some((p:any)=>p.ref.id==='actros-door-dtc-a16-40f0e3'));
  const volvo=a.body.placements.filter((p:any)=>p.brand==='volvo'&&p.series==='fh4'&&p.ref.id.startsWith('volvo-fh4-'));
  const expected=techBaseDirectoryForRoles(['master'],'master').filter(d=>d.id.startsWith('volvo-fh4-')&&'illustratedRef' in d&&d.illustratedRef);
  assert.ok(expected.length>=81);
  assert.deepEqual(volvo.map((p:any)=>p.ref.id).sort(),expected.map(d=>d.id).sort());
  assert.ok(!b.body.placements.some((p:any)=>p.ref.id.startsWith('volvo-fh4-')));
  for(const id of ['volvo-fh4-cab-io-ip-a156','volvo-fh4-cab-io-ip-h02','volvo-fh4-body-lights-ne-nf-k31','volvo-fh4-body-lights-ne-nf-f11']){
   assert.equal((await t.api('GET','/api/techbase/materials/'+id+'/r1?audience=master',undefined,master.token)).status,200);
   assert.equal((await t.api('GET','/api/techbase/materials/'+id+'/r2?audience=master',undefined,master.token)).status,404);
  }
  assert.ok(!b.body.placements.some((p:any)=>p.ref.id==='actros-door-dtc-a16-40f0e3'));
  assert.doesNotMatch(JSON.stringify(a.body),/https?:|illustratedMaterial|source_url/);
  assert.equal((await t.api('GET',route+'master&audience=driver',undefined,master.token)).status,400);
 }finally{await t.close();}
});
