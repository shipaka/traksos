// Offline internal research inventory; no import, DB, or diagnostic command.
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {HINO_RESEARCH_FILES,buildHinoResearchIndex,findHinoResearchEntries,summarizeHinoResearchIndex} from '../domain/hinoResearchIndex.ts';
const {values}=parseArgs({options:{code:{type:'string'},round:{type:'string'},source:{type:'string'},scope:{type:'string'},subcode:{type:'string'},'include-held':{type:'boolean',default:false}},strict:true,allowPositionals:false});
const files=new Map(HINO_RESEARCH_FILES.map(file=>[file,readFileSync(new URL('../../../'+file,import.meta.url),'utf8')]));
const index=buildHinoResearchIndex(files);
if(values.code!==undefined||values.round!==undefined||values.source!==undefined||values.scope!==undefined||values.subcode!==undefined||values['include-held']){
 if(!values.code)throw Error('Exact --code required');
 if(values.round!==undefined&&!/^(?:[1-9]|10|11)$/.test(values.round))throw Error('Invalid Hino research round');
 console.log(JSON.stringify({audience:'internal-editorial',publicationReady:false,fitmentVerified:false,entries:findHinoResearchEntries(index,{code:values.code,round:values.round===undefined?undefined:Number(values.round),sourceKey:values.source,scope:values.scope,subcode:values.subcode,includeHeld:values['include-held']})},null,2));
}else console.log(JSON.stringify(summarizeHinoResearchIndex(index),null,2));
