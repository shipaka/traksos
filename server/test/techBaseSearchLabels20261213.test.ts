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

test('door DTC qualification preserves the logging ECU, including reversed words',()=>{
 const make=(ecu:'A16'|'A17')=>({
  title:`Actros · ${ecu} 40F0E3`,system:'Двери · A16 и A17',source:'OEM',models:['Actros MP4'],
  materialDiagnosticKey:{ecu,code:'40F0E3'}
 });
 const left=make('A16'),right=make('A17');
 const prose={...left,materialDiagnosticKey:undefined};
 for(const q of ['A16 40F0E3','40F0E3 / A16','a16:40f0e3']){
  assert.equal(materialSearchMatches(q,left),true,q);
  assert.equal(materialSearchMatches(q,right)||materialSearchMatches(q,prose),false,q);
 }
 for(const q of ['A17 40F0E3','40F0E3 / A17','40f0e3-A17']){
  assert.equal(materialSearchMatches(q,right),true,q);
  assert.equal(materialSearchMatches(q,left),false,q);
 }
 for(const q of ['40F0E3','Actros MP4']){
  assert.equal(materialSearchMatches(q,left)&&materialSearchMatches(q,right),true,q);
 }
});
