import test from 'node:test';
import assert from 'node:assert/strict';
import {techStorageKey,validTechPage,validDtcPage,actrosFamilyHint,techDocTypeMatches,boundaryYear} from '../../web/src/screens/techBaseSessionQa20261210.ts';
import {TECHBASE_CATALOG,techBaseForRoles} from '../src/domain/techbase.ts';
test('TechBase drafts are keyed by user, audience and route, and shape is validated',()=>{
 const key=techStorageKey('a','driver','car','page');
 assert.notEqual(key,techStorageKey('b','driver','car','page'));
 assert.notEqual(key,techStorageKey('a','master','car','page'));
 assert.notEqual(key,techStorageKey('a','driver','other','page'));
 const p={view:'codes',vehicleId:'car',kind:'truck',make:'Renault',model:'T',year:'2021',system:'',documentType:'',query:''};
 assert.equal(validTechPage(p),true);assert.equal(validTechPage({...p,view:'unknown'}),false);
 const d={code:'P0087',mode:'exact',spn:'',fmi:'',filter:true,generation:'',variant:'',scopeKey:'scope',submitted:true};
 assert.equal(validDtcPage(d),true);assert.equal(validDtcPage({...d,submitted:'yes'}),false);
});
test('Actros family is an explicit fallback, not an exact generation match',()=>{
 assert.equal(actrosFamilyHint('mercedesbenz','Actros MP3'),true);
 assert.equal(actrosFamilyHint('mercedesbenz','Actros'),false);
 assert.equal(actrosFamilyHint('renault','Actros MP3'),false);
});
test('repair tag preserves diagnostic classification and role boundary',()=>{
 const d=TECHBASE_CATALOG.find(x=>x.id==='zf-ebs31')!;
 assert.equal(techDocTypeMatches(d.id,d.type,'diagnostics'),true);
 assert.equal(techDocTypeMatches(d.id,d.type,'service'),true);
 assert.equal(techDocTypeMatches(d.id,d.type,'wiring'),false);
 assert.equal(techBaseForRoles(['driver']).some(x=>x.id===d.id),false);
 assert.match(d.warning,/североамериканской/);
});
test('Renault Driver Guide boundary year is conditional, not universal fitment',()=>{
 const d=TECHBASE_CATALOG.find(x=>x.id==='renault-driver-new')!;
 assert.equal(d.modelYearFrom,2021);
 assert.equal(boundaryYear(d.id,2021),true);
 assert.equal(boundaryYear(d.id,2022),false);
 assert.match(d.warning,/27-й недели/);assert.match(d.warning,/34-й недели/);
 assert.match(d.warning,/не гарантируется/);
});
