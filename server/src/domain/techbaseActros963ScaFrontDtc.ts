import type {TechDocument} from './techbase.ts';
export type ActrosScaFrontDtcKey="f6f1e3"|"f6f1e4"|"f6f1e5"|"f8f1e3"|"f8f1e4"|"f8f1e5"|"f7f1e4"|"f7f1f5"|"f9f1e4"|"f9f1f5"|"fcf1e4"|"fcf1f5"|"fdf1e4"|"fdf1f5"|"fef1e5"|"fff1e5";
type Entry={code:string;key:ActrosScaFrontDtcKey;side:'L'|'R';group:'low'|'high'|'fog'|'drl';component:string;event:string;function:string};
const rows:readonly Entry[]=[
 {"code":"F6F1E3","key":"f6f1e3","side":"L","group":"low","component":"E5e1","event":"КЗ на плюс","function":"ближний свет"},
 {"code":"F6F1E4","key":"f6f1e4","side":"L","group":"low","component":"E5e1","event":"КЗ на массу","function":"ближний свет"},
 {"code":"F6F1E5","key":"f6f1e5","side":"L","group":"low","component":"E5e1","event":"Обрыв","function":"ближний свет"},
 {"code":"F8F1E3","key":"f8f1e3","side":"R","group":"low","component":"E6e1","event":"КЗ на плюс","function":"ближний свет"},
 {"code":"F8F1E4","key":"f8f1e4","side":"R","group":"low","component":"E6e1","event":"КЗ на массу","function":"ближний свет"},
 {"code":"F8F1E5","key":"f8f1e5","side":"R","group":"low","component":"E6e1","event":"Обрыв","function":"ближний свет"},
 {"code":"F7F1E4","key":"f7f1e4","side":"L","group":"high","component":"E5e2","event":"КЗ на массу","function":"дальний свет"},
 {"code":"F7F1F5","key":"f7f1f5","side":"L","group":"high","component":"E5e2","event":"Обрыв","function":"дальний свет"},
 {"code":"F9F1E4","key":"f9f1e4","side":"R","group":"high","component":"E6e2","event":"КЗ на массу","function":"дальний свет"},
 {"code":"F9F1F5","key":"f9f1f5","side":"R","group":"high","component":"E6e2","event":"Обрыв","function":"дальний свет"},
 {"code":"FCF1E4","key":"fcf1e4","side":"L","group":"fog","component":"E50e1","event":"КЗ на массу","function":"противотуманная фара"},
 {"code":"FCF1F5","key":"fcf1f5","side":"L","group":"fog","component":"E50e1","event":"Обрыв","function":"противотуманная фара"},
 {"code":"FDF1E4","key":"fdf1e4","side":"R","group":"fog","component":"E51e1","event":"КЗ на массу","function":"противотуманная фара"},
 {"code":"FDF1F5","key":"fdf1f5","side":"R","group":"fog","component":"E51e1","event":"Обрыв","function":"противотуманная фара"},
 {"code":"FEF1E5","key":"fef1e5","side":"L","group":"drl","component":"E5e5 / E50e2","event":"Обрыв","function":"ДХО"},
 {"code":"FFF1E5","key":"fff1e5","side":"R","group":"drl","component":"E6e5 / E51e2","event":"Обрыв","function":"ДХО"}
];
const blocks={low:'Ближний свет',high:'Дальний свет',fog:'Противотуманные фары',drl:'Дневные ходовые огни'};
export const ACTROS_963_SCA_FRONT_DTC:readonly TechDocument[]=rows.map<TechDocument>(r=>{
 const id=`actros-sca-front-dtc-${r.key}` as const;
 const side=r.side==='L'?'Слева':'Справа',drl=r.group==='drl',name=side+' · '+r.function;
 return {id,title:`Actros 963 · SCA ${r.code}: ${name} · ${r.event}`,kind:'truck',audience:'master',
  vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'Переднее освещение · коды A7 SCA',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:'Только Actros BM963 с отдельным A7 SCA и соответствующей редакцией WIS AD00.19-W-5003-31H. Не переносить на единый SAM, A8 SCH, MP3 или MP5.',
  materialStructure:{version:'r1',block:{id:'actros-sca-front-'+r.group,label:blocks[r.group]},
    component:{id,label:r.code+' · '+name},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:id,
   caption:'Функциональный ориентир передней оптики. Сторона указана по ходу движения, вид спереди. Не схема проводки или место обрыва.',
   path:['A7 · SCA',name,r.component],
   notes:{purpose:'A7 записал «'+r.event+'» по цепи '+r.component+'. Это не доказательство неисправности лампы или блока.',
    placement:drl?'WIS даёт два обозначения через «или». По коду нельзя выбрать один корпус или утверждать отказ обоих. Сверьте исполнение.':'Место повреждения из кода неизвестно; связанная карта показывает только зону сборки.',
    signal:'Номиналы, тип лампы, распиновка, артикул и аналоги для данного исполнения не подтверждены.',
    checks:drl?'Сохраните отчёт A7. Определите, в какой сборке находятся ДХО данной машины. Проверяйте соответствующую цепь по схеме исполнения, не заменяя оба узла по одному коду.':'Сохраните статус A7; сверьте функцию и сторону. Начните со штатной проверки светотехники и осмотра доступного разъёма при выключенном свете. Питание напрямую не подавать.'}},
 };
});
