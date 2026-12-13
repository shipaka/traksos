import test from 'node:test';
import assert from 'node:assert/strict';
import {materialSearchMatches,dtcAssociationPrefix,exactSpnFmi} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';

test('material query includes both visible equipment makers without changing exact DTC parsing',()=>{
 const material={title:'Canter TF — руководство',system:'Двигатель',source:'Руководство',models:['Canter TF'],vehicleMake:'Mitsubishi Fuso',componentMake:'Denso'};
 for(const value of [' Mitsubishi    Fuso ','Canter TF - руководство','denso','двигатель'])assert.equal(materialSearchMatches(value,material),true,value);
 assert.equal(materialSearchMatches('Scania',material),false);
 assert.equal(materialSearchMatches('Denso',{...material,vehicleMake:null}),true);
 assert.equal(exactSpnFmi('00110','00'),'110:0');
 assert.equal(exactSpnFmi('110','32'),'');
});
test('code association distinguishes model, system, unknown scope and unfiltered results',()=>{
 assert.match(dtcAssociationPrefix(true,true,'Двигатель',true,'Двигатель'),/выбранной системой/);
 assert.match(dtcAssociationPrefix(true,true,'Освещение',true,'Двигатель'),/другая система/);
 assert.match(dtcAssociationPrefix(true,false,'Двигатель',true,'Двигатель'),/Другая применимость/);
 assert.match(dtcAssociationPrefix(true,true,'Двигатель',true,undefined),/группа недоступна/);
 assert.match(dtcAssociationPrefix(true,true,'',true,null),/система не подтверждена/);
 assert.equal(dtcAssociationPrefix(false,true,'Двигатель',false,undefined),'');
 assert.equal(dtcAssociationPrefix(false,true,'Двигатель',true,'Двигатель'),'Выбранная система: ');
});
