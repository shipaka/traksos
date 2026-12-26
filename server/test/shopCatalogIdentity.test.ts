import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setup,ok,type T} from './helpers.ts';
import {referenceCanonicalArticle,referenceDisplayKey,referenceNumberKey,referenceExactQueryNumber} from '../src/domain/shopReferenceIdentity.ts';
import {numberKey} from '../src/services/shopArchive.ts';
import {parseCatalogCsv} from '../../web/src/catalogCsv.ts';
import {ShopCatalogService} from '../src/services/shopCatalog.ts';
import {combineTrakBotPartReferences} from '../src/domain/trakbotPartLookup.ts';

const PATH='/api/admin/shop/catalog';
const sourceNote='Synthetic identity test only; not real products';
const fakeVin='TESTA1234A1234567';
const part=(article:string,brand='SYNTHETIC',name='Fixture reference',category='electric')=>({brand,article,name,category,searchTerms:''});
const batch=(rows:any[],dryRun=false)=>({sourceNote,rightsConfirmed:true,dryRun,rows});
let t:T,admin:{token:string;id:string},client:{token:string;id:string};
before(async()=>{t=await setup();admin=await t.login('+79990000001');client=await t.login('+79991112233');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
});
after(async()=>{await t?.close();});
const submit=(rows:any[],dryRun=false)=>t.api('POST',PATH+'/import',batch(rows,dryRun),admin.token);
const review=(id:string)=>t.api('POST',PATH+'/'+id+'/review',{reviewed:true},admin.token);
async function getRaw(brand:string,article:string){
  const row=await t.db.one<any>('select * from shop_catalog_entries where brand_key=$1 and article_key=$2',
    [referenceDisplayKey(brand),referenceDisplayKey(article)]);
  assert.ok(row,`${brand} ${article}`);return row;
}
async function seed(brand:string,article:string,reviewed:boolean,name='Legacy synthetic reference'){
  const row=await t.db.one<{id:string}>(`insert into shop_catalog_entries(
    brand,article,brand_key,article_key,name,category,search_terms,source_note,
    reviewed,reviewed_by,reviewed_at,updated_by)
    values ($1,$2,$3,$4,$5,'electric',null,$6,$7,case when $7 then $8::uuid else null end,
     case when $7 then now() else null end,$8) returning id`,
    [brand,article,referenceDisplayKey(brand),referenceDisplayKey(article),name,sourceNote,reviewed,admin.id]);
  assert.ok(row);return row.id;
}
const manifest=()=>t.api('GET','/api/shop/catalog/index/manifest',undefined,client.token).then(ok);

test('archive exact separator semantics, SQL stored-key parity and real CSV canonical conflict detection',async()=>{
  for(const display of ['480 102 0600','480.102/0600','480-102_0600','2VP 345 900-011','JS E008.3700',
    'SYN123456','syn-123.456','000123456','123456','Ё-001234','а123_456','A+B0123','Ä-1234','aß-1234','CI-LIVE-ADMIN-01']){
    assert.equal(referenceNumberKey(display),numberKey(display),display);
    const sql=await t.db.one<{n:string}>('select shop_catalog_reference_number($1) n',[referenceDisplayKey(display)]);
    assert.equal(sql?.n,referenceCanonicalArticle(display),display);
  }
  assert.notEqual(referenceCanonicalArticle('000123456'),referenceCanonicalArticle('123456'),'significant zeros');
  assert.equal(referenceExactQueryNumber('480 102 0600'),'4801020600');
  assert.equal(referenceExactQueryNumber('насос'),null);
  const categories={electric:'Электрика',brakes:'Тормоза'};
  const header='brand,article,name,category\n';
  assert.throws(()=>parseCatalogCsv(header+'SYNTHETIC,SYN 123 456,A1,electric\nSYNTHETIC,SYN123456,B1,brakes',categories),/Строка 3: Номер уже есть в другом формате/);
  assert.throws(()=>parseCatalogCsv(header+'SYNTHETIC,SYN123456,A1,electric\nSYNTHETIC,SYN123456,B1,brakes',categories),/повторяется/);
  assert.equal(parseCatalogCsv(header+'SYNTHETIC,SYN 123 456,A1,electric\nOTHER,SYN123456,B1,brakes',categories).length,2);
  assert.equal(parseCatalogCsv(header+'SYNTHETIC,000123456,A1,electric\nSYNTHETIC,123456,B1,electric',categories).length,2);
  assert.throws(()=>parseCatalogCsv(header+'SYNTHETIC,'+fakeVin+',Fixture,electric',categories),/VIN-подобное/);
});

