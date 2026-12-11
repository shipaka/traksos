import test from 'node:test';
import assert from 'node:assert/strict';
import {materialSearchMatches,dtcEmptyState,dtcAssociationPrefix} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';

test('material query includes the visible vehicle and component makes without changing exact DTC parsing',()=>{
 const material={title:'Canter TF — руководство',system:'Двигатель',source:'Руководство',models:['Canter TF'],vehicleMake:'Mitsubishi Fuso',componentMake:'Denso'};
 assert.equal(materialSearchMatches(' Mitsubishi Fuso ',material),true);
 assert.equal(materialSearchMatches('Canter TF - руководство',material),true);
 assert.equal(materialSearchMatches('denso',material),true);
 assert.equal(materialSearchMatches('Scania',material),false);
});
test('non-empty catalogue with a now empty later page is not reported as absence of codes',()=>{
 assert.equal(dtcEmptyState(2,1,0),'page_changed');
 assert.equal(dtcEmptyState(1,0,0),'no_codes');
 assert.equal(dtcEmptyState(2,0,0),'no_codes');
 assert.equal(dtcEmptyState(2,51,1),'results');
});
test('labels distinguish model applicability, selected system, and other systems',()=>{
 assert.match(dtcAssociationPrefix(true,true,'Система A',{selected:true,system:'Система A'}),/выбранной системой/);
 assert.match(dtcAssociationPrefix(true,true,'Система B',{selected:true,system:'Система A'}),/другая система/);
 assert.match(dtcAssociationPrefix(true,true,'Система A',{selected:true}),/группа недоступна/);
 assert.match(dtcAssociationPrefix(true,false,'Система A',{selected:true,system:'Система A'}),/Другая применимость/);
 assert.equal(dtcAssociationPrefix(false,false,'Система B',{selected:true,system:'Система A'}),'');
});
