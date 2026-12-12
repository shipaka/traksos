import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {routeReference} from './lookup.mjs';
const data=JSON.parse(readFileSync(new URL('./matrix.json',import.meta.url),'utf8'));
function verify(d,route,a){
 const cs=Object.keys(d.variantsCS).find(k=>d.variantsCS[k].length===2);
 const one=Object.keys(d.variantsCS).find(k=>d.variantsCS[k].length===1);
 const h={family:'hydronic-cs',part:cs,edition:'0C',format:'p000'};
 const c={family:'hydronic-cl',part:d.variantsCL[0],edition:'0E',format:'tp7'};
 const w={family:'airtronic-2',edition:'0D',airtronicLabelVerified:true,format:'lin-short'};
 let checked=0;
 for(const [base,format,map,editions] of [[h,'p000',d.cs,['0C','0D']],[c,'easyscan',d.cl,['0E']],[c,'tp7',d.tp,['0E']],[w,'can-p000',d.can,['0B','0D']],[w,'lin-short',d.lin,['0B','0D']]])for(const [code,value] of Object.entries(map))for(const edition of editions){
  const r=route(d,{...base,format,edition,code});
  const many=typeof value[0]==='string',expected=many?value:[code];
  const held=map===d.cs?value[2]===1:map===d.cl?value[1]===1:false;
  a.equal(r.state,held?'manual-review':expected.length>1?'choose-long-code':'reference');
  a.deepEqual(r.references.map(x=>x.code),expected);
  a.ok(r.references.every(x=>x.document.endsWith(edition)&&Number.isInteger(x.printedPage)&&x.printedPage>0));
  checked++;
 }
 a.equal(checked,466);
 const ref=x=>route(d,x);
 a.equal(ref({code:'P000100'}).state,'choose-family');
 a.equal(ref({family:['hydronic-cl'],code:'060'}).state,'choose-family');
 a.equal(ref({family:'__proto__',code:'060'}).state,'choose-family');
 a.equal(ref({...h,format:'tp7',code:'060'}).state,'choose-format');
 for(const code of [60,'60','０６０'])a.equal(ref({...c,code}).state,'invalid-code');
 a.equal(ref({...c,format:'easyscan',code:'P00010О'}).state,'invalid-code');
 a.equal(ref({...c,format:'easyscan',code:' p00010a '}).references[0].code,'P00010A');
 a.equal(ref({...c,part:cs,code:'060'}).state,'verify-label');
 a.equal(ref({...w,airtronicLabelVerified:false,code:'060'}).state,'verify-label');
 a.equal(ref({...h,edition:undefined,code:'P000100'}).state,'choose-edition');
 a.equal(ref({...h,part:one,edition:d.variantsCS[one][0]==='0D'?'0C':'0D',code:'P000100'}).state,'edition-mismatch');
 a.equal(ref({...c,code:'060'}).references[0].code,'P000110');
 a.equal(ref({...w,code:'060'}).references[0].code,'P000130');
 a.equal(ref({...c,code:'044'}).state,'choose-long-code');
 a.equal(ref({...c,format:'easyscan',code:'P0005000'}).state,'manual-review');
 a.equal(ref({...c,code:'999'}).state,'not-in-slice');
 a.equal(ref({...h,code:'P0002A1'}).state,'reference');
 return checked;
}
console.log('Verified '+verify(data,routeReference,assert)+' indexed routes and 19 boundary cases.');