test('actual HTTP: canonical collision rejects new spelling atomically, exact original re-import remains approved, manufacturer separation',async()=>{
  const first=part('SYN 123 456','SYNTHETIC','Fixture electric part');
  const second=part('SYN123456','SYNTHETIC','Fixture brake part','brakes');
  assert.equal(ok(await submit([first],true)).newRows,1);
  assert.equal(ok(await submit([first])).newRows,1);
  const saved=await getRaw(first.brand,first.article);
  assert.equal(ok(await review(saved.id)).reviewed,true);
  const prior=await manifest();
  for(const dryRun of [true,false]){
    const res=await submit([second],dryRun);
    assert.equal(res.status,409);
    assert.equal(res.body.error,'catalog_number_collision');
  }
  const both=await submit([first,second]);
  assert.equal(both.status,400);
  assert.equal(both.body.error,'catalog_number_collision');
  const unrelated=part('SYN999987');
  assert.equal((await submit([unrelated,second])).status,409);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int n from shop_catalog_entries where article=$1',[unrelated.article]))?.n,0);
  const repeat=ok(await submit([first]));
  assert.equal(repeat.newRows,0);assert.equal(repeat.existingRows,1);
  assert.equal((await getRaw(first.brand,first.article)).reviewed,true);
  assert.deepEqual(await manifest(),prior,'exact unchanged re-import emits no tombstone');
  const independent=part('SYN123456','OTHER MANUFACTURER','Fixture independent brake','brakes');
  assert.equal(ok(await submit([independent])).newRows,1);
  const other=await getRaw(independent.brand,independent.article);
  assert.equal(ok(await review(other.id)).reviewed,true);
  const exact=ok(await t.api('GET','/api/shop/catalog/search?q=SYN123456',undefined,client.token));
  const results=exact.items.filter((x:any)=>[saved.id,other.id].includes(x.id));
  assert.deepEqual(results.map((x:any)=>x.article).sort(),[first.article,independent.article].sort());
  assert.equal(new Set(results.map((x:any)=>x.brand)).size,2);
  const scoped=ok(await t.api('GET','/api/shop/catalog/search?q=SYN123456&category=electric',undefined,client.token));
  assert.deepEqual(scoped.items.map((x:any)=>x.id),[saved.id]);
  const ordinary=ok(await t.api('GET','/api/shop/catalog/search?q='+encodeURIComponent('Fixture electric'),undefined,client.token));
  assert.ok(ordinary.items.some((x:any)=>x.id===saved.id));
  // Existing ordinary title query must not disappear due to compact VIN tests.
  const text=part('A12345678','SYNTHETIC','Brake pad');
  assert.equal(ok(await submit([text])).newRows,1);
  assert.equal(ok(await review((await getRaw(text.brand,text.article)).id)).reviewed,true);
  const title=ok(await t.api('GET','/api/shop/catalog/search?q='+encodeURIComponent('Brake pad A12345678'),undefined,client.token));
  assert.ok(title.items.some((x:any)=>x.article===text.article));
  const catalog=new ShopCatalogService(t.db,t.app.settings);
  assert.equal((await catalog.reviewedExactArticle('SYN123456')).length,2);
  assert.equal((await catalog.reviewedExactArticle('SYN-123-456')).length,2);
  assert.deepEqual(await catalog.reviewedExactArticle(fakeVin),[]);
  assert.equal((await submit([part(fakeVin)])).status,400);
  const bot=ok(await t.api('POST','/api/trakbot/parts/lookup',{query:'SYN123456'},client.token));
  assert.equal(bot.status,'match');
  assert.ok(bot.items.some((x:any)=>x.article===first.article&&x.manufacturer===first.brand));
  assert.ok(bot.items.some((x:any)=>x.article===independent.article&&x.manufacturer===independent.brand));
  assert.ok(bot.items.every((x:any)=>x.referenceOnly&&x.make===''&&x.model===''&&
    !('price' in x)&&!('stock' in x)&&!('offer' in x)));
  // Exact reference branch only; formatted article is not added to the
  // ordinary name-path or treated as a confirmed model part.
  const catalogRow={article:first.article,brand:first.brand,name:first.name};
  assert.deepEqual(combineTrakBotPartReferences([], [catalogRow]),[]);
  const ref=combineTrakBotPartReferences([], [catalogRow], 'SYN123456');
  assert.equal(ref.length,1);assert.equal(ref[0]?.referenceOnly,true);
  assert.deepEqual(combineTrakBotPartReferences([], [{...catalogRow,article:'TEST-A1234A-1234567'}],fakeVin),[]);
});

