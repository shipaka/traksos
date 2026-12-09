// Read-only internal editorial report; not used by vehicle selection or diagnostic runtime.
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {HINO_EQUIPMENT_FILES,buildHinoEquipmentReferences,findHinoEquipmentReferences,summarizeHinoEquipmentReferences} from '../domain/hinoEquipmentReferences.ts';
const {values}=parseArgs({options:{kind:{type:'string'},value:{type:'string'},scope:{type:'string'}},strict:true,allowPositionals:false});
const files=new Map(HINO_EQUIPMENT_FILES.map(file=>[file,readFileSync(new URL('../../../'+file,import.meta.url),'utf8')]));
const index=buildHinoEquipmentReferences(files);
if(values.kind!==undefined||values.value!==undefined||values.scope!==undefined){
 const kind=values.kind;
 if(!kind||!values.value)throw Error('Exact --kind and --value required');
 if(kind!=='chassis'&&kind!=='family'&&kind!=='engine'&&kind!=='manual'&&kind!=='part'&&kind!=='denso-series'&&kind!=='calibration'&&kind!=='system'&&kind!=='connector'&&kind!=='bulletin'&&kind!=='electrical-id')throw Error('Unknown identifier namespace');
 console.log(JSON.stringify({audience:'internal-editorial',publicationReady:false,references:findHinoEquipmentReferences(index,{kind,value:values.value,scope:values.scope})},null,2));
}else console.log(JSON.stringify(summarizeHinoEquipmentReferences(index),null,2));
