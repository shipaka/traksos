#!/usr/bin/env node
// Editorial read-only crosswalk. No runtime, importer or vehicle applicability claims.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const json = path => JSON.parse(read(path));
const base = "server/data/dtc-editorial/";
const archiveName = "fuso-engine-r3-20261206.json";
const archive = json("server/data/dtc-candidates/" + archiveName).records;
const kotlin = read("mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/FusoEngineReference.kt");
const mini = [...kotlin.matchAll(/TruckBulletinCode\(BulletinFamily\.(FUSO_[A-Z0-9_]+),"([^"]+)","([^"]+)","([^"]+)"\)/g)];
const editions = [
 { id:"4M50", variant:"4M50T7/T8 EPA04 AU/NZ / TWDE0926 2009", family:"FUSO_4M50_TWDE0926", file:"fuso-4m50-twde0926-cards.json", count:61,
  groups:{
   intake:"0107 0108 0112 0113 0234 0237 0238",
   coolant:"0117 0118", driver_speed:"0121 0122 0123 0219 0222 0223 0500 0506 0507 0510",
   injection_fuel:"0192 0193 0200 0201 0202 0203 0204 0251 0253 0254 1171 1172 1200 1251 1255 1256",
   synchronization:"0335 0340 1335", start_preheat:"0380 0381 0615 0616 0617",
   emissions_aux:"0403 1460 1462 1463 1630",
   supply_control:"0560 0605 1562 1563 1567 1568 1572 1573 1577 1578 1605 1606 1625" }},
 { id:"4P10", variant:"4P10T2/T4/T6 / SHOP MANUAL JUL 2011", family:"FUSO_4P10_2011_DISPLAY", file:"fuso-4p10-2011-cards.json", count:67,
  groups:{ emissions:"27 2791", driver:"91", lubrication:"100 355", intake:"102", coolant:"110 111",
   injection_fuel:"129 156 174 651 652 653 654 931 1442", supply:"158", synchronization:"190 636",
   start_preheat:"676 677", communication:"2900" }}
];
const restrictions = new Map([
 ["4M50:P0202","OEM цилиндр расходится между разделами"],
 ["4M50:P0203","OEM цилиндр расходится между разделами"],
 ["4M50:P0204","OEM цилиндр расходится между разделами"],
 ["4M50:P0112","Порог разделов не совпадает; порог не показывать"],
 ["4M50:P0113","Порог разделов не совпадает; порог не показывать"],
 ["4P10:100-2","В Mini архивная формулировка «реле»; в редакционной карточке «выключатель»"],
 ["4P10:2900-9","Не наследовать источник сообщения 2900-2"]
]);
const key = x => JSON.stringify([x.protocol,x.make,x.ecu,x.variant,x.code]);
const unique = xs => new Set(xs).size === xs.length;
assert.equal(archive.length,128);
assert.equal(mini.length,128);
assert.ok(unique(archive.map(key)));
assert.ok(unique(mini.map(m => m[1]+":"+m[2])));
const result = [];
for (const e of editions) {
 const rows = archive.filter(x => x.variant === e.variant);
 const cards = json(base+e.file).cards;
 const entries = mini.filter(m => m[1]===e.family);
 assert.equal(rows.length,e.count); assert.equal(cards.length,e.count); assert.equal(entries.length,e.count);
 assert.ok(unique(cards.map(key)));
 const assigned = new Map();
 for (const [group,codes] of Object.entries(e.groups))
  for (const code of codes.split(" ")) { assert.ok(!assigned.has(code)); assigned.set(code,group); }
 const used = new Set();
 for (const r of rows) {
  const c = cards.find(c=>key(r)===key(c)), m = entries.find(m=>m[2]===r.code);
  assert.ok(c && m,r.code); assert.equal(c.package,archiveName);
  assert.equal(r.protocol,"OEM"); assert.equal(r.evidence,"candidate");
  assert.equal(r.source,c.sourceUrl); assert.equal(r.source,m[4]);
  assert.equal(r.description,c.expectedDescription); assert.equal(r.description,m[3]);
  const token=e.id==="4M50" ? r.code.slice(1) : r.code.split("-")[0];
  const node=assigned.get(token); assert.ok(node,r.code); used.add(token);
  for(const lang of ["ru","en"]) assert.ok(c.editorial[lang]?.scope && c.editorial[lang]?.meaning && c.editorial.sourceLocator,r.code);
  const imgs=["ru","en"].map(lang=>c.editorial[lang].illustrations?.match(/([a-z0-9-]+\.svg)/)?.[1]??null);
  assert.equal(imgs[0],imgs[1],r.code);
  if(imgs[0]) assert.match(read(base+"illustrations/"+imgs[0]),/<svg\b/);
  const missing = ["location","measurements","wiring"].filter(k=>!c.editorial.ru[k] || !c.editorial.en[k]);
  const blink = e.id==="4M50" ? r.description.match(/Блинк-код (\d+)\./u)?.[1]??null : null;
  result.push({edition:e.id,key:JSON.parse(key(r)),node,webEditorialFile:base+e.file,miniFamily:e.family,blink,source:r.source,locator:c.editorial.sourceLocator,illustration:imgs[0] ? base+"illustrations/"+imgs[0] : null,missing,restriction:restrictions.get(e.id+":"+r.code)??null,vehicleApplicability:null});
 }
 assert.equal(assigned.size,used.size);
}
assert.equal(result.filter(x=>x.restriction).length,restrictions.size);
const market = json("mini-diagnostic/docs/fuso-market-variant-research-2026-12-07.json");
assert.equal(market.publication,false);
assert.equal(market.rows.length,30);
assert.ok(unique(market.rows.map(r=>r.id)));
assert.ok(market.rows.every(r=>!r.ecuVerified&&!r.diagnosticRouteVerified));
const blinkGroups=Object.groupBy(result.filter(x=>x.blink),x=>x.blink);
const sharedBlink=Object.fromEntries(Object.entries(blinkGroups).filter(([,rows])=>rows.length>1).map(([index,rows])=>[index,rows.map(r=>r.key[4])]));
assert.equal(result.filter(x=>x.illustration).length,18);
const data={publishable:false,confirmedVehicleLinks:0,unlinkedMarketRows:market.rows.length,total:result.length,existingIllustrationLinks:result.filter(x=>x.illustration).length,missing:Object.fromEntries(["location","measurements","wiring"].map(k=>[k,result.filter(r=>r.missing.includes(k)).length])),sharedBlink,rows:result};
if(process.argv.includes("--json")) console.log(JSON.stringify(data,null,2));
else console.log(JSON.stringify({...data,rows:undefined,restrictions:restrictions.size,groups:Object.fromEntries(editions.map(e=>[e.id,Object.keys(e.groups).length]))},null,2));
