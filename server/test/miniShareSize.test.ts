import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedSummary} from '../src/services/miniSharing.ts';
import {miniShareSize,MINI_SHARE_MAX_BYTES,miniJsonBytes} from '../../web/src/screens/miniShareSize.ts';
const base={observedAt:100,vehicle:'TRUCK',maker:'Volvo',model:'FH',blockLabel:'Блок "ЭБУ"',part:'123',format:'UDS',outcome:'PARTIAL',kind:'OFFLINE_IMPORT',details:['строка "1"\n','🚚\\','личное'],location:{lat:1,lon:2},token:'secret'};
test('Mini share size mirrors server allowlist, escaping and structured faults',()=>{
 for(const [format,protocol,scope,code,status] of [
  ['UDS','UDS','BOTH',{format:'UDS',hex:'123ABC'},'STORED'],
  ['J1939_DM1','J1939','ACTIVE',{format:'J1939',spn:123,fmi:4},'ACTIVE'],
  ['J1939_DM2','J1939','STORED',{format:'J1939',spn:123,fmi:4},'STORED'],
  ['J1587','J1587','BOTH',{format:'J1587',mid:128,type:'SID',identifier:4,fmi:3},'UNKNOWN']
 ] as const){
  const payload={...base,format,diagnosticEvidence:{version:1,source:'MANUAL_IMPORT',adapter:{model:'demo'},ecu:{system:'test',protocol},events:[{kind:'READ',at:100,result:'PARTIAL',scope,faults:[{code,status,ecuOccurrence:0},{code,status}]}]}};
  for(const include of [false,true])assert.equal(miniShareSize(payload,[1,0],include),Buffer.byteLength(JSON.stringify(sharedSummary(payload,[0,1],include)),'utf8'));
 }
 assert.equal(miniShareSize({...base,diagnosticEvidence:{}},[0],true),null);
});
test('Mini share permits exactly 100000 serialized bytes and rejects excess, including metadata',()=>{
 const empty={...base,details:['']};
 const overhead=miniShareSize(empty,[0],false)!;
 const equal={...base,details:['a'.repeat(MINI_SHARE_MAX_BYTES-overhead)]};
 assert.equal(miniShareSize(equal,[0],false),MINI_SHARE_MAX_BYTES);
 assert.equal(miniJsonBytes(sharedSummary(equal,[0])),MINI_SHARE_MAX_BYTES);
 const tooLarge={...equal,details:[equal.details[0]+'a']};
 assert.equal(miniShareSize(tooLarge,[0],false),MINI_SHARE_MAX_BYTES+1);
 assert.throws(()=>sharedSummary(tooLarge,[0]));
 const russian={...base,details:Array(7).fill('Я'.repeat(8192))};
 assert.ok(miniShareSize(russian,[0,1,2,3,4,5],false)!<=MINI_SHARE_MAX_BYTES);
 assert.ok(miniShareSize(russian,[0,1,2,3,4,5,6],false)!>MINI_SHARE_MAX_BYTES);
});
