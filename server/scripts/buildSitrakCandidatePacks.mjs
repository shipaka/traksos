import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
function buildSitrakPacks(data){
  const source="https://github.com/STAS63-bit/sitrak-error-codes/blob/fdb0c0d9daf0643975b0ff62e0ff69ef9c07f742/error-codes.json";
  const credit="МегаДата / https://megadata.pro / CC BY 4.0 / https://creativecommons.org/licenses/by/4.0/";
  const clean=v=>typeof v==="string"?v.replace(/[\u0000-\u001f\u007f]+/g," ").replace(/\s+/g," ").trim():"";
  const validCode=v=>v.length<=120&&/^[A-Z0-9][A-Z0-9 .:_/-]*$/.test(v)&&/\d/.test(v);
  const keys=new Map(),aliasKeys=new Map(),systems=new Set(),unresolved=[],packs=[];
  let pairs=0,oemOnly=0,aliasCount=0,irregularAlias=0;
  for(let offset=0;offset<data.length;offset+=1000){
    const records=[],aliases=[];
    for(let i=offset;i<Math.min(offset+1000,data.length);i++){
      const d=data[i];const system=clean(d.system);
      const spn=String(d.spn??"").trim(),fmi=String(d.fmi??"").trim(),dtc=clean(d.dtc).toUpperCase();
      const p=/^\d{1,6}$/.test(spn)&&Number(spn)<=524287&&/^\d{1,2}$/.test(fmi)&&Number(fmi)<=31;
      const ru=clean(d.description_ru),en=clean(d.description_en);
      const description=[ru?"RU: "+ru:"",en?"EN: "+en:""].filter(Boolean).join(" | ");
      if(!system||system.length>120||!description||description.length>3000||(!p&&!validCode(dtc))){unresolved.push({row:i+1,reason:!p&&!validCode(dtc)?"no supported complete identifier":"invalid system or description",original:d});continue;}
      const protocol=p?"J1939":"OEM",code=p?Number(spn)+":"+Number(fmi):dtc;
      const locator=`Row ${i+1}; SPN=${spn}; FMI=${fmi}; DTC=${dtc}; ${credit}`;
      if(locator.length>500)throw Error("Locator exceeds schema at "+(i+1));
      const r={protocol,make:"SITRAK",ecu:system.toUpperCase(),variant:"UNSPECIFIED",code,description,source,locator,evidence:"candidate"};
      records.push(r);systems.add(system);
      const k=JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);const descs=keys.get(k)??new Set();descs.add(description);keys.set(k,descs);
      if(p){pairs++;if(validCode(dtc)){
        aliases.push({target:{protocol,make:r.make,ecu:r.ecu,variant:r.variant,code},protocol:"OEM",code:dtc,source,locator});
        aliasCount++;const a=JSON.stringify([r.make,r.ecu,r.variant,"OEM",dtc]);const v=aliasKeys.get(a)??new Set();v.add(k);aliasKeys.set(a,v);
      }else if(dtc)irregularAlias++;}
      else oemOnly++;
    }
    const filename=`part-${String(packs.length+1).padStart(2,"0")}.json`;
    packs.push({filename,package:{schema:1,origin:"SITRAK / МегаДата CC BY 4.0",records,aliases}});
  }
  return {packs,unresolved,report:{source,credit,inputRows:data.length,systems:systems.size,j1939:pairs,oemOnly,primaryRows:pairs+oemOnly,uniquePrimaryKeys:keys.size,conflictingPrimaryKeys:[...keys.values()].filter(v=>v.size>1).length,aliasEvidence:aliasCount,ambiguousAliasKeys:[...aliasKeys.values()].filter(v=>v.size>1).length,irregularAliasRows:irregularAlias,unresolvedRows:unresolved.length,packages:packs.map(p=>({file:p.filename,primaryRows:p.package.records.length,aliasRows:p.package.aliases.length}))}};
}
const [source,destination]=process.argv.slice(2);
if(!source||!destination)throw Error('Usage: node scripts/buildSitrakCandidatePacks.mjs upstream.json output-directory');
const raw=await readFile(source);
const gitBlob=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
if(gitBlob!=="02fab48dde533fb1f66ad1a03ddae6fca790b7d7")throw Error('Pinned source blob mismatch');
const result=buildSitrakPacks(JSON.parse(raw.toString('utf8')));
await mkdir(destination,{recursive:true});
for(const p of result.packs)await writeFile(join(destination,p.filename),JSON.stringify(p.package)+'\n',{flag:'wx',mode:0o600});
await writeFile(join(destination,'unresolved.json'),JSON.stringify(result.unresolved,null,2)+'\n',{flag:'wx',mode:0o600});
await writeFile(join(destination,'manifest.json'),JSON.stringify({...result.report,upstreamGitBlob:gitBlob},null,2)+'\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify(result.report,null,2));
