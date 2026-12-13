import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const folder=new URL('../server/data/dtc-editorial/',import.meta.url);
const review=JSON.parse(await readFile(new URL('../docs/technical-base/nhtsa-18-locator-review-20261213.json',import.meta.url),'utf8'));
const assets=['bendix','isuzu'];
const sources=Object.entries(review.sources);
const short=['bendix','v1403','p20ee','u0106','v1602'];
const flags=['exact_archive_table_row','document_context_mention','conditional_cross_mention'];
const fieldNames=['package','make','protocol','ecu','variant'];
const hash=(algorithm,body)=>createHash(algorithm).update(body).digest('hex');
const escapeRegExp=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

assert.equal(review.publish,false);
assert.equal(review.sourceArtworkReuse,'not_cleared');
assert.equal(review.vehicleApplicability,'not_validated');
assert.equal(sources.length,5);
const blocks=new Map(),unique=new Set(),matchedSources=new Set(),evidenceCounts=new Map();
for(const rec of review.rows){
  assert.match(rec.file,/^[a-z0-9-]+-cards\.json$/);
  let current=blocks.get(rec.file);
  if(!current){
    const bytes=await readFile(new URL(rec.file,folder));
    current={sha:hash('sha1',Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes])),cards:JSON.parse(bytes).cards};
    blocks.set(rec.file,current);
  }
  assert.equal(current.sha,rec.sourceBlob,'Changed input: re-review original row');
  const id=rec.file+'#'+rec.rowIndex;
  assert.ok(!unique.has(id),'Duplicate locator');unique.add(id);
  const old=current.cards[rec.rowIndex];
  assert.ok(old&&Number.isSafeInteger(rec.rowIndex)&&rec.rowIndex>=0);
  assert.deepEqual(rec.scope,fieldNames.map(k=>old[k]));
  assert.ok(!old.editorial.ru.illustrations&&!old.editorial.en.illustrations);
  assert.ok(flags.includes(rec.evidence));
  const document=review.sources[rec.document];
  assert.ok(document&&Number.isSafeInteger(rec.page)&&rec.page>=1&&rec.page<=document.pages);
  assert.equal(new URL(document.url).hostname,'static.nhtsa.gov');
  assert.equal(old.sourceUrl,document.url);
  assert.equal(document.contentReuse,'not_cleared');
  assert.match(document.pdfSha256,/^[a-f0-9]{64}$/);
  if(old.code==='P20C9')assert.equal(rec.evidence,'conditional_cross_mention');
  if(rec.file.startsWith('bendix'))assert.equal(rec.evidence,'exact_archive_table_row');
  matchedSources.add(rec.document);
  evidenceCounts.set(rec.evidence,(evidenceCounts.get(rec.evidence)??0)+1);
}
assert.equal(blocks.size,2);
assert.equal(unique.size,18);
assert.equal(matchedSources.size,sources.length);
assert.deepEqual(flags.map(f=>evidenceCounts.get(f)),[9,8,1]);
assert.equal(review.ambiguityGroups.length,3);
for(const group of review.ambiguityGroups){
  assert.equal(group.resolution,'show_separate_existing_hex_rows');
  const list=group.rowIndices.map(i=>blocks.get(group.file).cards[i]);
  assert.ok(group.rowIndices.every(i=>unique.has(group.file+'#'+i)));
  assert.equal(new Set(list.map(c=>c.code)).size,list.length);
  const alias=group.format==='blink_and_j1587'?/blink ([0-9-]+); J1587 SID (\d+) FMI (\d+)/:/J1587 SID (\d+) FMI (\d+)/;
  const aliases=list.map(c=>alias.exec(c.editorial.sourceLocator)?.slice(1).join(':'));
  assert.ok(aliases.every(x=>x&&x===aliases[0]),'Ambiguity grouping is not a shared alias');
}


for(const asset of assets){
  const svg=await readFile(new URL('../docs/illustrations/nhtsa-'+asset+'-route-20261213.svg',import.meta.url),'utf8');
  assert.match(svg,/^<svg .* viewBox="0 0 360 490"/);
  assert.doesNotMatch(svg,/<script|<image|<foreignObject|\shref=|\sonload=/i);
  assert.match(svg,/Только навигация/);
  assert.match(svg,/не для публикации/);
}
const p=process.argv.indexOf('--pdf-dir');
if(p>=0){
  const where=process.argv[p+1];assert.ok(where,'Missing --pdf-dir path');
  for(const [i,[id,d]] of sources.entries()){
    const candidates=[id,short[i]].map(file=>resolve(where,file+'.pdf'));
    let path,bytes;
    for(const f of candidates){try{bytes=await readFile(f);path=f;break;}catch{}}
    assert.ok(bytes&&path,'Missing original PDF '+id);
    assert.equal(hash('sha256',bytes),d.pdfSha256,'Different edition or response for '+id);
    const pages=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'}).split('\f');
    assert.equal(pages.filter(s=>s.trim()).length,d.pages);
    for(const rec of review.rows.filter(x=>x.document===id)){
      const token=blocks.get(rec.file).cards[rec.rowIndex].code;
      assert.match(pages[rec.page-1],new RegExp('\\b'+escapeRegExp(token)+'\\b','i'),
        'Source locator does not contain existing token: '+rec.file+'#'+rec.rowIndex);
    }
    if(id==='MC-10201880-0001'){
      assert.match(pages[0],/SD-13-47672A/);
      assert.match(pages[59],/SD-13-47671A/);
    }
  }
}
console.log('PASS 18 exact archive locators, 5 documents, 2 annotation-only drawings'+(p>=0?'; PDF hashes/pages verified':''));
