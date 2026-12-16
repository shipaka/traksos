import {MAZ_5440_S_HVAC} from '../src/domain/techbaseMaz5440SHvac.ts';
import {techBaseDirectoryForRoles,techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogModelMatches,materialSearchMatches,dtcAssociationPrefix,exactSpnFmi,type MaterialDiagnosticKey} from '../../web/src/screens/techBaseSearchPresentation20261209.ts';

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

test('qualified climate DTC queries use the exact controller key rather than cross-ECU prose',()=>{
 const base={system:'Климат кабины',source:'Документация производителя',models:['Actros MP4']};
 const make=(title:string,key?:MaterialDiagnosticKey)=>({...base,title,materialDiagnosticKey:key});
 const iac=make('Actros 963 · IAC 21F0E3: Y27',{ecu:'A14',code:'21F0E3'});
 const hvac=make('Actros 963 · HVAC 21F0E3: Y40',{ecu:'A12b',code:'21F0E3'});
 const crossMention=make('Справочная заметка: A14 21F0E3',undefined);
 const wrong=make('Соседний блок упоминает A14 21F0E3',{ecu:'A12b',code:'22F0E3'});
 for(const q of ['A14 21F0E3','21f0e3 / a14',' IAC: 21f0e3 ']){
  assert.equal(materialSearchMatches(q,iac),true,q);
  for(const other of [hvac,crossMention,wrong])assert.equal(materialSearchMatches(q,other),false,q);
 }
 for(const q of ['A12b 21F0E3','HVAC · 21F0E3','21f0e3 — a12b']){
  assert.equal(materialSearchMatches(q,hvac),true,q);
  assert.equal(materialSearchMatches(q,iac),false,q);
 }
 assert.equal(materialSearchMatches('21F0E3',iac),true);
 assert.equal(materialSearchMatches('21F0E3',hvac),true);
 assert.equal(materialSearchMatches('A14 21F0E4',iac),false);
 assert.equal(materialSearchMatches('Actros MP4',hvac),true);
});

