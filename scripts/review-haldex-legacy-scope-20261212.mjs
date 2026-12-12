import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

function indexHaldex(u,m,g,e,d){
 const F={uabs:"HALDEX_UABS_INFO2",modal:"HALDEX_MODAL_MODULAR",gen2:"HALDEX_GEN2_INFO1"};
 function test(x,s){if(!x)throw new Error(s)}
 const get=(s,re)=>[...s.matchAll(re)].map(x=>x[1]);
 const seen=new Map();const put=(f,k,state="existing-exact-key")=>{let id=f+"|"+k;test(!seen.has(id),id);seen.set(id,{f,k,state})};
 for(const k of Object.values(F))test(e.includes(`lookupRows(DisplayReferenceEdition.${k},`)&&d.includes(`edition==DisplayReferenceEdition.${k}`),k);
 const expect=(s,keys)=>keys.forEach(k=>test(s.includes(k),k));
 expect(u,['listOf("1","2")','listOf("hold" to','"dump" to','it.key.lowercase()','"aux 1","aux 2","aux 3" -> "aux 1 / aux 2 / aux 3"','!r.grouped']);
 for(const n of [1,2])for(const k of ["continuity","signal integrity","output level"])put("uabs",`wheel sensor ${n}a or ${n}b ${k}`,"group-only");
 for(const z of ["hold","dump"])for(const k of ["short circuit","open circuit","short to b+","unspecified fault"])put("uabs",`eprv 21 or 22 ${z} solenoid ${k}`,"group-only");
 for(const k of get(u,/^\s*put\("([^"]+)",Entry/gm))put("uabs",k.toLowerCase(),/^(EPRV 21 or 22|AUX )/.test(k)?"group-only":"existing-exact-key");
 expect(m,['listOf("1A","1B","2A","2B","3A","3B")','listOf("красный","синий","жёлтый")','listOf(61 to','71 to','81 to','base+i+6!=88']);
 for(const z of [0,1,2])for(let i=1;i<=6;i++)put("modal",`${z}${i}`);
 for(let i=0;i<3;i++){put("modal",String(41+i));for(const b of [61,71,81]){put("modal",String(b+i));if(b+i+6!==88)put("modal",String(b+i+6));}}
 for(const k of get(m,/^\s*put\("([^"]+)",/gm))put("modal",k,k==="92"?"variant-limited":"existing-exact-key");
 g=g.split("private val edition2 by lazy")[1];test(g,"missing Gen2 block");
 expect(g,['for(s in listOf("1A","1B","2A","2B"))','for(m in listOf(21,22))','listOf("HOLD","DUMP")','listOf("SC","OC","SC DRIVE","UNSPEC")','listOf("SLOW REC","DEL SC","DEL OC")','for(i in 1..5) add("AUX$i")']);
 for(const s of ["1A","1B","2A","2B"])for(const k of ["CONT","SIGNAL","OUTPUT"])put("gen2",`S${s} ${k}`);
 for(const m of [21,22]){for(const z of ["HOLD","DUMP"])for(const k of ["SC","OC","SC DRIVE","UNSPEC"])put("gen2",`EPRV ${m} ${z} ${k}`);for(const k of ["SLOW REC","DEL SC","DEL OC"])put("gen2",`EPRV ${m} ${k}`);}
 for(const k of get(g.match(/addAll\(listOf\(([\s\S]*?)\)\)/)?.[1]??"",/"([^"]+)"/g))put("gen2",k);
 for(const k of get(g,/^\s*values\["([^"$]+)"\]=/gm))if(!seen.has("gen2|"+k))put("gen2",k);
 for(let i=1;i<=5;i++)put("gen2",`AUX${i}`);
 const lookup=(f,k)=>typeof k==="string"?seen.get(f+"|"+(f==="uabs"?k.trim().toLowerCase():k.trim().toUpperCase()))??null:null;
 const boundary={modal:{"37":"source-row-not-in-archive","88":"context-dependent","00":"status","07":"status"},gen2:{"BRK APPLY OC":"source-conflict","BRK APPLY UNSPEC":"source-conflict","ECU TIME OUT":"communication","NO LINK":"communication"}};
 for(const [f,keys] of Object.entries(boundary))for(const k of Object.keys(keys))test(!lookup(f,k),`review changed: ${f}/${k}`);
 const collisions=[];let negative=0;
 for(const r of seen.values()) {test(lookup(r.f,r.k)===r,"positive");for(const f of Object.keys(F).filter(x=>x!==r.f)){if(lookup(f,r.k))collisions.push([r.f,f,r.k]);else negative++;}}
 for(const [f,k] of [["uabs","aux 1"],["uabs","aux 2"],["uabs","aux 3"],["uabs","power iso7638 fail"],["modal","1"],["modal","0A"],["gen2","PWR ISO 7638 FAIL"],["unknown","01"],["modal","8.8"]]){test(!lookup(f,k),"alias leaked");negative++;}
 return {rows:[...seen.values()],boundary,positive:seen.size,negative,collisions,counts:Object.fromEntries(Object.keys(F).map(f=>[f,[...seen.values()].filter(r=>r.f===f).length]))};
}

const inputs = [
  [
    "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/HaldexUabsReference.kt",
    "908a00968f341538697fae4137cbb8504f0b8f7d"
  ],
  [
    "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/HaldexModalReference.kt",
    "4e3d445cdef7a5e017f705073b1f0c818401836f"
  ],
  [
    "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/HaldexExpandedReference.kt",
    "1090fb3b88a30a40348a11aa9c2073db00492d47"
  ],
  [
    "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/LegacyTrailerReferenceExport.kt",
    "ec6d08eb3eb5030e0a3ebe0c2baa016b13ba513d"
  ],
  [
    "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/DisplayReferenceLookup.kt",
    "ef2cfdd58e247b1fa7d1e2602ae8a154cf3bf459"
  ]
];
const files=inputs.map(([path,sha])=>{
  const raw=readFileSync(new URL('../'+path,import.meta.url));
  assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),sha,path);
  return raw.toString('utf8');
});
const r=indexHaldex(...files);
assert.deepEqual(r.counts,{uabs:30,modal:52,gen2:71});
assert.equal(r.positive,153);
assert.equal(r.negative,311);
assert.equal(r.rows.filter(x=>x.state==='group-only').length,18);
assert.equal(r.collisions.length,4);
assert.deepEqual([...new Set(r.collisions.map(a=>a[2].toUpperCase()))].sort(),['SLAVE VALVE CABLE','SLAVE VALVE MODULATOR']);
console.log(JSON.stringify({counts:r.counts,positive:r.positive,negative:r.negative,collisions:r.collisions,boundary:r.boundary},null,2));
