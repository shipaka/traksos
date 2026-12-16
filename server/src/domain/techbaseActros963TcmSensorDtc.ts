import type {TechDocument} from './techbase.ts';
const nodes={
 'y900-b3':['Y900 b3 · выбор ряда','Внутри Y900, на цилиндре выбора ряда. Не датчик включения передачи b2.'],
 'y900-b2':['Y900 b2 · включение передачи','Внутри Y900, на цилиндре включения передачи. Не датчик выбора ряда b3.'],
 'b503':['B503 · ход выжимного','Датчик ввёрнут в корпус центрального пневматического выжимного механизма у первичного вала.'],
 'b504':['B504 · ход группы диапазонов','На заднем модуле диапазонов; на показанной 715.352 ориентир — над выходным фланцем. Не Y900 b1.'],
 'y900-b1':['Y900 b1 · ход делителя','Внутри Y900, на цилиндре делителя. Не датчик диапазонов B504.'],
} as const;
const complex='Обрыв либо КЗ на плюс или массу';
const implausible='Недостоверный сигнал положения';
export const ACTROS_963_TCM_SENSOR_ROWS=[
 ['0CF5E2','y900-b3',implausible,null],['0CF5E5','y900-b3',complex,null],
 ['0DF5E2','y900-b2',implausible,null],['0DF5E5','y900-b2',complex,null],
 ['0EF5E2','b503','Недостоверный PWM-сигнал',1],['0EF5E5','b503',complex,1],
 ['0FF5E2','b504','Нарушена работа датчика',null],['0FF5E3','b504','КЗ на плюс',null],
 ['0FF5E4','b504','КЗ на массу',null],['0FF5E5','b504','Обрыв',null],
 ['10F5E2','y900-b1',implausible,null],['10F5E5','y900-b1',complex,null],
 ['13F5E2','b503','Недостоверный PWM-сигнал',2],['13F5E5','b503',complex,2],
] as const satisfies readonly [string,keyof typeof nodes,string,1|2|null][];
export const ACTROS_963_TCM_SENSOR_DTC:readonly TechDocument[]=ACTROS_963_TCM_SENSOR_ROWS.map(([code,node,event,channel])=>{
 const id='actros-963-tcm-sensor-'+code.toLowerCase(),[subject,placement]=nodes[node];
 const belongs=channel?subject+' · сигнал '+channel:subject;
 const circuit=code.endsWith('E3')||code.endsWith('E4')||code.endsWith('E5');
 return {id,title:`Actros 963 · TCM ${code}: ${belongs} · ${event}`,
  kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'КПП 715 · коды A5 TCM',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:'Ранний Actros BM963, коробка 715 Mercedes PowerShift 3 (G5G), A5 TCM и соответствующий датчик. Модель/год сами по себе не подтверждают исполнение. Не для GS MP3 или BM964.',
  materialDiagnosticKey:{ecu:'A5',code},
  materialStructure:{version:'r1',block:{id:'actros-963-tcm-sensors-'+node,label:subject},component:{id,label:code+' · '+event},
   coverage:{location:node.startsWith('y900')?'unconfirmed':'confirmed',diagram:node.startsWith('y900')?'functional':'physical',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:`actros-963-shift-node-${node}`,
   caption:'Проверенная карта связанного узла. Не распиновка, не точка повреждения и не точное положение жилы.',
   path:['A5 · TCM',belongs,event],
   notes:{purpose:'A5 записал: '+event.toLowerCase()+'. Код не определяет, какая деталь неисправна.',
    placement,signal:channel?'B503, сигнал '+channel+'. Номинальная скважность, контакты и артикул не подтверждены.':'Номиналы, контакты, артикул и аналоги для данного исполнения не подтверждены.',
    checks:'Сохраните отчёт A5 на неподвижной машине. '+(circuit?'Сверьте разъём и точную цепь по схеме исполнения.':node==='b504'?'Сопоставьте штатный статус B504 и сопутствующие коды, не приговаривая датчик по одному сообщению.':'Сопоставьте штатное показание хода и смежные коды; не переносите код общего питания на отдельный датчик.')+' Не включайте исполнительные механизмы напрямую.'}},
 };
});