test('Actros exact A5 and A11 codes distinguish logging blocks from related modules',()=>{
 const card=(title:string,ecu:MaterialDiagnosticKey['ecu'],code:string)=>({title,system:'Actros',source:'OEM',models:['Actros MP4'],materialDiagnosticKey:{ecu,code}});
 const tcm=card('TCM 00F6E3', 'A5','00F6E3');
 const tcmOld=card('TCM 15F4E3', 'A5','15F4E3');
 const rcm=card('RCM BF000A: Нет сообщения A5 TCM', 'A11','BF000A');
 const wrong=card('Несовместимый блок и ссылка на A5 00F6E3', 'A13','00F6E3');
 for(const q of ['A5 00F6E3','00F6E3 / A5','tcm:00f6e3','00F6E3','A5 — 00F6E3']) {
  assert.equal(materialSearchMatches(q,tcm),true,q);
  if(q!=='00F6E3') assert.equal(materialSearchMatches(q,wrong),false,q);
 }
 for(const q of ['A11 BF000A','BF000A / A11','RCM BF000A','BF000A'])assert.equal(materialSearchMatches(q,rcm),true,q);
 for(const q of ['A5 BF000A','TCM BF000A','A13 BF000A','A11 00F6E3','RCM 00F6E3','A5 00F6E4']) {
  assert.equal(materialSearchMatches(q,tcm)||materialSearchMatches(q,rcm),false,q);
 }
 assert.equal(materialSearchMatches('a5 15f4e3',tcmOld),true);
 assert.equal(materialSearchMatches('a11 15f4e3',tcmOld),false);
 assert.equal(materialSearchMatches('Actros MP4',rcm),true);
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

test('printed Actros controller labels accept equivalent aliases, not conflicting ECUs',()=>{
 const entries=[
  ['A5','TCM','08F6E3'],['A11','RCM','BF000A'],['A12b','HVAC','21F0E3'],
  ['A14','IAC','21F0E3'],['A13','ITH','21F0E3']
 ] as const;
 for(const [ecu,alias,code] of entries){
  const conflicting=ecu==='A5'?'A11':'A5';
  const base={system:'Actros 963',source:'OEM',models:['Actros MP4']};
  const reference={...base,title:`Справка ${ecu}/${alias} ${code}`};
  const card={...base,title:`${alias} ${code}`,materialDiagnosticKey:{ecu,code}};
  const other={...reference,materialDiagnosticKey:{ecu:conflicting as 'A5'|'A11',code}};
  for(const q of [`${ecu}/${alias} ${code}`,`${code} · ${ecu}/${alias}`,`${alias}/${ecu}: ${code.toLowerCase()}`]){
   assert.equal(materialSearchMatches(q,card),true,q);
   assert.equal(materialSearchMatches(q,reference)||materialSearchMatches(q,other),false,q);
  }
  const both=`${ecu}/${conflicting} ${code}`;
  assert.equal(materialSearchMatches(both,{...card,title:both}),false,both);
  assert.equal(materialSearchMatches(code,card),true);
 }
});

test('Ford maintenance search finds a verified code, not a prefix or a cross-brand mention',()=>{
 const record={title:'F-LINE · мотор стеклоочистителей',system:'Предохранители',source:'OEM',models:['F-LINE'],
  vehicleMake:'Ford Trucks',catalogDesignation:{keys:['F19']}};
 for(const value of ['F19','f 19','F‑19','F-LINE: F19','Ford Trucks F‑LINE F19','Ford F-LINE F 19','Форд F-LINE F19'])
  assert.equal(materialSearchMatches(value,record),true,value);
 for(const value of ['F1','F199','R19','F-MAX F19','Actros F19','Ford F-LINE F09'])
  assert.equal(materialSearchMatches(value,record),false,value);
 assert.equal(materialSearchMatches('F-LINE F19',{...record,vehicleMake:'Other'}),false);
 assert.equal(materialSearchMatches('F19',{...record,title:'Напоминание F19',catalogDesignation:{keys:['F199']}}),false);
});

test('MAZ 5440 model aliases preserve the exact series, trim and brand',()=>{
 const listed='5440С5-8580-031';
 for(const text of ['5440C5-8580-031','5440С5-8580-031','МАЗ-5440C5—8580‑031','MAZ 5440C5 - 8580 - 031'])
  assert.equal(catalogModelMatches('МАЗ',listed,text),true,text);
 for(const text of ['5440C5','5440C9-8580-031','5440B5-8580-031','5440C5-8580-030','5440C5-85-80-031'])
  assert.equal(catalogModelMatches('МАЗ',listed,text),false,text);
 assert.equal(catalogModelMatches('МАЗ','5440В9','5440B9'),true);
 assert.equal(catalogModelMatches('МАЗ','5440В9','5440V9'),false);
 assert.equal(catalogModelMatches('Ford Trucks',listed,'5440C5-8580-031'),false);
 const material={title:'Питание кабинного блока',source:'OEM',models:[listed],system:'Питание',vehicleMake:'МАЗ'};
 assert.equal(materialSearchMatches('МАЗ-5440C5-8580-031',material),true);
 assert.equal(materialSearchMatches('5440C5-8580-030',material),false);
 assert.equal(materialSearchMatches('питание',material),true);
});

test('MAZ HVAC aliases index an exact approved card, not an article, DTC or partial match',()=>{
 for(const [text,slug] of [
  [' сум ','controller'],['Пульт СУМ','controller'],['панель  СУМ','controller'],
  ['041000100','controller'],['рисунок 041000100','controller'],
  ['рециркуляция','recirculation'],['заслонка рециркуляции','recirculation'],
  ['НЖП','liquid-heater'],['корпус подогревателя','liquid-heater'],
 ]){
  assert.deepEqual(MAZ_5440_S_HVAC.filter(doc=>materialSearchMatches(text,doc)).map(doc=>doc.id),['maz-5440-s-hvac-'+slug],text);
 }
 for(const doc of MAZ_5440_S_HVAC){
  assert.equal(materialSearchMatches('СУ',doc),materialSearchMatches('СУ',{...doc,catalogSearchAliases:undefined}));
 }
 for(const text of ['НЖ','04100010','артикул 041000100','A12b 041000100','A12b 21F0E3','Er01','Er07','СУМ Er07']){
  assert.ok(MAZ_5440_S_HVAC.every(doc=>!materialSearchMatches(text,doc)),text);
 }
 const id='maz-5440-s-hvac-controller';
 const summary=techBaseDirectoryForRoles(['master'],'master').find(doc=>doc.id===id);
 assert.ok(summary?.catalogSearchAliases?.includes('СУМ'));
 assert.equal(techBaseDirectoryForRoles(['client'],'master').some(doc=>doc.id===id),false);
 assert.equal(techBaseDirectoryForRoles([],undefined).some(doc=>doc.id===id),false);
 const r1=techBaseIllustratedVersionForRoles(['master'],'master',id,'r1');
 assert.ok(r1);
 assert.equal(Object.hasOwn(r1,'catalogSearchAliases'),false);
 assert.match(r1.warning,/номер рисунка РЭ, не артикул/);
 assert.equal(techBaseIllustratedVersionForRoles(['master'],'master',id,'r2'),null);
});

test('Volvo FH4 printed positions match a complete label, not a component-code prefix',()=>{
 const base={title:'Volvo FH4 · F51 · Очиститель',system:'Очистка и омывание ветрового стекла',source:'Документация производителя',models:['FH (4)'],vehicleMake:'Volvo',catalogLiteralCode:'F51'};
 for(const q of ['F51','F 51','Volvo FH4 F51','Вольво FH4 F 51','FH ( 4 ) F51','ветрового стекла','Volvo FH4','FH4','FH (4)']){
  assert.equal(materialSearchMatches(q,base),true,q);
 }
 for(const q of ['F5','F7','F71','F 051','Volvo FH3 F51','A12b 21F0E3']){
  assert.equal(materialSearchMatches(q,base),false,q);
 }
 assert.equal(materialSearchMatches('Volvo FH4 F51',{...base,models:['FH3']}),false);
 assert.equal(materialSearchMatches('FH4 F51',{...base,vehicleMake:'Ford Trucks'}),false);
 assert.equal(materialSearchMatches('F5',{...base,catalogLiteralCode:undefined}),true,'legacy title search is unchanged');
});

test('exact verified lamp designations do not turn part prefixes or DTCs into matches',()=>{
 const card={title:'МАЗ-5440С5/С9 · Боковой габаритный фонарь',system:'Наружное освещение',source:'Документация производителя',
  models:['5440С5'],vehicleMake:'МАЗ',catalogSearchAliases:['4462.3431-05','А 24-21']};
 for(const value of ['4462.3431-05','4462.3431‑05',' а   24–21 '])assert.equal(materialSearchMatches(value,card),true,value);
 for(const value of ['4462.3431','4462.3431-0','А 24-2','A16 40F0E3','F19'])assert.equal(materialSearchMatches(value,card),false,value);
 assert.equal(materialSearchMatches('боковой габаритный',card),true);
});

test('MAZ lower BKA printed fuse, relay and stud labels are exact in either script',()=>{
 const make=(key:string,label=key)=>({title:'МАЗ-5440С5/С9 · '+label+' · назначение',
  system:'Электрооборудование кабины',source:'Документация производителя',
  models:['5440С5'],vehicleMake:'МАЗ',catalogLiteralCode:key});
 const rows=[make('K1','К1'),make('K11','К11'),make('K12','К12'),make('F11'),make('F12'),make('F19'),make('X19')];
 const cases:readonly (readonly [string,string|null])[]=[
  ['К1','K1'],['K1','K1'],['К 11','K11'],['K12','K12'],['Х19','X19'],['X 19','X19'],
  ['F11','F11'],['F 12','F12'],['F1',null],['X1',null],['K01',null],['A16 40F0E3',null],
 ];
 for(const [terms,match] of cases){
  assert.deepEqual(rows.filter(card=>materialSearchMatches(terms,card)).map(card=>card.catalogLiteralCode),match?[match]:[],terms);
 }
 assert.equal(materialSearchMatches('назначение',rows[0]),true);
 assert.equal(materialSearchMatches('К1',{...rows[1],catalogLiteralCode:undefined}),true,'legacy title search is unchanged');
});
