// Exact editorial card references. No import, publishing, route or code translation.
import assert from 'node:assert/strict';
import {readFile,writeFile,access} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const data=new URL('server/data/dtc-editorial/',root);
const output=new URL('docs/editorial/iveco-ibc2-ibc3-lookup-20261210.json',root);
const families={IBC2:{count:63,pages:[2,3],illustration:'iveco-ibc2-turn-monitor.svg'},IBC3:{count:85,pages:[3,4],illustration:'iveco-ibc3-network-monitor.svg'}};
const familyCards={},byHex={},byPair={};
const source='https://device.report/m/5dfa7dc066df9925437400d8b18cacd33155cbcb9b62a865ac9dd8683be31b1e.pdf';
for(const [variant,config] of Object.entries(families)){
  const file='iveco-la-'+variant.toLowerCase()+'-cards.json';
  const raw=JSON.parse(await readFile(new URL(file,data),'utf8'));
  const illustration='illustrations/'+config.illustration;
  await access(new URL(illustration,data));
  assert.equal(raw.schema,1);assert.equal(raw.cards.length,config.count);
  const seen=new Set();
  familyCards[variant]=raw.cards.map((c,i)=>{
    assert.equal(c.protocol,'OEM');assert.equal(c.make,'IVECO');assert.equal(c.ecu,'BC '+variant);
    assert.equal(c.variant,'LA ET-TN-440-24V32 / '+variant+' / HEX + FMI DEC');
    const match=/^HEX ([0-9A-F]+) FMI (\d{1,2})$/.exec(c.code);assert.ok(match,c.code);
    const [,hex,fmiPrinted]=match, fmiDecimal=Number(fmiPrinted),pair=hex+'/'+fmiDecimal;
    assert.ok(fmiDecimal<=31);assert.ok(!seen.has(pair),variant+' '+pair);seen.add(pair);
    assert.equal(new URL(c.sourceUrl).href.split('#')[0],source);
    const page=Number(/^#page=(\d+)$/.exec(new URL(c.sourceUrl).hash)?.[1]);
    assert.ok(config.pages.includes(page));assert.match(c.editorial.sourceLocator,new RegExp('p\\.'+page+';'));
    const ru=c.editorial.ru,en=c.editorial.en;
    assert.equal(Boolean(ru.illustrations),Boolean(en.illustrations));
    if(ru.illustrations){assert.ok(ru.illustrations.startsWith(illustration));assert.ok(en.illustrations.startsWith(illustration));}
    for(const lang of [ru,en]){assert.equal(lang.location,null);assert.equal(lang.measurements,null);assert.equal(lang.wiring,null);}
    const ref={variant,pointer:'/cards/'+i,sourcePage:page};
    (byHex[hex]??=[]).push({...ref,fmiDecimal});
    (byPair[pair]??=[]).push(ref);
    return {hex,fmiDecimal,fmiPrinted,pointer:ref.pointer,sourcePage:page,illustration:ru.illustrations?illustration:null};
  });
  config.file=file;
}
const both=arr=>new Set(arr.map(x=>x.variant)).size>1;
const chooseVariant=Object.entries(byPair).filter(([,v])=>both(v)).sort(([a],[b])=>a.localeCompare(b)).map(([key,refs])=>({key,refs}));
const sharedHex=Object.entries(byHex).filter(([,v])=>both(v)).sort(([a],[b])=>a.localeCompare(b)).map(([hex,rows])=>({hex,rows}));
const linked=Object.values(familyCards).flat().filter(x=>x.illustration).length;
assert.equal(Object.keys(byPair).length,145);assert.equal(Object.keys(byHex).length,95);
assert.equal(chooseVariant.length,3);assert.equal(sharedHex.length,8);assert.equal(linked,16);
assert.deepEqual(chooseVariant.map(x=>x.key),['22101/12','22120/0','22120/1']);
assert.equal(byPair['22101/18'],undefined,'FMI 12 is decimal, not 0x12');
assert.equal(byPair['22103/4']?.every(x=>x.variant==='IBC2'),true);
assert.equal(byPair['22103/14']?.every(x=>x.variant==='IBC3'),true);
const manifest={kind:'editorial_lookup_only_not_runtime',source:{title:'ET-TN-440-24v32',mirror:source,licenseStatus:'unconfirmed',application:'exact-controller-required'},
  policy:{missingVariant:'ask-for-controller; never infer vehicle/year/VIN',missingFmi:'ask-for-decimal-fmi when multiple rows',
    aliasing:'no cross-family, generic J1939, Autocom or Delphi aliases',missingEvidence:'physical location, wire and measurement not verified'},
  counts:{scopedCards:148,uniqueUnscopedHex:95,uniqueUnscopedPairs:145,sharedHex:8,sharedExactPairs:3,existingIllustrationPointers:16},
  families,familyCards,chooseVariant,sharedHex};
const serialized=JSON.stringify(manifest,null,2)+'\n';
if(process.argv.includes('--write'))await writeFile(output,serialized);
else assert.equal(await readFile(output,'utf8'),serialized,'Manifest stale');
console.log('PASS: 148 primary card pointers, 95 HEX identifiers, 145 pairs, 3 exact overlaps (require variant), 16 figure pointers');
