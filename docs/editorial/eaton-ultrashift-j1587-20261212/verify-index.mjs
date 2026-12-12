import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const doc=JSON.parse(readFileSync(new URL('index.json',import.meta.url),'utf8'));
assert.equal(doc.status,'editorial_draft_only');
assert.equal(doc.mid,130);
const seen=new Set(),headers=new Set();
let links=0;
function lookup({family,protocol,mid,kind,id,fmi,generation}){
 if(family!==doc.scope||protocol!=='J1587'||mid!==130||!['PID','SID'].includes(kind)||!Number.isInteger(fmi)) return [];
 return doc.rows.filter(([,gen,k,n,ok])=>k===kind&&n===id&&ok.includes(fmi)&&(!generation||!gen||gen===generation));
}
for(const [fc,gen,kind,id,confirmed,held,,section] of doc.rows){
 assert.notEqual(fc,25);
 assert.ok(![94,95,96,97].includes(fc));
 assert.match(section,/^TS4080FC\d+(?:Gen[12])?$/);
 assert.equal(confirmed.some(x=>held.includes(x)),false);
 assert.ok(['PID','SID'].includes(kind));
 for(const fmi of confirmed){
  const query={family:doc.scope,protocol:'J1587',mid:130,kind,id,fmi,generation:gen};
  const key=[kind,id,fmi,section].join(':'); assert.ok(!seen.has(key));seen.add(key);
  assert.ok(lookup(query).some(r=>r[7]===section));
  assert.equal(lookup({...query,protocol:'J1939'}).length,0);
  assert.equal(lookup({...query,mid:3}).length,0);
  assert.equal(lookup({...query,fmi:null}).length,0);
  assert.equal(lookup({...query,family:'Endurant HD'}).length,0);
  links++;
  headers.add([kind,id,fmi].join(':'));
 }
}
const common={family:doc.scope,protocol:'J1587',mid:130};
assert.deepEqual(lookup({...common,kind:'SID',id:18,fmi:9}).map(r=>r[0]),[15]);
assert.deepEqual(lookup({...common,kind:'SID',id:18,fmi:12}).map(r=>r[0]),[85]);
assert.equal(lookup({...common,kind:'SID',id:248,fmi:2}).length,2);
assert.equal(lookup({...common,kind:'SID',id:248,fmi:2,generation:'gen2'}).length,1);
assert.equal(lookup({...common,kind:'PID',id:60,fmi:7}).length,0);
assert.equal(lookup({...common,kind:'SID',id:60,fmi:7})[0][0],71);
assert.equal(headers.size,122);
assert.equal(links,133);
console.log('OK: 122 exact J1587 keys and 133 chapter links; wrong scope, protocol and missing FMI never resolve.');
