// Editorial crosswalk only. No network, database write, catalog activation or APK output.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const root=new URL('../',import.meta.url);
const kotlin='mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
const r3Groups={
  '1':'Входы, органы управления и скорость','2':'Сигналы двигателя и реле',
  '3':'Баланс цилиндров, питание и пуск','5':'Группы форсунок',
  '6':'Синхронизация, стартер и диагностика','7':'Органы управления и индикация',
  '8':'Топливо, воздух и температура','9':'Связь, питание и ЭБУ',
};
const families={
  r3:{archive:'iveco-eurocargo-edc7-sw33-r3.json',editorial:'iveco-eurocargo-edc7-cards.json',
    mini:'IvecoWorkshopR3.kt',namespace:'OEM_BLINK',model:'EuroCargo Tector',ecu:'EDC7',
    variant:'EuroCargo Tector / MR14 2002-05-31 / SW 3.3_1 blink',pages:[38,39,40],
    valid:/^[1-9]\.[1-9]$/},
  r4:{archive:'iveco-edc7uc31-la-r4.json',editorial:'iveco-edc7uc31-cards.json',
    mini:'IvecoWorkshopR4.kt',namespace:'OEM_HEX_FMI_DEC',model:null,ecu:'EDC7UC31',
    variant:'LA ET-TN-440-24v32 / HEX + FMI DEC',pages:[6,7,8],
    valid:/^HEX [0-9A-F]{5} FMI [0-9]{2}$/},
};
const read=p=>readFileSync(new URL(p,root),'utf8');
const json=p=>JSON.parse(read(p));
const key=(row)=>[row.protocol,row.make,row.ecu,row.variant.toUpperCase(),row.code].join('|');
function unique(array,by){
  const map=new Map();
  for(const row of array){
    const id=by(row);assert.ok(!map.has(id),'Duplicate identity: '+id);map.set(id,row);
  }
  return map;
}
function miniRows(id,family){
  const codeLines=read(kotlin+family.mini).split(/\r?\n/).filter(line=>/^\s+Card\("/.test(line));
  return unique(codeLines.map(line=>{
    // Source declaration is a list of JSON-compatible strings and a decimal page.
    const entry=JSON.parse('['+line.trim().slice(5).replace(/\),?$/,'')+']');
    const [code,label,condition,kind]=entry;
    const page=entry.at(-1);
    assert.equal(entry.length,id==='r3'?4:5);
    assert.ok(family.valid.test(code)&&family.pages.includes(page));
    return {code,description:id==='r3'?label:label+': '+condition,page,
      group:id==='r3'?r3Groups[code.split('.')[0]]:kind};
  }),row=>row.code);
}
function detailPointers(){
  const src=read(kotlin+families.r3.mini);
  const matches=[...src.matchAll(/^\s*"([1-9]\.[1-9])" to Detail\([^\n]+,(\d+)\),?$/gm)];
  return unique(matches.map(([,code,page])=>({code,page:Number(page)})),row=>row.code);
}
const present=(x)=>typeof x==='string'&&x.trim()!=='';
function crosswalk(id){
  const f=families[id],a=json('server/data/dtc-candidates/'+f.archive).records;
  const c=json('server/data/dtc-editorial/'+f.editorial).cards;
  const editorial=unique(c,key),mini=miniRows(id,f),details=id==='r3'?detailPointers():new Map();
  const sourceBase=read(kotlin+f.mini).match(/private const val source="([^"]+)"/)?.[1];
  assert.ok(sourceBase);
  const source=unique(a,key);
  assert.equal(source.size,editorial.size);
  assert.equal(source.size,mini.size);
  for(const code of details.keys())assert.ok(mini.has(code),'Detail without Mini identity');
  return [...source].map(([identity,s])=>{
    const card=editorial.get(identity),app=mini.get(s.code);
    assert.ok(card&&app,identity);
    assert.equal(s.variant,f.variant);assert.equal(s.make,'IVECO');assert.equal(s.ecu,f.ecu);
    assert.equal(s.protocol,'OEM');assert.equal(s.evidence,'candidate');
    assert.equal(s.description,card.expectedDescription);assert.equal(s.description,app.description);
    assert.equal(s.source,card.sourceUrl);assert.equal(s.locator,card.editorial.sourceLocator);
    assert.equal(s.source,sourceBase+'#page='+app.page);
    assert.equal(card.package,f.archive);assert.ok(app.group);
    assert.ok(present(card.titleRu)&&present(card.titleEn));
    const missing=['location','measurements','wiring','illustrations'].filter(name=>
      !present(card.editorial.ru?.[name])||!present(card.editorial.en?.[name]));
    const illustration=missing.includes('illustrations')?null:
      card.editorial.ru.illustrations.match(/^illustrations\/[\w-]+\.svg/)?.[0];
    if(illustration)assert.ok(existsSync(new URL('server/data/dtc-editorial/'+illustration,root)));
    const detailPage=details.get(s.code)?.page??null;
    return {family:id,model:f.model,ecu:f.ecu,namespace:f.namespace,code:s.code,
      group:app.group,source:s.source,page:app.page,editorial:f.editorial,mini:f.mini,
      miniDetailPointer:detailPage===null?null:sourceBase+'#page='+detailPage,
      existingIllustration:illustration??null,missingBilingual:missing,
      vehicleFitmentVerified:false,publishable:false};
  });
}
export function reviewIvecoEdc7(){
  return {r3:crosswalk('r3'),r4:crosswalk('r4'),publishable:false};
}
export function exactLookup(result,family,code){
  if(!Object.hasOwn(families,family)||typeof code!=='string'||!families[family].valid.test(code))return null;
  return result[family]?.find(row=>row.code===code)??null;
}
export function summarize(rows){
  const groups={};for(const row of rows)groups[row.group]=(groups[row.group]??0)+1;
  return {exactArchiveMatches:rows.length,groups,detailPointers:rows.filter(r=>r.miniDetailPointer).length,
    existingIllustrationLinks:rows.filter(r=>r.existingIllustration).length,
    missingBilingual:Object.fromEntries(['location','measurements','wiring','illustrations'].map(k=>
      [k,rows.filter(r=>r.missingBilingual.includes(k)).length])),publishable:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const index=reviewIvecoEdc7();
  const args=process.argv.slice(2);
  if(args.length===0)console.log(JSON.stringify({r3:summarize(index.r3),r4:summarize(index.r4),publishable:false},null,2));
  else if(args.length===1&&args[0]==='--json')console.log(JSON.stringify(index,null,2));
  else if(args.length===3&&args[0]==='--find')console.log(JSON.stringify(exactLookup(index,args[1],args[2]),null,2));
  else throw new Error('Usage: [--json | --find <r3|r4> <exact code>]');
}
