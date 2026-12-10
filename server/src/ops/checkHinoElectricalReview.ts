import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {HINO_ELECTRICAL_REVIEW_FILES,buildHinoElectricalReview,findHinoElectricalReview,summarizeHinoElectricalReview} from '../domain/hinoElectricalReview.ts';
const files=new Map(HINO_ELECTRICAL_REVIEW_FILES.map(file=>[file,readFileSync(new URL('../../../'+file,import.meta.url),'utf8')]));
const index=buildHinoElectricalReview(files);
const {values}=parseArgs({options:{scope:{type:'string'},ecu:{type:'string'},code:{type:'string'},'include-held':{type:'boolean',default:false}},strict:true,allowPositionals:false});
if(values.scope!==undefined||values.ecu!==undefined||values.code!==undefined||values['include-held']){
 if(!values.scope)throw Error('Exact --scope required');
 console.log(JSON.stringify({audience:'internal-editorial',publicationReady:false,pinoutVerified:false,serviceLimit:false,routeAuthority:false,observations:findHinoElectricalReview(index,{scope:values.scope,ecu:values.ecu,code:values.code,includeHeld:values['include-held']})},null,2));
}else console.log(JSON.stringify(summarizeHinoElectricalReview(index),null,2));
