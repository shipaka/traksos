import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {collectVolvoIllustrationLinks} from './prepareVolvoEditorialIllustrationLinks.ts';

type Manifest=Awaited<ReturnType<typeof collectVolvoIllustrationLinks>>;
type Scope={protocol:string;ecu:string;variant:string};
type Query=Partial<Scope>&{code:string};
type Record=Scope&{code:string;candidateId:string;locator:string;asset:string;packet:string};
const keyOf=(s:Scope)=>JSON.stringify([s.protocol,s.ecu,s.variant]);
const fits=(row:Scope,q:Query)=>['protocol','ecu','variant'].every(field=>{
  const k=field as keyof Scope;
  return q[k]===undefined||q[k]===row[k];
});

export function makeVolvoEditorialRoutes(manifest:Manifest) {
  const byCode=new Map<string,Record[]>();
  const scopes=new Map<string,Scope&{records:number;packets:Set<string>;assets:Set<string>}>();
  for(const g of manifest.groups){
    const s={protocol:g.protocol,ecu:g.ecu,variant:g.variant};
    const scope=scopes.get(keyOf(s))??{...s,records:0,packets:new Set<string>(),assets:new Set<string>()};
    scope.records+=g.keys.length;scope.packets.add(g.packet);scope.assets.add(g.asset);
    scopes.set(keyOf(s),scope);
    for(const k of g.keys){
      const matches=byCode.get(k.code)??[];
      matches.push({...s,...k,asset:g.asset,packet:g.packet});
      byCode.set(k.code,matches);
    }
  }
  const route=([...scopes.values()].map(s=>({...s,assets:[...s.assets].sort(),packets:[...s.packets].sort()})))
    .sort((a,b)=>keyOf(a).localeCompare(keyOf(b),'en'));
  const repeated=[...byCode].filter(([,rows])=>rows.length>1).map(([code,rows])=>({
    code,scopes:rows.map(({protocol,ecu,variant})=>({protocol,ecu,variant}))
      .sort((a,b)=>keyOf(a).localeCompare(keyOf(b),'en')),
  })).sort((a,b)=>a.code.localeCompare(b.code,'en'));
  const summary={make:'VOLVO',scope:'editorial-only',publicationReady:false,vehicleFitment:'not-established',
    rights:'manual-review-required',records:manifest.records,packages:manifest.packets,
    assets:Object.keys(manifest.assets).length,scopes:route.length,route,repeated};
  function resolveCode(q:Query){
    // No aliases, normalization or cross-format guesses. Use only a value
    // selected from the archive and require every scope even for a unique code.
    const options=(byCode.get(q.code)??[]).filter(row=>fits(row,q));
    if(options.length===0)return {status:'not-found' as const};
    if(q.protocol===undefined||q.ecu===undefined||q.variant===undefined||options.length!==1)
      return {status:'select-exact-scope' as const,options:options.map(({protocol,ecu,variant})=>({protocol,ecu,variant}))};
    const row=options[0];
    return {status:'editorial-reference' as const,row,asset:manifest.assets[row.asset],
      publicationReady:false,vehicleFitment:'not-established',rights:'manual-review-required'};
  }
  return {summary,resolveCode};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  collectVolvoIllustrationLinks().then(m=>console.log(JSON.stringify(makeVolvoEditorialRoutes(m).summary,null,2)))
    .catch(e=>{console.error(e);process.exitCode=1;});
