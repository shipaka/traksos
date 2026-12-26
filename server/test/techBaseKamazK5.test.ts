import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KAMAZ_K5_IDENTIFICATION,KAMAZ_K5_VARIANTS,kamazK5VariantAliases} from '../src/domain/techbaseKamazK5.ts';
import {TECHBASE_CATALOG,techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import {makeTechFolderDirectory,placeTechFolderEntry} from '../src/domain/techBaseFolderRegistry.ts';
import {folderSelection} from '../../web/src/screens/techFolderCounts.ts';
const docs=techBaseDirectoryForRoles(['master'],'master');
const cards=docs.filter(d=>d.id.startsWith('kamaz-k5-ident-'));
const tree=makeTechFolderDirectory(docs);
const records=tree.placements.filter(p=>p.ref.id.startsWith('kamaz-k5-ident-'));
const expected=['54901-70014-ca','54901-70028-ca','54901-70026-ca','54901-70030-ca','54901-70908-ma','54901-70004-ca','54901-70018-ca','54901-70024-ca','54901-70022-ca','54901-70902-ma','54901-70808-ma','54901-70802-ma','54901-70010-aa','54902-764-49','54902-768-49','65659-70008-ca','65659-70010-ca','65659-70018-ca','6595-10792-ca','6595-10992-ca'];
test('exactly 20 distinct source-confirmed chassis, no duplicate IDs, no missing 6595 variant',()=>{
 assert.deepEqual(KAMAZ_K5_VARIANTS.map(v=>v.key),expected);
 assert.equal(new Set(KAMAZ_K5_VARIANTS.map(v=>v.key)).size,20);
 assert.equal(cards.length,20);
 assert.equal(TECHBASE_CATALOG.filter(d=>d.id.startsWith('kamaz-k5-ident-')).length,20);
 assert.ok(!cards.some(d=>d.id.includes('910702')));
 assert.deepEqual(records.map(p=>p.series).sort(),[...expected].sort());
 assert.ok(records.every(p=>p.brand==='kamaz'&&p.system==='maintenance'&&p.block==='general'&&p.subtype==='general'&&p.channel==='checks'));
});
test('exact record opens only its approved version for master, with factual parameters and no source URL/image',()=>{
 for(const d of cards){
  assert.ok('illustratedRef' in d&&d.illustratedRef?.version==='r1');
  assert.equal('illustratedMaterial' in d,false);
  assert.equal('materialParameters' in d,false);
  const x=techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r1')!;
  assert.ok(x);
  assert.equal(x.vehicleMake,'КАМАЗ');
  assert.equal(x.models.length,1);
  assert.equal(x.materialStructure?.coverage.location,'unconfirmed');
  assert.equal(x.materialStructure?.coverage.diagram,'functional');
  assert.equal(x.materialStructure?.coverage.parameters,'confirmed');
  assert.ok((x.materialParameters?.rows.length??0)>=3);
  assert.equal(x.illustratedMaterial?.placementSketch,undefined);
  assert.equal('relatedDtc' in x.illustratedMaterial!,false);
  assert.match(x.illustratedMaterial?.caption??'',/не схема/);
  assert.ok(x.illustratedMaterial?.path.every(s=>s.length>0&&s.length<=38));
  assert.doesNotMatch(JSON.stringify(x),/https?:\/\//i);
  assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',d.id,'r2'),null);
  for(const role of ['driver','client','tow'])assert.equal(techBaseIllustratedVersionForRoles([role],'master',d.id,'r1'),null);
  assert.equal(techBaseIllustratedVersionForRoles(['master'],'driver',d.id,'r1'),null);
 }
 assert.equal(techBaseDirectoryForRoles(['client'],'driver').some(d=>d.id.startsWith('kamaz-k5-ident-')),false);
});
test('exact branch and visual Cyrillic/Latin aliases resolve but family or sibling cannot',()=>{
 const d=cards.find(d=>d.id==='kamaz-k5-ident-54901-70014-ca')!;
 assert.equal(placeTechFolderEntry(d).length,1);
 for(const a of kamazK5VariantAliases(d.models[0]))assert.equal(placeTechFolderEntry({...d,models:[a]}).length,1,a);
 for(const model of ['54901','54901-70004-СА','54902-764-49','54901-0070014-СА','54901-70014'])assert.deepEqual(placeTechFolderEntry({...d,models:[model]}),[]);
 assert.deepEqual(placeTechFolderEntry({...d,vehicleMake:'МАЗ'}),[]);
 assert.deepEqual(placeTechFolderEntry({...d,catalogFolder:{...d.catalogFolder!,series:'54901-70004-ca'}}),[]);
 const refs=new Set(records.map(p=>p.ref.id));
 assert.equal(refs.size,20);
});
test('no fabricated model years; real reader with year filter marks unknown applicability',()=>{
 assert.ok(records.every(r=>r.yearFrom===undefined&&r.yearTo===undefined));
 const kinds=new Map(tree.brands.map(b=>[b.id,b.kind]));
 const titles=new Map(cards.map(d=>[d.id+'/r1',d.title]));
 assert.equal(folderSelection(records,kinds,titles,['truck','kamaz'],null,false).total,20);
 const year=folderSelection(records,kinds,titles,['truck','kamaz'],2024,false);
 assert.equal(year.total,0);
 assert.equal(year.uncertain,20);
 assert.equal(folderSelection(records,kinds,titles,['truck','kamaz','54901'],null,false).total,0);
});
test('gas fuels, model-specific engine power and conflicting 54902 fields stay separate',()=>{
 const get=(s:string)=>KAMAZ_K5_IDENTIFICATION.find(d=>d.id==='kamaz-k5-ident-'+s)!;
 assert.match(get('54901-70908-ma').illustratedMaterial!.notes!.purpose,/СПГ/);
 assert.match(get('54901-70808-ma').illustratedMaterial!.notes!.purpose,/КПГ/);
 assert.match(get('54901-70014-ca').illustratedMaterial!.notes!.purpose,/910\.52-460/);
 assert.equal(get('54901-70014-ca').materialParameters?.rows[0].value,'483');
 assert.equal(get('54901-70010-aa').materialParameters?.rows[0].value,'560');
 for(const id of ['54902-764-49','54902-768-49']){
  const d=get(id);
  assert.equal(d.illustratedMaterial?.path[2],'КПП по табличке');
  assert.match(d.illustratedMaterial!.notes!.signal,/противоречат/);
  assert.match(d.illustratedMaterial!.notes!.signal,/F12JZ22DD/);
  assert.match(d.illustratedMaterial!.notes!.signal,/F12JZ24DD/);
  assert.ok(!d.catalogSearchAliases?.some(a=>a.startsWith('F12JZ')));
 }
 assert.match(get('54901-70004-ca').illustratedMaterial!.notes!.signal,/неполное/);
 assert.equal(get('6595-10792-ca').materialParameters?.rows.some(r=>r.label.includes('ССУ')),false);
});
