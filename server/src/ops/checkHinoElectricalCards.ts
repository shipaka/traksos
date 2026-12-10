import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {ELECTRICAL_FILE,MEASUREMENT_FILE,buildHinoElectricalCards,findHinoElectricalCards,summarizeHinoElectricalCards,N04C_VARIANT,E13C_VARIANT} from '../domain/hinoElectricalCards.ts';
const read=(p:string)=>readFileSync(new URL('../../../'+p,import.meta.url),'utf8');
const index=buildHinoElectricalCards(read(ELECTRICAL_FILE),read(MEASUREMENT_FILE));
const {values}=parseArgs({options:{variant:{type:'string'},terminal:{type:'string'},component:{type:'string'},measurement:{type:'string'},'include-held':{type:'boolean',default:false}},strict:true,allowPositionals:false});
if(values.variant!==undefined||values.terminal!==undefined||values.component!==undefined||values.measurement!==undefined||values['include-held']){
 if(values.variant!=='n04c'&&values.variant!=='e13c')throw Error('Exact --variant n04c or e13c required');
 if(values.terminal!==undefined&&!/^\d+$/.test(values.terminal))throw Error('Invalid terminal');
 console.log(JSON.stringify({audience:'internal-editorial',publicationReady:false,pinoutVerified:false,serviceLimit:false,cards:findHinoElectricalCards(index,{variant:values.variant==='n04c'?N04C_VARIANT:E13C_VARIANT,terminal:values.terminal===undefined?undefined:Number(values.terminal),electricalId:values.component,measurementId:values.measurement,includeHeld:values['include-held']})},null,2));
}else console.log(JSON.stringify(summarizeHinoElectricalCards(index),null,2));
