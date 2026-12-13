import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

function reviewBendix(archive,cardDocument) {
 const check=(x,m)=>{if(!x)throw new Error(m)};
 const formats={blink:"BLINK ",sid_fmi:"SID ",spn_fmi:"SPN ",hex:""};
 const groups={single:{range:"13–17",document:"SD-13-47671",formats:["blink","sid_fmi","spn_fmi"]},mc2:{range:"17–27",document:"SD-13-47672A",formats:["blink","sid_fmi","hex"]}};
 const table={};const index=new Map();
 const upper=s=>s.toUpperCase();
 const tidy=(f,s)=>{
   if(typeof s!=="string"||s.length>64||/[\u0000-\u001f\u007f-\u009f]/.test(s))return null;
   if(f==="hex")return /^0X[0-9A-F]{6}$/.test(upper(s.trim()))?upper(s.trim()):null;
   const m=s.trim().match(/^([0-9]{1,6})\/([0-9]{1,2})$/);
   return m?Number(m[1])+"/"+Number(m[2]):null;
 };
 for(const [id,suffix] of [["single","single"],["mc2","multi"]]) {
   const block=archive.split("private val "+suffix+" = listOf(")[1]?.split("\n    )")[0];check(block,id);
   table[id]=[...block.matchAll(/^\s*Entry\("([^"]*)","(?:\\.|[^"\\])*",listOf\(([^)]*)\),listOf\(([^)]*)\),listOf\(([^)]*)\)\),?$/gm)].map((m,num)=>{
     const row={row:num+1,blink:m[1]?[m[1]]:[],sid_fmi:[],spn_fmi:[],hex:[]};
     const values=s=>[...s.matchAll(/"([^"]+)"/g)].map(z=>z[1]);
     [row.sid_fmi,row.spn_fmi,row.hex]=m.slice(2).map(values);
     return row;
   });
   check(table[id].length===block.split("\n").filter(s=>s.includes("Entry(")).length,`${id} parser not complete`);
   for(const row of table[id])for(const f of Object.keys(formats))for(const k of row[f]) {
     check(groups[id].formats.includes(f),`${id} unexpected format ${f}`);
     const c=tidy(f,k);check(c,`invalid ${f}: ${k}`);
     const key=`${id}|${f}|${c}`;const values=index.get(key)??[];
     check(!values.includes(row.row),`duplicate alias inside row: ${key}`);
     index.set(key,[...values,row.row]);
   }
 }
 const exact=(family,format,input)=>{
   if(!Object.hasOwn(groups,family)||!groups[family].formats.includes(format))return [];
   const key=tidy(format,input);if(key===null)return [];
   if(format==="spn_fmi"&&key.startsWith("0/"))return []; 
   return index.get(`${family}|${format}|${key}`)??[];
 };
 const held=[...index].filter(([k])=>/^single\|spn_fmi\|0\//.test(k)).map(([k,ids])=>({key:k.split("|")[2],rows:ids,reason:"source-only-zero-spn"}));
 const cardMap=new Map();
 for(const c of cardDocument.cards) {
   const k=tidy("hex",c.code);
   check(c.protocol==="OEM"&&c.make==="BENDIX"&&c.ecu==="TRAILER ABS"&&c.variant==="TABS-6 ADVANCED MC (SD-13-47672A)"&&c.sourceUrl==="https://static.nhtsa.gov/odi/tsbs/2021/MC-10201880-0001.pdf","scope");
   const ids=exact("mc2","hex",k),loc=c.editorial?.sourceLocator;
   check(ids.length===1&&typeof loc==="string"&&/SD-13-47672A,\s*p\.\s*(18|19|20|21|22)\b/.test(loc),`not one exact source row: ${k} ${loc}`);
   const m=loc.match(/blink (\d+)-(\d+)/i);
   if(m)check(table.mc2[ids[0]-1].blink.includes(`${Number(m[1])}/${Number(m[2])}`),`blink mismatch: ${k}`);
   check(!cardMap.has(k),`duplicate card ${k}`);
   cardMap.set(k,{code:k,archiveRow:ids[0],page:Number(loc.match(/p\.\s*(\d+)/)[1])});
 }
 const duplicates=[...index].filter(([,j])=>j.length>1).map(([k,j])=>({key:k,rows:j}));
 const common=[...index.keys()].filter(k=>k.startsWith("single|")&&index.has("mc2|"+k.slice(7))).map(k=>k.slice(7)).sort();
 let positive=0,withoutFamily=0,wrongEdition=0,nonEquivalent=0;
 for(const [key,expected] of index) {
   const [edition,f,k]=key.split("|");
   if(!held.some(x=>x.key===k&&edition==="single"&&f==="spn_fmi")) {
     check(JSON.stringify(exact(edition,f,k))===JSON.stringify(expected),key);positive++;
   }
   check(!exact(undefined,f,k).length,"no edition");withoutFamily++;
   if(!common.includes(f+"|"+k)) {
     check(!exact(edition==="single"?"mc2":"single",f,k).length,"borrowed from wrong edition");
     wrongEdition++;
   } else nonEquivalent++;
 }
 return {counts:Object.fromEntries(Object.entries(table).map(([k,v])=>[k,v.length])),total:index.size,positive,withoutFamily,wrongEdition,nonEquivalent,held,duplicates,common,cards:[...cardMap.values()].sort((a,b)=>a.code.localeCompare(b.code)),exact};
}

const pinned=[
  [
    "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/BendixAdvancedTrailerReference.kt",
    "41f361baa8f981371a471ef6e2cedff045ec00aa"
  ],
  [
    "server/data/dtc-editorial/bendix-tabs6-advanced-mc-cards.json",
    "d9edf27479b18c2d2f23068d2c389fce77c987c4"
  ]
];
const [archive,cards]=pinned.map(([p,sha])=>{
 const raw=readFileSync(new URL('../'+p,import.meta.url));
 assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),sha,p);
 return raw.toString('utf8');
});
const {exact,...t}=reviewBendix(archive,JSON.parse(cards));
assert.deepEqual(t.counts,{single:39,mc2:52});
assert.deepEqual([t.total,t.positive,t.withoutFamily,t.wrongEdition,t.duplicates.length,t.common.length,t.cards.length],[267,265,267,131,17,68,14]);
assert.equal(exact('mc2','blink','6/3').length,2);
assert.equal(exact('single','blink','6/3').length,1);
assert.equal(exact('mc2','hex','0x004800').length,1);
assert.notDeepEqual(exact('mc2','blink','12/4'),exact('mc2','hex','0x004800'));
assert.deepEqual(exact('single','hex','0x004800'),[]);
assert.deepEqual(exact('mc2','spn_fmi','789/0'),[]);
for(const c of t.held)assert.deepEqual(exact('single','spn_fmi',c.key),[]);
for(const c of t.cards)assert.deepEqual(exact('mc2','hex',c.code),[c.archiveRow]);
console.log(JSON.stringify(t,null,2));
