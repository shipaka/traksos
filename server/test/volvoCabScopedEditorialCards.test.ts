import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { prepareEditorialPacket } from '../src/domain/sharedDtcEditorial.ts';
const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
const root='../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/';
const v=read(root+'VolvoVecuReference.kt'), e=read(root+'VolvoEcsLightingReference.kt'), c=read(root+'VolvoCabRetarderReference.kt');
const file='volvo-vecu-dash-ecs-lcm.json',raw=read('../data/dtc-candidates/'+file);
const packet=JSON.parse(read('../data/dtc-editorial/volvo-vecu-dash-ecs-lcm-cards.json'));
test('Volvo cab variants retain all 333 archive rows and isolate conflicts',()=>{
 const expected=new Map<string,string>();
 function put(family:string,display:string,desc:string){
  const code=display.replace(/MID (\d+) (PID|SID|PPID|PSID) (\d+) FMI (\d+)/,'MID$1 $2$3 FMI$4');
  const k=family+'|'+code;assert.ok(!expected.has(k),k);expected.set(k,desc);
 }
 for(const m of v.matchAll(/TruckBulletinCode\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)","([^"]+)"\)/g))put(m[1],m[2],m[3]);
 for(const m of e.matchAll(/TruckBulletinCode\(BulletinFamily\.(\w+),"([^"]+)","([^"]+)",\w+\)/g))put(m[1],m[2],m[3]);
 for(const [s,isEcs] of [[e,true],[c,false]] as const){
  for(const m of s.matchAll(/Group\((?:BulletinFamily\.(\w+),)?"([^"]+)","([^"]+)",mapOf\((.*?)\),"([^"]+)"(?:,(\d+))?\)/g)){
   const family=isEcs?'VOLVO_ECS_MID150_SECONDARY':m[1];if(family.includes('222'))continue;
   const mid=isEcs?150:family.includes('140')?140:family.includes('144')?144:216;
   for(const f of m[4].matchAll(/(\d+) to "([^"]+)"/g))put(family,'MID '+mid+' '+m[2]+' FMI '+f[1],m[3]+': '+f[2]);
  }
 }
 assert.equal(expected.size,333);
 const pack=inspectIntake(raw);
 assert.equal(pack.received,333);assert.equal(pack.uniqueIdentities,333);assert.equal(pack.duplicateRows,0);assert.deepEqual(pack.conflictingIdentities,[]);
 const prepared=prepareEditorialPacket(packet,new Map([[file,raw]]));
 assert.equal(prepared.length,333);assert.ok(prepared.every(r=>!r.publicationReady&&r.rightsConfirmationRequired&&r.publicationAudience==='master'));
 for(const [,r] of pack.unique){assert.equal(r.description,expected.get(r.variant+'|'+r.code));assert.equal(r.protocol,'J1587');assert.equal(r.evidence,'candidate');}
 const diagrams=new Set<string>();
 for(const card of packet.cards)for(const l of [card.editorial.ru,card.editorial.en]){
  assert.equal(l.wiring,null);assert.equal(l.location,null);
  const name=l.illustrations.split(' — ')[0];assert.match(name,/^illustrations\/volvo-cab-(vecu|dash|ecs|lcm)\.svg$/);assert.match(read('../data/dtc-editorial/'+name),/^<svg /);diagrams.add(name);
  if(card.variant.includes('SECONDARY'))assert.equal(l.measurements,null);
 }
 assert.equal(diagrams.size,4);
 const find=(variant:string,code:string)=>packet.cards.find((r:any)=>r.variant===variant&&r.code===code);
 assert.match(find('VOLVO_ECS_MID150_SECONDARY','MID150 SID25 FMI3').titleRu,/противоречие/);
 assert.match(find('VOLVO_ECS_MID150_SECONDARY','MID150 SID25 FMI4').editorial.ru.checks,/двум разным компонентам/);
 assert.notEqual(find('VOLVO_VECU_2007_NA','MID144 PPID72 FMI3').expectedDescription,find('VOLVO_MID144_FH_SECONDARY','MID144 PPID72 FMI3').expectedDescription);
 assert.match(find('VOLVO_VECU_2007_NA','MID144 PSID23 FMI3').editorial.ru.checks,/Противоречие источника/);
 assert.match(find('VOLVO_VHD_LCM_2021_NA','MID216 PSID76 FMI5').editorial.ru.checks,/24129243/);
});
