import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const read=(path)=>readFileSync(fileURLToPath(new URL(path,import.meta.url)),'utf8');
const index=JSON.parse(read('./knorr-td2077-locators-20261211.json'));
const kotlin='../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
const archive=read(kotlin+'KnorrG2Td2077Reference.kt');
const exporter=read(kotlin+'LegacyTrailerReferenceExport.kt');
const server=read('../../server/src/services/miniDisplayResearch.ts');

test('archive coverage keeps exact six-character strings and page mapping',()=>{
  const rows=new Map([...archive.matchAll(/put\("([A-F0-9]{6})",Entry\("([^"]+)","[^"]+",(\d+)\)\)/g)]
    .map((m)=>[m[1],{node:m[2],page:Number(m[3])}]));
  assert.equal(rows.size,104);
  assert.equal(index.rows.length,rows.size);
  assert.equal(new Set(index.rows.map((r)=>r.screenKey)).size,rows.size);
  assert.equal(Object.keys(index.groupLabels).length,7);
  const pageMap=new Map(index.source.pages.map(({printed,pdf})=>[printed,pdf]));
  assert.deepEqual([...pageMap.keys()],[26,27,28,29,30,31,32,33]);
  for(const row of index.rows){
    assert.equal(row.edition,'KNORR_G2_TD2077');
    assert.equal(row.scope,'HOLD_APPLICABILITY');
    assert.match(row.screenKey,/^[A-F0-9]{6}$/);
    assert.deepEqual(rows.get(row.screenKey),{node:row.archiveNode,page:row.printedPage});
    assert.equal(row.pdfPage,row.printedPage+172);
    assert.equal(row.pdfPage,pageMap.get(row.printedPage));
    assert.ok(Object.hasOwn(index.groupLabels,row.group));
    assert.deepEqual(Object.keys(row).sort(),['archiveNode','edition','group','pdfPage','printedPage','scope','screenKey']);
  }
});

test('examples and bulletin overlaps cannot become TD-2077 records',()=>{
  const examples=read(kotlin+'KnorrG2ExampleReference.kt');
  const pressure=read(kotlin+'KnorrG22PressureReference.kt');
  const keys=(s)=>[...s.matchAll(/^        "([A-F0-9]{6})" to /gm)].map((m)=>m[1]).sort();
  assert.deepEqual(index.extraScreenKeys.filter((r)=>r.existingOtherEdition==='KNORR_G2_EXAMPLE').map(r=>r.screenKey).sort(),keys(examples));
  assert.deepEqual(index.extraScreenKeys.filter((r)=>r.existingOtherEdition==='KNORR_G22_PRESSURE').map(r=>r.screenKey).sort(),keys(pressure));
  assert.deepEqual(index.separateBulletin.keys,keys(pressure));
  assert.equal(index.separateBulletin.scope,'BULLETIN_CODE_MEMBERSHIP_ONLY');
  assert.deepEqual(index.extraScreenKeys.filter((r)=>!r.existingOtherEdition).map(r=>r.status),['SOURCE_ONLY_NOT_IMPORTED']);
  assert.ok(index.extraScreenKeys.every((extra)=>!index.rows.some((row)=>row.screenKey===extra.screenKey)));
});

test('three exporter editions are distinct and server target binding is not inferred',()=>{
  for(const [edition,provider] of [['KNORR_G2_TD2077','KnorrG2Td2077Reference'],['KNORR_G2_EXAMPLE','KnorrG2ExampleReference'],['KNORR_G22_PRESSURE','KnorrG22PressureReference']]){
    assert.ok(exporter.includes('lookupRows(DisplayReferenceEdition.'+edition+','+provider+'.exportKeys())'));
    assert.match(server,new RegExp('"'+edition+'"'));
  }
  assert.match(server,/"kb-g22":\s*\[\s*"KNORR_G22_PRESSURE"\s*\]/);
  assert.doesNotMatch(server,/"kb-g22":\s*\[[^\]]*KNORR_G2_TD2077/);
});

test('artifact is held for review and is not a runtime import payload',()=>{
  assert.equal(index.runtimeImportAllowed,false);
  assert.equal(index.documentKind,'EDITORIAL_SOURCE_LOCATORS_ONLY');
  assert.equal(index.kind,undefined);
  assert.equal(index.items,undefined);
  assert.match(index.source.sha256,/^[a-f0-9]{64}$/);
  assert.match(index.separateBulletin.sha256,/^[a-f0-9]{64}$/);
  assert.equal(new URL(index.source.url).hostname,'www.fruehauf.co.jp');
  assert.match(read('../illustrations/knorr-td2077-navigation-20261211.svg'),/Печатная 26–33 · PDF 198–205/);
});