test('concurrent import aliases and legacy pending reviews serialize, direct unique constraint prevents bypass',async()=>{
  const a=part('SYN-900001'),b=part('SYN900001');
  // A positive dry-run cannot reserve the number.
  assert.equal(ok(await submit([a],true)).newRows,1);
  assert.equal(ok(await submit([b],true)).newRows,1);
  const responses=await Promise.all([submit([a]),submit([b])]);
  assert.deepEqual(responses.map(r=>r.status).sort((a,b)=>a-b),[200,409]);
  assert.equal((await t.db.one<{n:number}>(
    "select count(*)::int n from shop_catalog_entries where brand_key='SYNTHETIC' and shop_catalog_reference_number(article_key)='SYN900001'"))?.n,1);
  // Real legacy pending rows with conflicting display formats already existed.
  const ids=[await seed('LEGACY','SYN 901111',false),await seed('LEGACY','SYN901111',false)];
  const reviews=await Promise.all(ids.map(review));
  assert.deepEqual(reviews.map(r=>r.status).sort((a,b)=>a-b),[200,409]);
  const rows=await t.db.query<{id:string;reviewed:boolean}>('select id,reviewed from shop_catalog_entries where id=any($1::uuid[])',[ids]);
  assert.equal(rows.length,2);assert.equal(rows.filter(r=>r.reviewed).length,1);
  const pending=rows.find(r=>!r.reviewed)!;
  await assert.rejects(t.db.query('update shop_catalog_entries set reviewed=true where id=$1',[pending.id]),(e:any)=>e?.code==='23505');
});

test('legacy migration revokes only competing approved rows, preserves IDs/provenance, one approved plus pending and other manufacturers',async()=>{
  await t.db.exec('drop index shop_catalog_entries_one_reviewed_number');
  const specs=[
    ['LEGACY-DUP','SYN 701234',true],['LEGACY-DUP','SYN701234',true],
    ['LEGACY-SINGLE','SYN 702345',true],['LEGACY-SINGLE','SYN702345',false],
    ['LEGACY-BRAND-A','SYN703456',true],['LEGACY-BRAND-B','SYN 703456',true],
    ['LEGACY-ZERO','000123456',true],['LEGACY-ZERO','123456',true],
  ] as const;
  const ids:string[]=[];
  for(const [brand,article,approved] of specs)ids.push(await seed(brand,article,approved));
  const before=await t.db.query<any>('select * from shop_catalog_entries where id=any($1::uuid[]) order by id',[ids]);
  const prior=await manifest();
  const productBefore=await t.db.one<{n:number}>('select count(*)::int n from shop_products');
  const sql=readFileSync(new URL('../migrations/zz_20261226_shop_reference_identity.sql',import.meta.url),'utf8');
  const replay=()=>t.db.tx(async q=>{assert.ok(q.exec);await q.exec(sql);});
  await replay();
  const after=await t.db.query<any>('select * from shop_catalog_entries where id=any($1::uuid[]) order by id',[ids]);
  assert.equal(after.length,before.length);
  for(const original of before){
    const row=after.find(x=>x.id===original.id);
    assert.ok(row);
    if(ids.slice(0,2).includes(row.id)){
      assert.equal(row.reviewed,false);assert.equal(row.reviewed_by,null);assert.equal(row.reviewed_at,null);
      for(const field of ['brand','article','brand_key','article_key','name','category','search_terms','source_note','updated_by','created_at'])
        assert.deepEqual(row[field],original[field],field);
    }else assert.deepEqual(row,original);
  }
  const revised=await manifest();
  assert.equal(revised.count,prior.count-2);
  const delta=ok(await t.api('GET','/api/shop/catalog/index/changes?after='+prior.revision,undefined,client.token));
  assert.deepEqual(delta.rows.map((r:any)=>r[1]).sort(),ids.slice(0,2).sort());
  assert.ok(delta.rows.every((r:any)=>r.length===2),'revocation only; no row replacement');
  assert.deepEqual(await t.db.one<{n:number}>('select count(*)::int n from shop_products'),productBefore);
  assert.equal((await review(ids[3])).status,409);
  // Exact original raw-key re-import on a legacy group must not create another
  // alias or unreview an unchanged selected source.
  const existing=part(specs[2][1],specs[2][0],'Legacy synthetic reference');
  const r=ok(await submit([{...existing,searchTerms:null}]));
  assert.equal(r.newRows,0);assert.equal(r.existingRows,1);
  assert.equal((await getRaw(existing.brand,existing.article)).reviewed,true);
  assert.equal(ok(await review(ids[0])).reviewed,true);
  assert.equal((await review(ids[1])).status,409);
  const service=new ShopCatalogService(t.db,t.app.settings);
  assert.equal((await service.reviewedExactArticle('SYN701234')).length,1);
  assert.equal((await service.reviewedExactArticle('000123456')).filter(x=>x.brand==='LEGACY-ZERO').length,1);
  assert.equal((await service.reviewedExactArticle('123456')).filter(x=>x.brand==='LEGACY-ZERO').length,1);
  const stable=await manifest();
  await replay();assert.deepEqual(await manifest(),stable);
  // Privacy check is still installed and blocks direct invalid review.
  await assert.rejects(seed('LEGACY-PRIVATE',fakeVin,true),(e:any)=>e?.code==='23514');
});
