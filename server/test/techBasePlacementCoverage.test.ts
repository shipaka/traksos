import {test} from 'node:test';
import assert from 'node:assert/strict';
import {techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {folderSelection} from '../../web/src/screens/techFolderCounts.ts';

const masters=techBaseDirectoryForRoles(['master'],'master');
const material=(id:string)=>masters.find(d=>d.id===id)!;
for(const role of ['master','driver'] as const){
 test(role+' · every readable model card and each declared fitment resolve to a unique registered location',()=>{
  const docs=techBaseDirectoryForRoles([role],role);
  const tree=makeTechFolderDirectory(docs);
  const keys=new Set<string>(),placed=new Map<string,Set<string>>();
  for(const p of tree.placements){
   const b=tree.brands.find(b=>b.id===p.brand);
   const block=tree.systems.find(s=>s.id===p.system)?.blocks.find(b=>b.id===p.block);
   assert.ok(b?.series.some(s=>s.id===p.series)&&block?.subtypes.some(v=>v.id===p.subtype),p.ref.id);
   assert.ok(tree.channels.some(c=>c.id===p.channel),p.ref.id);
   const identity=p.ref.id+'/'+p.ref.version;
   const targets=placed.get(identity)??new Set<string>();
   const address=p.brand+'/'+p.series;
   assert.ok(!targets.has(address),'Two addresses for '+identity+' on '+address);
   targets.add(address);placed.set(identity,targets);
  }
  const missing:string[]=[];
  for(const d of docs){
   if(!('illustratedRef' in d)||!d.illustratedRef)continue;
   const identity=d.id+'/'+d.illustratedRef.version;
   assert.ok(!keys.has(d.id),'Duplicate material id '+d.id);
   keys.add(d.id);
   if(d.applicability!=='model'||d.kind==='component'){
    assert.ok(!placed.has(identity),identity);continue;
   }
   const actual=placed.get(identity);
   if(!actual){missing.push(identity+' · '+d.vehicleMake+' · '+d.models.join(', ')+' · '+d.system);continue}
   for(const model of d.models){
    if(!placeTechFolderEntry({...d,models:[model]}).some(p=>actual.has(p.brand+'/'+p.series)))
     missing.push(identity+' · '+model);
   }
   assert.ok(techBaseIllustratedVersionForRoles([role],role,d.id,d.illustratedRef.version),identity);
  }
  assert.deepEqual(missing,[],'Unassigned model cards or variants:\n'+missing.join('\n'));
 });
}

test('exact editions do not spill into broader families or sibling series',()=>{
 const maz=material('maz-5440-s-cabvis-crank');
 assert.deepEqual(placeTechFolderEntry(maz).map(p=>p.series),['5440c5-8580-031','5440c9-570-031']);
 assert.deepEqual(placeTechFolderEntry({...maz,models:['5440С5-8580-999']}),[]);
 const cpc=material('actros-963-cpc-b44-node');
 assert.equal(placeTechFolderEntry(cpc)[0].block,'cpc');
 assert.deepEqual(placeTechFolderEntry({...cpc,models:['Actros MP3']}),[]);
 assert.deepEqual(placeTechFolderEntry({...cpc,vehicleMake:'Volvo',models:['FH4']}),[]);
 const mp3=material('mercedes-actros-mp3-fm');
 assert.deepEqual(placeTechFolderEntry(mp3).map(p=>[p.series,p.subtype]),[['actros-mp3','fm']]);
 assert.deepEqual(placeTechFolderEntry({...mp3,models:['Actros MP4']}),[]);
 assert.deepEqual(placeTechFolderEntry({...mp3,illustratedRef:{id:mp3.id,version:'r2'}}),[]);
 assert.deepEqual(placeTechFolderEntry(material('maz-dch8167-1-can-reference')),[]);
});
test('bad addresses, mismatched versions and dates cannot break unrelated branches',()=>{
 const d=material('actros-963-cpc-b44-node');
 const wrong={...d,catalogFolder:{brand:'mercedes',series:'actros-mp4',system:'body',block:'cab',subtype:'general'}};
 for(const item of [wrong,{...d,illustratedRef:{id:d.id,version:'r2'}},{...d,modelYearFrom:2020,modelYearTo:2010},{...d,modelYearFrom:1800}]){
  assert.deepEqual(placeTechFolderEntry(item),[]);
  assert.deepEqual(makeTechFolderDirectory([d,item,d]).placements,placeTechFolderEntry(d));
 }
});
test('counts and final results use identical access, year and version filters',()=>{
 const card=material('renault-t-cab-light-38507');
 const entries=placeTechFolderEntry(card).map(p=>({...p,yearFrom:2016,yearTo:2019}));
 assert.equal(entries.length,2);
 const kinds=new Map([['renault','truck']]);
 const titles=new Map([[card.id+'/r1',card.title]]);
 const branch=['truck','renault'];
 const count=folderSelection(entries,kinds,titles,branch,null,false);
 assert.equal(count.total,1);
 assert.equal(count.count('t'),1);assert.equal(count.count('t-high'),1);
 assert.equal(folderSelection(entries,kinds,new Map(),branch,null,false).total,0);
 assert.equal(folderSelection(entries,kinds,titles,branch,2015,false).total,0);
 assert.equal(folderSelection(entries,kinds,titles,branch,2019,false).total,1);
 assert.equal(folderSelection(entries,kinds,titles,branch,null,true).total,0);
 const partial=folderSelection(entries.map(e=>({...e,yearTo:undefined})),kinds,titles,branch,2019,false);
 assert.equal(partial.total,0);assert.equal(partial.uncertain,1);
 const p=entries[0],path=[...branch,p.series,p.system,p.block,p.subtype,p.channel];
 assert.deepEqual(folderSelection([...entries,p],kinds,titles,path,2016,false).rows.map(r=>r.title),[card.title]);
});

test('explicit subtype cannot redirect the same code to a different door',()=>{
 const door=material('actros-door-dtc-a16-40f0e3');
 const address={brand:'mercedes',series:'actros-mp4',system:'body',block:'cab',subtype:'door-a17'};
 assert.deepEqual(placeTechFolderEntry({...door,catalogFolder:address}),[]);
 assert.equal(placeTechFolderEntry({...door,catalogFolder:{...address,subtype:'door-a16'}}).length,1);
});
