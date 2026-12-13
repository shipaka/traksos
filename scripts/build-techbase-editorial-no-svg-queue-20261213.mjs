import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';

const directory=new URL('../server/data/dtc-editorial/',import.meta.url);
const saved=new URL('../docs/technical-base/editorial-no-svg-source-queue-20261213.json',import.meta.url);
const scopeFields=['package','make','protocol','ecu','variant'];
const exactSourcePaths={
  'abit.spb.ru':'direct_vendor_pointer',
  'static.nhtsa.gov':'public_archive_pointer',
  'capacitytrucks.com':'partner_host_pointer',
  'www.butlertechnik.com':'partner_host_pointer',
};
const basePublicationState='not_cleared';
const bucketOrder=['identify_exact_edition_or_ecu','review_direct_or_archive_pointer',
  'establish_origin_from_partner_host','locate_original_document'];
const regexAsset = {
  ru:/^(?:illustrations\/([a-z0-9][a-z0-9-]*\.svg) — |([a-z0-9][a-z0-9-]*\.svg): |Авторская карта выбора группы ([a-z0-9][a-z0-9-]*\.svg); )/,
  en:/^(?:illustrations\/([a-z0-9][a-z0-9-]*\.svg) — |([a-z0-9][a-z0-9-]*\.svg): |Original diagnostic index ([a-z0-9][a-z0-9-]*\.svg); )/,
};
const bump=(map,id,n=1)=>map[id]=(map[id]??0)+n;
const blob=buf=>createHash('sha1').update('blob '+buf.length+'\0').update(buf).digest('hex');
const digest=text=>createHash('sha256').update(text).digest('hex');
const ordered=(a,b)=>a<b?-1:a>b?1:0;
const sortedObject=o=>Object.fromEntries(Object.entries(o).sort(([a],[b])=>ordered(a,b)));

function parseAsset(text,locale){
  if(text==null||text==='')return null;
  assert.equal(typeof text,'string','Nonstring illustration reference');
  const hits=text.match(/[a-z0-9][a-z0-9-]*\.svg/gi)??[];
  assert.equal(hits.length,1,'Unknown, nonlocal or ambiguous illustration reference');
  const expected=regexAsset[locale].exec(text)?.slice(1).find(Boolean);
  assert.equal(expected,hits[0],'Unknown, nonlocal or ambiguous illustration reference');
  return expected;
}
function assetFor(card,assets){
  const ru=parseAsset(card.editorial?.ru?.illustrations,'ru'),en=parseAsset(card.editorial?.en?.illustrations,'en');
  assert.equal(ru,en,'Disagreement in bilingual illustration reference');
  assert.ok(ru===null||assets.has(ru),'Missing SVG file');
  return ru;
}
function pointer(card){
  assert.ok(typeof card.sourceUrl==='string'&&typeof card.editorial?.sourceLocator==='string'
    &&card.editorial.sourceLocator.trim(),'Missing source pointer/locator, send record to manual review');
  const url=new URL(card.sourceUrl);
  assert.ok(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&!url.search&&url.pathname!=='/',
    'Unsupported source URL; do not silently change the reference');
  url.hash='';
  const route=Object.hasOwn(exactSourcePaths,url.hostname)?exactSourcePaths[url.hostname]:'unverified_host_pointer';
  return {host:url.hostname,documentKey:digest(url.href),route};
}
function scopeOf(card){
  return scopeFields.map(field=>{
    const value=card[field];assert.ok(typeof value==='string'&&value.trim(),'Missing exact scope field');
    return value;
  });
}
function heldScope(scope){
  return /(?:EXACT ECU UNRESOLVED|SECONDARY_UNKNOWN_REVISION)/.test(scope.at(-1));
}
function bucketFor(scope,path){
  if(heldScope(scope))return 'identify_exact_edition_or_ecu';
  if(path.route==='direct_vendor_pointer'||path.route==='public_archive_pointer')return 'review_direct_or_archive_pointer';
  if(path.route==='partner_host_pointer')return 'establish_origin_from_partner_host';
  return 'locate_original_document';
}

