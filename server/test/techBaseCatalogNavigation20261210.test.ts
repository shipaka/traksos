import test from 'node:test';
import assert from 'node:assert/strict';
import {materialSearchMatches,dtcAssociationPrefix} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';

// Preserve the current main implementation; these are the missing focused
// regressions from PR #1025, adapted to the current presentation contract.
test('material query includes both visible makes without cross-make substitution',()=>{
 const material={title:'Canter TF — руководство',system:'Двигатель',source:'Руководство',models:['Canter TF'],vehicleMake:'Mitsubishi Fuso',componentMake:'Denso'};
 assert.equal(materialSearchMatches(' Mitsubishi Fuso ',material),true);
 assert.equal(materialSearchMatches('Canter  TF - руководство',material),true);
 assert.equal(materialSearchMatches('denso',material),true);
 assert.equal(materialSearchMatches('Scania',material),false);
});
test('selected group never turns another or unknown system into a confirmed match',()=>{
 assert.match(dtcAssociationPrefix(true,true,'Система A',true,'Система A'),/выбранной системой/);
 assert.match(dtcAssociationPrefix(true,true,'Система B',true,'Система A'),/другая система/);
 assert.match(dtcAssociationPrefix(true,true,'Система A',true,undefined),/группа недоступна/);
 assert.match(dtcAssociationPrefix(true,true,'',true,null),/система не подтверждена/);
 assert.match(dtcAssociationPrefix(true,false,'Система A',true,'Система A'),/Другая применимость/);
 assert.equal(dtcAssociationPrefix(false,false,'Система B',false,undefined),'');
 assert.match(dtcAssociationPrefix(false,false,'Система A',true,'Система A'),/Выбранная система/);
});
