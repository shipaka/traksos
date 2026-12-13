import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const from=p=>fileURLToPath(new URL('../'+p,import.meta.url));
const raw=JSON.parse(execFileSync(process.execPath,[from('scripts/review-allison-3000-4000-navigation.mjs'),'--json'],{encoding:'utf8'}));
const names={
 hydraulic_feedback:'Клапаны и давление',communications:'Обмен между блоками',
 power_tcm:'Питание и TCM',inputs_selector:'Селектор и входы',
 retarder:'Ретардер',thermals_fluid:'Температура и жидкость',
 converter:'Гидротрансформатор',gear_ratio:'Передаточное отношение',
 start_stop_pump:'Start-Stop и насос',shaft_speed:'Обороты валов',
};
const gen4='3000/4000 GEN 4',gen56='3000/4000 GEN 5/6';
const draftStatus=r=>r.editorialFile?'existing-editorial-draft':'source-only';
const view=r=>({generation:r.key[3],code:r.key[4],node:r.node,status:draftStatus(r),
  miniReference:r.miniExisting,pendingFields:r.pendingFields,archiveSource:r.source,archiveLocator:r.locator,
  draftPath:r.editorialFile,publishable:false,fitment:'not-established'});
const rows=raw.rows.map(view);
const groups=Object.entries(names).map(([key,title])=>{
 const inNode=rows.filter(x=>x.node===key);
 return {key,title,total:inNode.length,withDraft:inNode.filter(x=>x.status==='existing-editorial-draft').length,
   missing:inNode.filter(x=>x.status==='source-only').length};
}).sort((a,b)=>b.missing-a.missing);
function resolveCard({code,generation,node}){
 const options=rows.filter(r=>r.code===code&&(!generation||r.generation===generation)&&(!node||r.node===node));
 if(options.length===0)return {status:'not-found'};
 if(!generation||!node||options.length!==1)return {status:'select-exact-scope',
  choices:options.map(({generation,node})=>({generation,node}))};
 const current=options[0];
 return {status:current.status,reference:current};
}
assert.equal(rows.length,157);
assert.equal(groups.length,10);
assert.deepEqual(groups.map(x=>[x.key,x.total,x.withDraft,x.missing]),[
 ['hydraulic_feedback',48,9,39],['communications',16,1,15],
 ['power_tcm',25,19,6],['inputs_selector',15,9,6],
 ['retarder',7,2,5],['thermals_fluid',14,9,5],['converter',5,1,4],
 ['gear_ratio',12,9,3],['start_stop_pump',3,0,3],['shaft_speed',12,10,2],
]);
const gaps=groups.flatMap(g=>rows.filter(r=>r.node===g.key&&r.status==='source-only'));
assert.equal(gaps.length,88);assert.equal(groups.reduce((sum,g)=>sum+g.withDraft,0),69);
assert.ok(gaps.every(x=>x.generation===gen56&&x.draftPath===null&&x.archiveLocator));
assert.deepEqual(raw.fieldsMissing,{location:153,measurements:153,wiring:153,illustrations:157});
assert.deepEqual([raw.parkedResearch,raw.researchLiteralOverlaps,raw.researchScopeEdges],[76,69,0]);
let verified=0;
for(const r of rows){
 const q={code:r.code,generation:r.generation,node:r.node};
 assert.deepEqual(resolveCard(q),{status:r.status,reference:r});
 assert.deepEqual(resolveCard({...q,generation:'3000/4000 GEN 7'}),{status:'not-found'});
 assert.deepEqual(resolveCard({...q,node:'fictional_node'}),{status:'not-found'});
 assert.equal(resolveCard({...q,generation:undefined}).status,'select-exact-scope');
 assert.equal(resolveCard({...q,node:undefined}).status,'select-exact-scope');
 assert.deepEqual(resolveCard({...q,code:' '+r.code}),{status:'not-found'});
 verified+=6;
}
for(const code of ['P0711','P0712','P0713','P0716']){
 const result=resolveCard({code});
 assert.equal(result.status,'select-exact-scope');
 assert.deepEqual(result.choices.map(x=>x.generation),[gen4,gen56]);
 assert.ok(!result.reference);
 verified++;
}
const svgPath=from('docs/illustrations/allison-gap-map-20261213.svg');
const shape=(g,i)=>{
 const y=147+i*43,missing=156*g.missing/39;
 return `<text x="16" y="${y}" fill="#f3f8ff" font-size="12">${g.title}</text><text x="302" y="${y}" text-anchor="end" fill="#c6d6e5" font-size="12">${g.missing} / ${g.total}</text><rect x="16" y="${y+8}" width="156" height="5" rx="2.5" fill="#304663"/><rect x="16" y="${y+8}" width="${missing.toFixed(2)}" height="5" rx="2.5" fill="#5be0cb"/>`;
};
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="615" viewBox="0 0 320 615" role="img" aria-labelledby="title desc">
<title id="title">Allison: где не хватает карточек</title>
<desc id="desc">Число указателей без карточки и общий объём по каждому из десяти узлов. Семьдесят шесть исследовательских строк не присоединены.</desc>
<rect width="320" height="615" fill="#09172b"/>
<g font-family="system-ui,sans-serif">
<text x="16" y="33" fill="#5be0cb" font-size="12" font-weight="700" letter-spacing="2">ТЕХБАЗА / MINI · РЕДАКЦИЯ</text>
<text x="16" y="70" fill="#fff" font-size="23" font-weight="700">Где не хватает карточек</text>
<text x="16" y="95" fill="#c6d6e5" font-size="14">Allison 3000/4000 · 88 из 157</text>
<text x="16" y="120" fill="#c6d6e5" font-size="12">Без карточки / всего в разделе</text>
${groups.map(shape).join('\n')}
<text x="16" y="566" fill="#c6d6e5" font-size="12">Длина полосы показывает число пробелов.</text>
<text x="16" y="589" fill="#c6d6e5" font-size="12">Редакционный указатель, не схема ремонта.</text>
</g></svg>
`;
if(process.argv.includes('--svg')){
 process.stdout.write(svg);
}else{
 assert.equal(readFileSync(svgPath,'utf8'),svg,'Update only from the verified archive');
 const summary={publication:false,records:157,gaps:88,withDraft:69,scenarios:verified,
   heldResearch:76,literalOverlapsHeld:69,separateGenerations:raw.sharedAcrossGenerations,groups};
 console.log(JSON.stringify(process.argv.includes('--json')?{...summary,gapsToReview:gaps}:summary,null,2));
}
