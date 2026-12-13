import {readFileSync} from "node:fs";
function verify(index, coverage, archive, svg){
 const check=(ok,m)=>{if(!ok)throw Error(m);};
 const parse=s=>s.trimEnd().split("\n").slice(1).map(x=>x.split("\t"));
 check(index.startsWith("fc\tspn\tfmi_options\tgroup\tindex_print_page\tsection_print_page\n")&&coverage.startsWith("block\tfc_first\tfc_last\tpairs\n"),"schema");
 const codeToPairs=new Map(),pairToCode=new Map(),groups=new Set();
 const rows=parse(index);
 const pageSequence=[546,551,556,561,566,568,575,581,589,596,604,611,613,615,619,624,629,635,640,645,647,649];
 for (const [i,[fc,spn,fmi,group,indexPage,section,...rest]] of rows.entries()){
  check(!rest.length&&/^\d+$/.test(fc)&&/^\d+$/.test(spn)&&/^\d+(,\d+)*$/.test(fmi)&&indexPage==="22"&&+section===pageSequence[i]&&(!i||+fc>+rows[i-1][0]),"locator");
  const nums=fmi.split(",").map(Number);
  check(nums.every((f,n)=>f>=0&&f<=31&&(!n||f>nums[n-1])),"FMI order");
  const keys=nums.map(f=>spn+":"+f);codeToPairs.set(fc,keys);groups.add(group);
  for(const key of keys){check(!pairToCode.has(key),"duplicate");pairToCode.set(key,fc);}
 }
 check(rows.length===22&&groups.size===7&&pairToCode.size===124,"counts");
 const archiveRows=[...archive.matchAll(/\bgroup\((\d+),(\d+),"[^"]+",([\d, ]+)\)/g)].flatMap(m=>m[3].split(",").map(f=>[m[1],m[2]+":"+Number(f)]));
 check(archiveRows.length===763&&new Set(archiveRows.map(x=>x[1])).size===763,"archive full duplicate/count");
 const blocks=parse(coverage);check(blocks.length===6,"coverage");
 const expected=[["I",100,154,121],["II",155,210,118],["IIIa",212,375,149],["IIIb",385,617,128],["IIIc_IVa",636,780,123],["IVb",786,991,124]];
 for(const [i,[block,first,last,n]] of blocks.entries()){
  check(JSON.stringify([block,+first,+last,+n])===JSON.stringify(expected[i]),"coverage boundary");
  check(archiveRows.filter(([fc])=>+fc>=+first&&+fc<=+last).length===+n,"archive coverage");
 }
 check(archiveRows.every(([fc])=>blocks.some(([,first,last])=>+fc>=+first&&+fc<=+last)),"archive uncovered FC");
 const archiveCurrent=new Map(archiveRows.filter(([fc])=>+fc>=786).map(([fc,pair])=>[pair,fc]));
 check(archiveCurrent.size===124&&[...pairToCode].every(([key,fc])=>archiveCurrent.get(key)===fc),"exact FC/SPN/FMI");
 let lookups=0;
 for(const [fc,keys] of codeToPairs)for(const key of keys){check(pairToCode.get(key)===fc,"reverse");check(codeToPairs.get(pairToCode.get(key)).includes(key),"forward");lookups+=2;}
 for(const [yes,no] of [["5952:31","5952:0"],["5939:16","5939:31"],["3456:11","3457:11"],["3461:20","3460:20"],["7695:8","7694:8"],["767:6","767:7"],["12949:9","12949:20"],["5399:19","5400:20"]])check(pairToCode.has(yes)&&!pairToCode.has(no),"near-key exclusion");
 check(svg.includes('viewBox="0 0 288 476"')&&[...groups].every(g=>svg.includes('data-group="'+g+'"')),"map group");
 return {locators:rows.length,groups:groups.size,keys:pairToCode.size,lookups,negative:8,fullArchive:archiveRows.length};
}
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
console.log(verify(read("index.tsv"),read("coverage.tsv"),read("../../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/EndurantHdReference.kt"),read("lookup.svg")));
