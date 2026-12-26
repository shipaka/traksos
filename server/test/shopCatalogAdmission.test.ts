import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setup,ok,type T} from './helpers.ts';
import {catalogAdmissionReason,catalogQueryContainsVin,type CatalogAdmissionReason,type ShopReferenceText} from '../src/domain/shopCatalogAdmission.ts';
import {parseCatalogCsv} from '../../web/src/catalogCsv.ts';
import {ShopCatalogService} from '../src/services/shopCatalog.ts';

// Generated fixture identifiers only: never copy real customer VINs into tests.
const syntheticVin='TESTA1234A1234567';
const compactVin='TEST A1234A 1234567';
const base={brand:'SYNTHETIC',article:'SYN123456',name:'Truck reference',category:'electric',searchTerms:''};
const examples:[Partial<ShopReferenceText>,CatalogAdmissionReason|null][]=[
  [{article:syntheticVin},'catalog_vin_like'],
  [{article:compactVin},'catalog_vin_like'],
  [{brand:syntheticVin},'catalog_vin_like'],
  [{name:'Fixture '+syntheticVin},'catalog_vin_like'],
  [{searchTerms:syntheticVin},'catalog_vin_like'],
  [{searchTerms:'VIN: '+compactVin},'catalog_vin_like'],
  [{name:'ВИН # '+compactVin},'catalog_vin_like'],
  [{brand:'VIN '+compactVin},'catalog_vin_like'],
  [{article:'VIN: '+compactVin},'catalog_vin_like'],
  [{article:'12345678901234567'},'catalog_vin_like'],
  [{name:'Деталь пассажирского автобуса'},'catalog_nonfreight_scope'],
  [{name:'Деталь для грузовика и автобуса'},'catalog_nonfreight_scope'],
  [{name:'Деталь для МИКРОАВТОБУСА'},'catalog_nonfreight_scope'],
  [{name:'Деталь легкового автомобиля'},'catalog_nonfreight_scope'],
  [{name:'Фонарь легковушки'},'catalog_nonfreight_scope'],
  [{name:'Предохранитель легкового\tавто'},'catalog_nonfreight_scope'],
  [{searchTerms:'Passenger car brake pad'},'catalog_nonfreight_scope'],
  [{name:'Accessory for buses'},'catalog_nonfreight_scope'],
  [{name:'City bus component'},'catalog_nonfreight_scope'],
  [{name:'Bus chassis part'},'catalog_nonfreight_scope'],
  [{name:'Военная техника, деталь'},'catalog_nonfreight_scope'],
  [{name:'Military vehicle component'},'catalog_nonfreight_scope'],
  [{name:'Компонент бронетехники'},'catalog_nonfreight_scope'],
  [{article:'Q1234567890123456'},null], // 17 chars but not VIN alphabet
  [{article:'O1234567890123456'},null],
  [{article:'I1234567890123456'},null],
  [{article:'0000123456789012'},null],
  [{article:'480 102 0600'},null],
  [{article:'B0103-010000ED'},null],
  [{name:'CAN bus gateway'},null],
  [{name:'Brake pad 123456789'},null],
  [{searchTerms:'вин информация отсутствует'},null],
  [{name:'VIN documentation only'},null],
  [{name:'Датчик шины CAN bus'},null],
  [{name:'Passenger seat switch'},null],
  [{name:'Пассажирское сиденье тягача'},null],
  [{name:'Bus bar assembly'},null],
  [{name:'Легковесная рама грузовика'},null],
  [{name:'Колодка\nпередняя'},null],
  [{searchTerms:null},null],
];
const categories={electric:'Электрика',brakes:'Тормоза'};
function csvField(x:unknown){return '"'+String(x??'').replace(/"/g,'""')+'"';}
function csvRow(row:typeof base){return 'brand,article,name,category,searchTerms\n'+
  [row.brand,row.article,row.name,row.category,row.searchTerms].map(csvField).join(',');}
let t:T, admin:{token:string;id:string},client:{token:string;id:string};
before(async()=>{t=await setup();admin=await t.login('+79990000001');client=await t.login('+79991112233');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
});
after(async()=>{await t?.close();});

test('shared TS, real CSV parser and SQL admission predicate agree; preserve truck seats/CAN bus and non-VIN part numbers',async()=>{
  for(const [fields,expected] of examples){
    const row={...base,...fields,searchTerms:fields.searchTerms??base.searchTerms};
    assert.equal(catalogAdmissionReason(row),expected,JSON.stringify(fields));
    const sql=await t.db.one<{admitted:boolean}>('select shop_catalog_reference_admitted($1,$2,$3,$4) as admitted',
        [row.brand,row.article,row.name,row.searchTerms]);
    assert.equal(sql?.admitted,expected===null,JSON.stringify(fields));
    if(expected){
      assert.throws(()=>parseCatalogCsv(csvRow(row),categories),e=>e instanceof Error&&
        e.message.includes('Строка 2:')&&!e.message.includes(syntheticVin));
    }else{
      const parsed=parseCatalogCsv(csvRow(row),categories);
      assert.equal(parsed.length,1,JSON.stringify(fields));
    }
  }
  assert.equal(catalogQueryContainsVin(compactVin),true);
  assert.equal(catalogQueryContainsVin('480 102 0600'),false);
  assert.equal(catalogQueryContainsVin('Brake pad 123456789'),false);
  assert.equal(catalogQueryContainsVin('Brake pad A12345678'),false);
  assert.equal(catalogQueryContainsVin('BRAKE PAD A12345678'),false);
  assert.equal(catalogQueryContainsVin('Brake pad '+syntheticVin),true);
  assert.equal(catalogQueryContainsVin('WDB 12345A67890123'),true);
  assert.equal(catalogQueryContainsVin('123 456 78901234567'),true);
  assert.equal(catalogQueryContainsVin('ВИН: '+compactVin),true);
});

test('real admin preview/import reject incompatible or VIN-like rows atomically without returning private value',async()=>{
  const path='/api/admin/shop/catalog/import';
  const original=await t.db.one<{n:number}>('select count(*)::int n from shop_catalog_entries');
  for(const [fields,expected] of examples.filter(([,e])=>e)){
    const row={...base,...fields};
    for(const dryRun of [true,false]){
      const r=await t.api('POST',path,{sourceNote:'Synthetic admission fixture only',rightsConfirmed:true,dryRun,
        rows:[{...base,article:'SYN987654'},row]},admin.token);
      assert.equal(r.status,400,JSON.stringify(fields));
      assert.ok(!JSON.stringify(r.body).includes(syntheticVin),'do not echo identifier');
    }
  }
  const after=await t.db.one<{n:number}>('select count(*)::int n from shop_catalog_entries');
  assert.deepEqual(after,original,'mixed batch must write neither row');
  const valid={...base,article:'Q1234567890123456',name:'CAN bus passenger seat switch'};
  const r=ok(await t.api('POST',path,{sourceNote:'Synthetic valid reference fixture',rightsConfirmed:true,dryRun:false,rows:[valid]},admin.token));
  assert.equal(r.newRows,1);
  assert.equal(r.published,0);
  const pending=ok(await t.api('GET','/api/admin/shop/catalog?state=pending&q='+valid.article,undefined,admin.token));
  assert.equal(pending.items.length,1);
  assert.equal(ok(await t.api('POST','/api/admin/shop/catalog/'+pending.items[0].id+'/review',{reviewed:true},admin.token)).reviewed,true);
});

test('legacy revoked reference feed emits tombstones, preserves original provenance; SQL constraint and idempotent rerun',async()=>{
  // The setup applies all migrations before serving. Drop this one constraint
  // solely in our disposable synthetic schema to emulate a legacy snapshot;
  // then replay the exact production migration transaction, never production.
  await t.db.exec('alter table shop_catalog_entries drop constraint shop_catalog_reference_review_admission');
  const legacy=[
    {...base,article:syntheticVin,name:'Generated private article fixture'},
    {...base,article:'SYN556677',searchTerms:syntheticVin,name:'Generated private synonym fixture'},
    {...base,article:'SYN667788',name:'Деталь для пассажирского автобуса'},
    {...base,article:'SYN667799',name:'Generated labeled private fixture',searchTerms:'ВИН # '+compactVin},
    {...base,article:'SYN778899',name:'Truck CAN bus passenger seat'},
    {...base,article:'I1234567890123456',name:'Valid 17-character synthetic reference'},
  ];
  const ids:string[]=[];
  for(const row of legacy){
    const created=await t.db.one<{id:string}>(`insert into shop_catalog_entries(brand,article,brand_key,article_key,name,category,search_terms,source_note,
      reviewed,reviewed_by,reviewed_at,updated_by) values ($1,$2,$1,$2,$3,$4,$5,$6,true,$7,now(),$7) returning id`,
      [row.brand,row.article,row.name,row.category,row.searchTerms,'Synthetic legacy provenance preserved',admin.id]);
    assert.ok(created);ids.push(created.id);
  }
  const beforeRows=await t.db.query<any>('select id,brand,article,name,category,search_terms,source_note,reviewed,reviewed_by,reviewed_at,updated_by,updated_at from shop_catalog_entries where id=any($1::uuid[]) order by id',[ids]);
  const manifestBefore=ok(await t.api('GET','/api/shop/catalog/index/manifest',undefined,client.token));
  const snapshotBefore=ok(await t.api('GET','/api/shop/catalog/index/page',undefined,client.token));
  assert.ok(ids.every(id=>snapshotBefore.rows.some((r:any)=>r[0]===id)));
  const sql=readFileSync(new URL('../migrations/zz_20261226_shop_reference_admission.sql',import.meta.url),'utf8');
  const replay=()=>t.db.tx(async q=>{assert.ok(q.exec);await q.exec(sql);});
  await replay();
  const afterRows=await t.db.query<any>('select id,brand,article,name,category,search_terms,source_note,reviewed,reviewed_by,reviewed_at,updated_by,updated_at from shop_catalog_entries where id=any($1::uuid[]) order by id',[ids]);
  assert.equal(afterRows.length,beforeRows.length);
  for(const prior of beforeRows){
    const row=afterRows.find(x=>x.id===prior.id);
    assert.ok(row);
    if(ids.slice(0,4).includes(prior.id)){
      assert.equal(row.reviewed,false);assert.equal(row.reviewed_at,null);assert.equal(row.reviewed_by,null);
      for(const field of ['brand','article','name','category','search_terms','source_note','updated_by'])assert.deepEqual(row[field],prior[field]);
    }else assert.deepEqual(row,prior,'known eligible row must not be changed');
  }
  const current=ok(await t.api('GET','/api/shop/catalog/index/manifest',undefined,client.token));
  assert.equal(current.count,manifestBefore.count-4);
  assert.ok(BigInt(current.revision)>BigInt(manifestBefore.revision));
  const delta=ok(await t.api('GET','/api/shop/catalog/index/changes?after='+manifestBefore.revision,undefined,client.token));
  assert.deepEqual(delta.rows.map((r:any)=>r[1]).sort(),ids.slice(0,4).sort());
  assert.ok(delta.rows.every((r:any)=>r.length===2),'tombstones only; no payload leak');
  const snapshot=ok(await t.api('GET','/api/shop/catalog/index/page',undefined,client.token));
  assert.ok(!snapshot.rows.some((r:any)=>ids.slice(0,4).includes(r[0])));
  assert.ok(ids.slice(4).every(id=>snapshot.rows.some((r:any)=>r[0]===id)));
  const bus=ok(await t.api('GET','/api/shop/catalog/search?q='+encodeURIComponent('автобуса'),undefined,client.token));
  assert.equal(bus.total,0);
  for(const q of [syntheticVin,compactVin]){
    const search=ok(await t.api('GET','/api/shop/catalog/search?q='+encodeURIComponent(q),undefined,client.token));
    assert.deepEqual(search.items,[]);assert.equal(search.total,0);
  }
  const catalog=new ShopCatalogService(t.db,t.app.settings);
  assert.deepEqual(await catalog.reviewedExactArticle(syntheticVin),[]);
  assert.equal((await catalog.reviewedExactArticle('I1234567890123456')).length,1);
  const result=await t.api('POST','/api/admin/shop/catalog/'+ids[0]+'/review',{reviewed:true},admin.token);
  assert.equal(result.status,400);
  await assert.rejects(t.db.query('update shop_catalog_entries set reviewed=true where id=$1',[ids[0]]),
    (e:any)=>e?.code==='23514');
  await replay();
  assert.deepEqual(ok(await t.api('GET','/api/shop/catalog/index/manifest',undefined,client.token)),current,
    'rerun must not add another tombstone or alter valid rows');
});
