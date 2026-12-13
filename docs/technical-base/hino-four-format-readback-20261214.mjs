import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const INDEX_BLOB='02c7341198f7a202b3a66170fcf651d838f18081';
const groups={
 denso_crs_two_lamp:'DENSO CRS · две лампы',
 hino_burner_bcu:'Hino · BCU горелки',
 hino_def_dcu:'Hino · DCU (DEF/SCR)',
 hino_vehicle_vcs:'Hino · VCS'
};
const gitBlob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export async function loadEditorIndex(indexPath,repoRoot){
 const raw=await readFile(indexPath);
 assert.equal(gitBlob(raw),INDEX_BLOB,'Индекс изменился; после сверки нужна новая приёмка.');
 const index=JSON.parse(raw);
 assert.equal(index.state,'editorial_only_do_not_import');
 const inputs=new Map();
 for(const input of index.inputs){
   assert.match(input.path,/^server\/data\/dtc-editorial\/hino-[a-z0-9-]+\.json$/);
   const payload=await readFile(resolve(repoRoot,input.path));
   assert.equal(gitBlob(payload),input.blob,input.path);
   const cards=JSON.parse(payload).cards;
   assert.equal(cards.length,input.rows);
   inputs.set(basename(input.path),cards);
 }
 const rows=index.rows.map(r=>{
   const c=inputs.get(r.input)?.[r.cardIndex], source=index.sources[r.source];
   assert.ok(c&&source&&groups[r.group]&&c.code===r.code&&c.variant===r.variant&&c.protocol===r.protocol);
   return {
     code:r.code,group:r.group,groupLabel:groups[r.group],protocol:r.protocol,edition:source.document,
     status:r.reviewHold?'hold':'review_only',
     russianTitle:r.reviewHold?null:c.titleRu,
     editorCard:r.input+'#cards['+r.cardIndex+']',
     printedPage:r.position.printedPage,evidence:r.position.evidence,
     ...(r.reviewHold?{note:'Страница найдена только в оглавлении. Содержимое не подтверждено.'}:{})
   };
 });
 assert.equal(new Set(rows.map(r=>r.group+'\0'+r.code)).size,138);
 return rows;
}
export function lookup(rows,value,group){
 if(group&&!Object.hasOwn(groups,group))return {status:'invalid_format',records:[]};
 const q=typeof value==='string'?value.trim().toUpperCase():'';
 if(q==='P141F'&&(!group||group==='hino_burner_bcu'))return {status:'display_only',records:[],note:'Сообщение ЭБУ двигателя. Не указывает причину BCU: нужен отдельный код из колонки BCU.'};
 if(!/^(?:[PCBU][0-9A-F]{4}|[0-9]{1,2}:[0-9](?:&[0-9])?)$/.test(q))return {status:'invalid_code',records:[]};
 const records=rows.filter(r=>r.code===q&&(!group||r.group===group));
 return {status:!records.length?'not_found':records.length>1?'choose_system':records[0].status,
  records, note:'Редакционный указатель. Не подтверждает применимость к автомобилю и не является опубликованной расшифровкой.'};
}
export function selfTest(rows){
 let exact=0,notFound=0,held=0;
 for(const row of rows){
   const r=lookup(rows,row.code,row.group);
   assert.equal(r.records.length,1);assert.equal(r.records[0].editorCard,row.editorCard);exact++;
   if(row.status==='hold'){assert.equal(r.records[0].russianTitle,null);held++;}
   for(const g of Object.keys(groups)){
     if(rows.some(x=>x.group===g&&x.code===row.code))continue;
     assert.equal(lookup(rows,row.code,g).status,'not_found');notFound++;
   }
 }
 assert.equal(held,3);
 assert.equal(lookup(rows,' p0562 ').records.length,3);
 assert.equal(lookup(rows,'P0562').status,'choose_system');
 assert.equal(lookup(rows,'P0563').records.length,2);
 assert.equal(lookup(rows,'U0100').records.length,2);
 assert.equal(lookup(rows,'P141F','hino_burner_bcu').status,'display_only');
 assert.equal(lookup(rows,'P141F','hino_burner_bcu').records.length,0);
 assert.equal(lookup(rows,'3:1&2','denso_crs_two_lamp').records.length,1);
 for(const wrong of ['3:2&1','03:1','3:1&4','P0562x','P562','321']){
   assert.equal(lookup(rows,wrong).records.length,0);
 }
 assert.equal(lookup(rows,'P0562','autocom').status,'invalid_format');
 return {exact,otherSystemRejected:notFound,held,additionalAssertions:15};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const scriptDir=dirname(fileURLToPath(import.meta.url));
 const indexPath=process.env.QA_HINO_INDEX??resolve(scriptDir,'editorial-hino-four-formats-locators-20261213.json');
 const rows=await loadEditorIndex(indexPath,resolve(scriptDir,'../..'));
 const [query,group]=process.argv.slice(2);
 console.log(JSON.stringify(query?lookup(rows,query,group):selfTest(rows),null,2));
}
