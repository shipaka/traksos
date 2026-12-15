import type {TechDocument} from './techbase.ts';
export type ActrosDoorDtcKey="a16-40f0e3"|"a16-40f0e4"|"a16-40f0e5"|"a16-54f0e3"|"a16-54f0e4"|"a16-54f0e5"|"a16-60f0e3"|"a16-60f0e4"|"a16-60f0e5"|"a16-70f0e5"|"a17-40f0e3"|"a17-40f0e4"|"a17-40f0e5"|"a17-54f0e3"|"a17-54f0e4"|"a17-54f0e5"|"a17-60f0e3"|"a17-60f0e4"|"a17-60f0e5"|"a17-70f0e5";
type Entry={code:string;key:ActrosDoorDtcKey;ecu:'A16'|'A17';role:string;group:'motor'|'heater'|'lamp'|'switch';target:string;event:string;eventKind:string;function:string;doc:string};
const rows:readonly Entry[]=[
 {"code":"40F0E3","key":"a16-40f0e3","ecu":"A16","role":"водителя","group":"motor","target":"M3","event":"КЗ на плюс","eventKind":"plus","function":"привод стекла","doc":"12H"},
 {"code":"40F0E4","key":"a16-40f0e4","ecu":"A16","role":"водителя","group":"motor","target":"M3","event":"КЗ на массу","eventKind":"ground","function":"привод стекла","doc":"12H"},
 {"code":"40F0E5","key":"a16-40f0e5","ecu":"A16","role":"водителя","group":"motor","target":"M3","event":"Обрыв","eventKind":"open","function":"привод стекла","doc":"12H"},
 {"code":"54F0E3","key":"a16-54f0e3","ecu":"A16","role":"водителя","group":"heater","target":"R904","event":"КЗ на плюс","eventKind":"plus","function":"нагрев зеркала","doc":"12H"},
 {"code":"54F0E4","key":"a16-54f0e4","ecu":"A16","role":"водителя","group":"heater","target":"R904","event":"КЗ на массу","eventKind":"ground","function":"нагрев зеркала","doc":"12H"},
 {"code":"54F0E5","key":"a16-54f0e5","ecu":"A16","role":"водителя","group":"heater","target":"R904","event":"Обрыв","eventKind":"open","function":"нагрев зеркала","doc":"12H"},
 {"code":"60F0E3","key":"a16-60f0e3","ecu":"A16","role":"водителя","group":"lamp","target":"E27","event":"КЗ на плюс","eventKind":"plus","function":"подсветка двери","doc":"12H"},
 {"code":"60F0E4","key":"a16-60f0e4","ecu":"A16","role":"водителя","group":"lamp","target":"E27","event":"КЗ на массу","eventKind":"ground","function":"подсветка двери","doc":"12H"},
 {"code":"60F0E5","key":"a16-60f0e5","ecu":"A16","role":"водителя","group":"lamp","target":"E27","event":"Обрыв","eventKind":"open","function":"подсветка двери","doc":"12H"},
 {"code":"70F0E5","key":"a16-70f0e5","ecu":"A16","role":"водителя","group":"switch","target":"A28","event":"Обрыв или КЗ","eventKind":"open-short","function":"панель кнопок","doc":"12H"},
 {"code":"40F0E3","key":"a17-40f0e3","ecu":"A17","role":"пассажира","group":"motor","target":"M4","event":"КЗ на плюс","eventKind":"plus","function":"привод стекла","doc":"11H"},
 {"code":"40F0E4","key":"a17-40f0e4","ecu":"A17","role":"пассажира","group":"motor","target":"M4","event":"КЗ на массу","eventKind":"ground","function":"привод стекла","doc":"11H"},
 {"code":"40F0E5","key":"a17-40f0e5","ecu":"A17","role":"пассажира","group":"motor","target":"M4","event":"Обрыв","eventKind":"open","function":"привод стекла","doc":"11H"},
 {"code":"54F0E3","key":"a17-54f0e3","ecu":"A17","role":"пассажира","group":"heater","target":"R905","event":"КЗ на плюс","eventKind":"plus","function":"нагрев зеркала","doc":"11H"},
 {"code":"54F0E4","key":"a17-54f0e4","ecu":"A17","role":"пассажира","group":"heater","target":"R905","event":"КЗ на массу","eventKind":"ground","function":"нагрев зеркала","doc":"11H"},
 {"code":"54F0E5","key":"a17-54f0e5","ecu":"A17","role":"пассажира","group":"heater","target":"R905","event":"Обрыв","eventKind":"open","function":"нагрев зеркала","doc":"11H"},
 {"code":"60F0E3","key":"a17-60f0e3","ecu":"A17","role":"пассажира","group":"lamp","target":"E28","event":"КЗ на плюс","eventKind":"plus","function":"подсветка двери","doc":"11H"},
 {"code":"60F0E4","key":"a17-60f0e4","ecu":"A17","role":"пассажира","group":"lamp","target":"E28","event":"КЗ на массу","eventKind":"ground","function":"подсветка двери","doc":"11H"},
 {"code":"60F0E5","key":"a17-60f0e5","ecu":"A17","role":"пассажира","group":"lamp","target":"E28","event":"Обрыв","eventKind":"open","function":"подсветка двери","doc":"11H"},
 {"code":"70F0E5","key":"a17-70f0e5","ecu":"A17","role":"пассажира","group":"switch","target":"A29","event":"Обрыв или КЗ на массу","eventKind":"open-ground","function":"панель кнопок","doc":"11H"}
];
const groups={motor:'Стеклоподъёмник',heater:'Обогрев зеркала',lamp:'Подсветка двери',switch:'Местная панель'};
const checks={
 motor:'Сохраните статус блока и отметьте, работает ли штатное управление при свободном проёме. Не подавайте питание напрямую и не удерживайте стекло руками.',
 heater:'Сверьте вариант зеркал и зафиксируйте, потерян ли нагрев или регулировка. Проверяйте доступный разъём по схеме исполнения, не подключая питание напрямую.',
 lamp:'Уточните, что не работает подсветка двери, а не E53/E54, и сохраните статус блока. Сверьте доступный разъём по схеме исполнения.',
 switch:'Отделите отказ всей местной панели от отказа одной кнопки. Сохраните коды, проверяйте цепь по схеме исполнения; не перемыкайте выводы.',
};
export const ACTROS_963_DOOR_DTC:readonly TechDocument[]=rows.map<TechDocument>(r=>{
 const id=`actros-door-dtc-${r.key}` as const;
 const suffix=r.group==='switch'?(r.ecu==='A16'?'WIS не уточняет тип короткого замыкания.':'WIS уточняет КЗ на массу как одну из двух возможностей.'):'Код не доказывает отказ самого узла.';
 return {id,title:`Actros 963 · ${r.ecu} ${r.code}: ${r.target} · ${r.event}`,kind:'truck',audience:'master',
  vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'Двери кабины · коды A16 и A17',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:`Actros BM963 с ${r.ecu} двери ${r.role}, WIS AD00.19-W-5003-${r.doc}. Не переносить на другой дверной ЭБУ, MP3 или MP5; роль двери не задаёт универсальную сторону.`,
  materialDiagnosticKey:{ecu:r.ecu,code:r.code},
  materialStructure:{version:'r1',block:{id:'actros-door-dtc-'+r.ecu.toLowerCase()+'-'+r.group,label:r.ecu+' · '+groups[r.group]},
    component:{id,label:r.code+' · '+r.target},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:id,
   caption:'Функциональная карта события в дверном блоке. Не трасса жгута, место повреждения или распиновка.',
   path:[r.ecu+' · дверь '+r.role,r.target+' · '+r.function,r.event],
   notes:{purpose:r.ecu+' записал «'+r.event+'» по цепи '+r.target+'. '+suffix,
    placement:'Расположение проверяемого узла смотрите в связанной карте и уточняйте по комплектации; место повреждения по коду не установлено.',
    signal:'Номиналы, распиновка, артикул и аналоги для данного исполнения не подтверждены.',
    checks:checks[r.group]}},
 };
});
