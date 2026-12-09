// Offline, read-only editorial audit. No runtime registration or database writes.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { HINO_WORKSHOP_REFERENCE_FILES,buildHinoWorkshopReferences,findHinoWorkshopReferences,summarizeHinoWorkshopReferences } from '../domain/hinoWorkshopReferences.ts';
const {values}=parseArgs({options:{ecu:{type:'string'},variant:{type:'string'},code:{type:'string'},'include-held':{type:'boolean',default:false}},strict:true,allowPositionals:false});
const files=new Map(HINO_WORKSHOP_REFERENCE_FILES.map(file=>[file,readFileSync(new URL('../../data/dtc-candidates/'+file,import.meta.url),'utf8')]));
const index=buildHinoWorkshopReferences(files);
if(values.ecu!==undefined||values.variant!==undefined||values.code!==undefined||values['include-held']){
 if(!values.variant)throw Error('Exact --variant is required for an evidence query; --ecu optionally narrows it');
 const result=findHinoWorkshopReferences(index,{ecu:values.ecu,variant:values.variant,code:values.code,includeHeld:values['include-held']});
 console.log(JSON.stringify({audience:'internal-editorial',publicationReady:false,serviceLimit:false,references:result},null,2));
}else console.log(JSON.stringify(summarizeHinoWorkshopReferences(index),null,2));
