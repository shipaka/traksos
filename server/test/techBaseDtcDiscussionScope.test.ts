import assert from 'node:assert/strict';
import test from 'node:test';
import {dtcIdentity,type PublishedDtc,type DtcApplicability} from '../src/domain/sharedDtcCatalog.ts';
import {matchPublishedDtcDiscussion} from '../src/domain/techBaseDtcDiscussionScope.ts';

const rev='a'.repeat(64),next='b'.repeat(64);
const a:DtcApplicability={id:'link-a',vehicle_kind:'truck',vehicle_make:'Учебный КамАЗ',vehicle_model:'Серия А',
 generation:'Пилот',year_from:2020,year_to:2025,component_variant:'Учебный ЭБУ А',system_name:'Двигатель',evidence_url:'https://example.invalid/a'};
const b:DtcApplicability={...a,id:'link-b',vehicle_model:'Серия Б',component_variant:'Учебный ЭБУ Б'};
function card(association=a,audience:'driver'|'master'='master',revision=rev,ecu='Учебный блок',code='641:2'):PublishedDtc{
 const d={protocol:'J1939',make:'Учебный производитель',ecu,code};
 return {...d,id:dtcIdentity(d),audience,revision,title_en:'QA',title_ru:'Учебная ошибка',detail_en:null,detail_ru:null,
   source_url:'https://example.invalid/manual',source_license:'Fixture',review_state:'approved',applicability:[association]};
}
function forCard(r:PublishedDtc,association=r.applicability[0],year=2022){
 return {audience:r.audience,code:r.code,recordId:r.id,revision:r.revision,associationId:association.id,
   vehicle:{kind:association.vehicle_kind,make:association.vehicle_make,model:association.vehicle_model,
   generation:association.generation,variant:association.component_variant,year}};
}
test('both permitted audiences and a checked editorial revision resolve to one discussion',()=>{
 const x=card(),y=card(a,'driver'),z=card(a,'master',next);
 const key=matchPublishedDtcDiscussion([x],forCard(x));
 assert.match(key??'',/^[a-f0-9]{64}$/);
 assert.equal(matchPublishedDtcDiscussion([y],forCard(y)),key);
 assert.equal(matchPublishedDtcDiscussion([z],forCard(z)),key);
 assert.equal(matchPublishedDtcDiscussion([z],forCard(x)),null);
 assert.equal(matchPublishedDtcDiscussion([y],forCard(x)),null);
});
test('same numeric code on two vehicles or two ECU variants cannot share a discussion',()=>{
 const x=card(),y=card(b),z=card(a,'master',rev,'Другой блок'),other=card(a,'master',rev,'Учебный блок','641:9');
 const keys=[x,y,z,other].map(r=>matchPublishedDtcDiscussion([r],forCard(r)));
 assert.equal(keys.filter(Boolean).length,4);assert.equal(new Set(keys).size,4);
 assert.notEqual(matchPublishedDtcDiscussion([x],forCard(x, a, 2023)),keys[0]);
 assert.equal(matchPublishedDtcDiscussion([x],forCard(x,b)),null);
 assert.equal(matchPublishedDtcDiscussion([other],forCard(x)),null);
});
test('unproven, ambiguous, stale or incorrect context never falls back to another discussion',()=>{
 const x=card();
 const variants=[{...a,evidence_url:''},{...a,component_variant:''},{...a,year_to:null}];
 for(const invalid of variants)assert.equal(matchPublishedDtcDiscussion([card(invalid)],forCard(x)),null);
 assert.equal(matchPublishedDtcDiscussion([{...x,applicability:[a,{...a,id:'duplicate'}]}],forCard(x)),null);
 assert.equal(matchPublishedDtcDiscussion([x],forCard(x,a,2019)),null);
 const wrong=forCard(x);wrong.vehicle.variant='';assert.equal(matchPublishedDtcDiscussion([x],wrong),null);
 assert.equal(matchPublishedDtcDiscussion([],forCard(x)),null);
});
