import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HINO_RU_MATERIALS,HINO_RU_VARIANTS,HINO_RU_BLOCK_SCOPES} from '../src/domain/techbaseHinoRu.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {folderSelection} from '../../web/src/screens/techFolderCounts.ts';

const expected=[
 'XZU600L-WKMGSW3','XZU640L-WKMGSW3','XZU650L-WKMGSW3','XZU640L-WKTGSW3','XZU650L-WKTGSW3',
 'XZU710L-WKFTTW3','XZU720L-WKFTTW3','XZU720L-ZKFTTW3','XZU730L-WKFTTW3','XZU720L-WKTSSW3','XZU730L-WKTSSW3',
 'GD8JJUA-QHR','GD8JLUA-QHR','GD8JMUA-QHR','GD8JLUG-QHR','GD8JMUG-QHR',
 'GH8JJ7A-XHR','GH8JP7A-XHR','GH8JS7A-XHR','GH8JJ7G-XHR','GH8JP7G-XHR','GH8JS7G-XHR','GH8JP7G-SHR','GH8JS7G-SHR',
];
const docs=techBaseDirectoryForRoles(['master'],'master');
const cards=docs.filter(d=>d.id.startsWith('hino-ru-'));
const tree=makeTechFolderDirectory(docs);
const records=tree.placements.filter(p=>p.ref.id.startsWith('hino-ru-'));
const material=(suffix:string)=>HINO_RU_MATERIALS.find(d=>d.id==='hino-ru-'+suffix)!;

