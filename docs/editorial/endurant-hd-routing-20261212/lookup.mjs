// Editorial source locator. This module is not used by TrakSOS or Mini at runtime.
const digits=(s,n)=>typeof s==='string'&&new RegExp('^[0-9]{1,'+n+'}$').test(s.trim())?Number(s.trim()):null;
const pointer=(r)=>({fc:r[0],spn:r[1],options:r[2],group:r[3],indexPage:r[4],sectionPage:r[5],part:r[6]});
export function routeEndurant(matrix,input){
 const {family,edition,mode,code,spn,fmi,group}=input??{};
 if(family!=='endurant-hd')return {state:'choose-or-verify-family'};
 if(edition!==matrix.edition)return {state:'verify-edition'};
 if(mode==='group'){
  if(typeof group!=='string'||!Object.hasOwn(matrix.groups,group))return {state:'not-in-slice'};
  return {state:'group-index',references:matrix.rows.filter(r=>r[3]===group).map(pointer)};
 }
 if(mode==='fc'){
  const fc=typeof code==='string'?digits(code.trim().replace(/^FC[ ]+/i,''),3):null;
  if(fc===null||fc===0)return {state:'invalid-code'};
  const r=matrix.rows.find(x=>x[0]===fc);
  return r?{state:'choose-fmi',reference:pointer(r)}:{state:'not-in-slice'};
 }
 if(mode==='spn-fmi'){
  const s=digits(spn,7);
  if(s===null||s===0||s>524287)return {state:'invalid-code'};
  const r=matrix.rows.find(x=>x[1]===s);
  if(typeof fmi==='undefined'||fmi===''){
   return r?{state:'choose-fmi',reference:pointer(r)}:{state:'not-in-slice'};
  }
  const f=digits(fmi,2);
  if(f===null||f>31)return {state:'invalid-code'};
  if(!r||!r[2].includes(f))return {state:'not-in-slice'};
  return {state:'exact-reference',fmi:f,reference:pointer(r)};
 }
 return {state:'choose-format'};
}