async function build(){
  const files=(await readdir(directory)).filter(x=>x.endsWith('-cards.json')).sort();
  const assets=new Set((await readdir(new URL('illustrations/',directory))).filter(x=>x.endsWith('.svg')));
  const allKeys=new Set(),pending=[],withByScope=new Map(),groups=new Map(),docs=new Set(),scopes=new Set();
  const missingByPack={},byRouting={},byAction={},byMake={},byHost={},inputBlobs={};
  let linkedCount=0,sameScopeRows=0;
  for(const file of files){
    const bytes=await readFile(new URL(file,directory));
    const input=JSON.parse(bytes);assert.equal(input.schema,1);assert.ok(Array.isArray(input.cards));
    const sourceBlob=inputBlobs[file]=blob(bytes);
    for(const [rowIndex,card] of input.cards.entries()){
      const scope=scopeOf(card),scopeKey=JSON.stringify(scope);
      assert.ok(typeof card.code==='string'&&card.code.trim(),'Missing code');
      const key=JSON.stringify([scope,card.code]);assert.ok(!allKeys.has(key),'Duplicate exact card key');
      allKeys.add(key);
      const asset=assetFor(card,assets);
      if(asset){
        linkedCount++;
        const joined=withByScope.get(scopeKey)??new Set();
        joined.add(asset);withByScope.set(scopeKey,joined);
      }else pending.push({file,rowIndex,sourceBlob,scope,scopeKey,source:pointer(card)});
    }
  }
  for(const {file,rowIndex,sourceBlob,scope,scopeKey,source} of pending){
    const action=bucketFor(scope,source);
    const key=JSON.stringify([file,scope,source.documentKey]);
    const g=groups.get(key)??{file,sourceBlob,scope,source,action,
      hasIllustratedNeighborSameExactScope:withByScope.has(scopeKey),rowIndices:[]};
    g.rowIndices.push(rowIndex);groups.set(key,g);
    docs.add(source.documentKey);scopes.add(scopeKey);
    sameScopeRows+=Number(g.hasIllustratedNeighborSameExactScope);
    bump(missingByPack,file);bump(byRouting,source.route);bump(byHost,source.host);bump(byAction,action);bump(byMake,scope[1]);
  }
  return {schema:1,kind:'editorial_source_review_queue_for_unillustrated_cards',publish:false,
    publicationRights:basePublicationState,vehicleApplicability:'not_validated',
    scopeFields,rowIndex:'zero-based original cards[] index',
    documentKey:'SHA-256 of parsed HTTPS URL serialized without fragment; original URL and locator remain in the row',
    inputBlobs,totals:{scannedPacks:files.length,scannedCards:allKeys.size,linkedCards:linkedCount,
      queuedCards:pending.length,queuedPacks:Object.keys(missingByPack).length,queuedScopes:scopes.size,
      sourcePointers:docs.size,reviewGroups:groups.size,sameScopeNeighborRows:sameScopeRows},
    queuedByPack:sortedObject(missingByPack),queuedByHost:sortedObject(byHost),queuedByRouting:sortedObject(byRouting),
    queuedByAction:sortedObject(byAction),queuedByMake:sortedObject(byMake),
    reviewGroups:[...groups.values()].sort((a,b)=>bucketOrder.indexOf(a.action)-bucketOrder.indexOf(b.action)||
      b.rowIndices.length-a.rowIndices.length||ordered(JSON.stringify([a.file,a.scope,a.source.documentKey]),JSON.stringify([b.file,b.scope,b.source.documentKey])))};
}

function regressions(){
  const row=(url,loc='p. 10')=>({sourceUrl:url,editorial:{sourceLocator:loc}});
  assert.equal(pointer(row('https://static.nhtsa.gov/ref#page=1')).documentKey,pointer(row('https://static.nhtsa.gov/ref#page=22')).documentKey);
  assert.notEqual(pointer(row('https://static.nhtsa.gov/ref')).documentKey,pointer(row('https://static.nhtsa.gov/other')).documentKey);
  assert.equal(pointer(row('https://static.nhtsa.gov.example.org/ref')).route,'unverified_host_pointer');
  assert.throws(()=>pointer(row('https://static.nhtsa.gov/ref?token=sample')),/Unsupported/);
  assert.throws(()=>pointer(row('https://a:b@static.nhtsa.gov/ref')),/Unsupported/);
  assert.throws(()=>pointer(row('https://static.nhtsa.gov/ref','')),/Missing/);
  assert.equal(bucketFor(['x','HINO','OEM','x','EXACT ECU UNRESOLVED'],pointer(row('https://static.nhtsa.gov/ref'))),'identify_exact_edition_or_ecu');
  assert.equal(bucketFor(['x','MB','OEM','x','SECONDARY_UNKNOWN_REVISION'],pointer(row('https://static.nhtsa.gov/ref'))),'identify_exact_edition_or_ecu');
  assert.throws(()=>assetFor({editorial:{ru:{illustrations:'qa.svg: archive'}}},new Set(['qa.svg'])),/Disagreement/);
  assert.throws(()=>assetFor({editorial:{ru:{illustrations:'qa.svg: archive'},en:{illustrations:'b.svg: archive'}}},new Set(['qa.svg','b.svg'])),/Disagreement/);
  assert.throws(()=>assetFor({editorial:{ru:{illustrations:'../q.svg: archive'},en:{illustrations:'../q.svg: archive'}}},new Set(['q.svg'])),/Unknown/);
}

const result=await build();
if(process.argv.includes('--verify')){
  regressions();
  assert.deepEqual(result,JSON.parse(await readFile(saved,'utf8')));
  const total=Object.values(result.queuedByAction).reduce((a,b)=>a+b,0);
  assert.equal(total,result.totals.queuedCards);
  assert.equal(result.totals.queuedCards+result.totals.linkedCards,result.totals.scannedCards);
  assert.equal(new Set(result.reviewGroups.flatMap(g=>g.rowIndices.map(i=>g.file+'#'+i))).size,total);
  assert.equal(result.publish,false);
  console.log(JSON.stringify({totals:result.totals,queuedByAction:result.queuedByAction,queuedByRouting:result.queuedByRouting},null,2));
}else console.log(JSON.stringify(result,null,2));