test('24 exact Hino designations, no FM, no duplicate material copies',()=>{
 assert.deepEqual(HINO_RU_VARIANTS.map(v=>v.label),expected);
 assert.equal(new Set(HINO_RU_VARIANTS.map(v=>v.key)).size,24);
 assert.equal(cards.length,26);
 assert.equal(new Set(cards.map(d=>d.id)).size,26);
 assert.equal(TECHBASE_CATALOG.filter(d=>d.id.startsWith('hino-ru-')).length,26);
 assert.ok(cards.every(d=>d.models.length>0&&d.models.every(m=>expected.includes(m))));
 assert.equal(HINO_RU_BLOCK_SCOPES.size,26);
 assert.equal(new Set(records.map(p=>p.series)).size,24);
 const numberOfLinks=HINO_RU_MATERIALS.reduce((n,d)=>n+d.models.length,0);
 assert.equal(records.length,numberOfLinks);
 assert.equal(new Set(records.map(p=>p.series+'/'+p.ref.id)).size,records.length);
 assert.ok(records.every(p=>p.brand==='hino'&&p.channel==='checks'&&p.ref.version==='r1'));
});
test('approved material opens as master only, no unconfirmed source drawing or protocol',()=>{
 for(const card of cards){
  assert.ok('illustratedRef' in card&&card.illustratedRef?.version==='r1');
  assert.equal('illustratedMaterial' in card,false);
  assert.equal('materialParameters' in card,false);
  const x=techBaseIllustratedVersionForRoles(['master'],'master',card.id,'r1')!;
  assert.ok(x);
  assert.equal(x.vehicleMake,'Hino');
  assert.equal(x.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(x.materialStructure?.coverage.diagram,'functional');
  assert.equal(x.materialStructure?.coverage.parameters,x.materialParameters?.rows.length?'confirmed':'unconfirmed');
  assert.equal(x.illustratedMaterial?.placementSketch,undefined);
  assert.match(x.illustratedMaterial!.caption,/Не схема/);
  assert.ok(x.illustratedMaterial?.path.every(s=>s.length>0&&s.length<=38));
  assert.doesNotMatch(JSON.stringify(x),/https?:\/\//i);
  assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',card.id,'r2'),null);
  for(const role of ['driver','client','tow'])assert.equal(techBaseIllustratedVersionForRoles([role],'master',card.id,'r1'),null);
 }
 assert.equal(techBaseDirectoryForRoles(['client'],'driver').some(d=>d.id.startsWith('hino-ru-')),false);
});
test('each exact association maps to its system and source-specific block',()=>{
 const byPrefix={'engine-':['engine','control'],'gearbox-':['transmission','gearbox'],'electric-':['electric','starting'],'brakes-':['brakes','abs-ebs'],'dpf-':['exhaust','dpf'],'scr-':['exhaust','scr'],'fuel-':['engine','fuel'],'suspension-':['suspension','axles']};
 for(const card of cards){
  const suffix=card.id.slice('hino-ru-'.length),prefix=Object.keys(byPrefix).find(p=>suffix.startsWith(p)) as keyof typeof byPrefix;
  const placements=placeTechFolderEntry(card);
  assert.ok(prefix);
  assert.deepEqual(placements.map(p=>p.series).sort(),card.models.map(v=>v.toLowerCase()).sort(),card.id);
  assert.ok(placements.every(p=>p.system===byPrefix[prefix][0]&&p.block===byPrefix[prefix][1]),card.id);
 }
});
test('incorrect sibling, series and explicit address cannot redirect same source block',()=>{
 const x=cards.find(d=>d.id==='hino-ru-engine-n04c-wm')!;
 for(const wrong of ['XZU640L-WKMGSW3','XZU720L-WKTSSW3','300','500','FM1AL7D-SHR'])assert.deepEqual(placeTechFolderEntry({...x,models:[wrong]}),[]);
 assert.deepEqual(placeTechFolderEntry({...x,vehicleMake:'Isuzu'}),[]);
 const wrongAddress={brand:'hino',series:'xzu640l-wkmgsw3',system:'engine',block:'control',subtype:'general'};
 assert.deepEqual(placeTechFolderEntry({...x,models:['XZU640L-WKMGSW3'],catalogFolder:wrongAddress}),[]);
 const wrongBlock={brand:'hino',series:'xzu710l-wkfttw3',system:'transmission',block:'gearbox',subtype:'general'};
 assert.deepEqual(placeTechFolderEntry({...x,catalogFolder:wrongBlock}),[]);
 const shr=cards.find(d=>d.id==='hino-ru-gearbox-9s1110')!;
 assert.deepEqual(placeTechFolderEntry({...shr,models:['GH8JP7G-XHR']}),[]);
});
test('exact year filter does not claim undetermined production years, shared material counted once',()=>{
 assert.ok(records.every(r=>r.yearFrom===undefined&&r.yearTo===undefined));
 const kinds=new Map(tree.brands.map(b=>[b.id,b.kind])),titles=new Map(cards.map(d=>[d.id+'/r1',d.title]));
 assert.equal(folderSelection(records,kinds,titles,['truck','hino'],null,false).total,26);
 const byYear=folderSelection(records,kinds,titles,['truck','hino'],2020,false);
 assert.equal(byYear.total,0);
 assert.equal(byYear.uncertain,26);
 assert.equal(folderSelection(records,kinds,titles,['truck','hino','300'],null,false).total,0);
 assert.equal(folderSelection(records,kinds,titles,['truck','hino','500'],null,false).total,0);
 const route=['truck','hino','xzu720l-zkfttw3','engine','fuel','general','checks'];
 assert.deepEqual(folderSelection(records,kinds,titles,route,null,false).rows.map(r=>r.ref.id),['hino-ru-fuel-100']);
});
test('source conflicts and voltage boundaries do not become false verified parameters',()=>{
 const gd=material('engine-j08e-gd');
 assert.doesNotMatch(JSON.stringify(gd.materialParameters),/мощность/i);
 assert.match(gd.warning,/HOLD мощности/);
 const shr=material('engine-j08e-gh-shr');
 assert.match(shr.warning,/HOLD суффикса/);
 assert.equal(shr.catalogSearchAliases?.some(x=>x==='J08E-WA'||x==='J08E-WB'),false);
 assert.equal(shr.materialParameters?.rows.find(r=>r.unit==='кВт')?.value,'195');
 assert.equal(material('engine-j08e-gh-xhr').materialParameters?.rows.find(r=>r.unit==='кВт')?.value,'206');
 assert.equal(material('engine-n04c-wm').materialParameters?.rows.find(r=>r.unit==='кВт')?.value,'121');
 assert.equal(material('engine-n04c-wl').materialParameters?.rows.find(r=>r.unit==='кВт')?.value,'110');
 for(const suffix of ['electric-xzu6','electric-500-leaf'])assert.equal(material(suffix).materialParameters?.rows.some(r=>r.unit==='В'),false);
 for(const suffix of ['electric-xzu7','electric-500-air'])assert.equal(material(suffix).materialParameters?.rows.find(r=>r.unit==='В')?.value,'24');
 assert.equal(material('fuel-60').models[0],'XZU600L-WKMGSW3');
 assert.equal(material('fuel-100').models.includes('XZU720L-ZKFTTW3'),true);
 assert.equal(material('fuel-150').models.includes('XZU720L-ZKFTTW3'),false);
 assert.equal(material('brakes-300').materialParameters,undefined);
 assert.equal(material('brakes-500').materialParameters,undefined);
});
