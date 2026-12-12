// Editorial reference resolver. Not a diagnosis, import, or runtime module.
const routes={
 'hydronic-cs': ['p000'],
 'hydronic-cl': ['easyscan','tp7'],
 'airtronic-2': ['can-p000','lin-short'],
};
const docs={
 'hydronic-cs': {'0C':'25.2696.95.2682.0C','0D':'25.2696.95.2682.0D'},
 'hydronic-cl': {'0E':'25.2652.95.2682.0E'},
 'airtronic-2': {'0B':'25.2720.95.2682.0B','0D':'25.2720.95.2682.0D'},
};
const has=(o,k)=>Object.hasOwn(o,k);

export function routeReference(data,input){
 const {family,format,part,edition,code,airtronicLabelVerified=false}=input??{};
 if(typeof family!=='string'||!has(routes,family))return {state:'choose-family'};
 if(!routes[family].includes(format))return {state:'choose-format',options:routes[family]};
 const short=format==='tp7'||format==='lin-short';
 if(typeof code!=='string')return {state:'invalid-code'};
 const raw=code.trim();
 const reviewOnlyCL=family==='hydronic-cl'&&format==='easyscan'&&/^[pP]0005000$/.test(raw);
 if(!(short?/^[0-9]{3}$/.test(raw):/^[pP]000[0-9a-fA-F]{3}$/.test(raw))&&!reviewOnlyCL)return {state:'invalid-code'};
 const key=raw.toUpperCase();
 let editions;
 if(family==='hydronic-cs'){
  if(typeof part!=='string'||!has(data.variantsCS,part.trim()))return {state:'verify-label'};
  editions=data.variantsCS[part.trim()];
 }else if(family==='hydronic-cl'){
  if(typeof part!=='string'||!data.variantsCL.includes(part.trim()))return {state:'verify-label'};
  editions=['0E'];
 }else{
  // This slice has no Airtronic part-number table. A human must first verify
  // the exact S2/M2 label and interface against the selected source.
  if(airtronicLabelVerified!==true)return {state:'verify-label'};
  editions=['0B','0D'];
 }
 if(edition!==undefined&&!editions.includes(edition))return {state:'edition-mismatch',options:editions};
 if(edition===undefined&&editions.length>1)return {state:'choose-edition',options:editions};
 const chosen=edition??editions[0],document=docs[family][chosen];
 const pageFor=(record)=>record[chosen==='0C'||chosen==='0B'?0:1];
 const ref=(code,page)=>({code,document,printedPage:page});
 if(family==='hydronic-cs'){
  if(!has(data.cs,key))return {state:'not-in-slice'};
  const r=data.cs[key],source=ref(key,pageFor(r));
  return r[2]?{state:'manual-review',references:[source]}:{state:'reference',references:[source]};
 }
 if(family==='hydronic-cl'){
  if(short){
   if(!has(data.tp,key))return {state:'not-in-slice'};
   const references=data.tp[key].map(c=>ref(c,data.cl[c][0]));
   return {state:references.length>1?'choose-long-code':'reference',references};
  }
  if(!has(data.cl,key))return {state:'not-in-slice'};
  const r=data.cl[key],source=ref(key,r[0]);
  return r[1]?{state:'manual-review',references:[source]}:{state:'reference',references:[source]};
 }
 if(short){
  if(!has(data.lin,key))return {state:'not-in-slice'};
  const references=data.lin[key].map(c=>ref(c,pageFor(data.can[c])));
  return {state:references.length>1?'choose-long-code':'reference',references};
 }
 if(!has(data.can,key))return {state:'not-in-slice'};
 return {state:'reference',references:[ref(key,pageFor(data.can[key]))]};
}
