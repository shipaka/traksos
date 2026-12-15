import type {TechDocument} from './techbase.ts';
export type ActrosCpcPedalMode='supply'|'signal'|'movement';
const prefix='actros-963-cpc-b44-';
const system='Двигатель и трансмиссия · A3 CPC';
const warning='Ранний Actros BM963 с A3 CPC и B44: сверить блок, редакцию диагностики и исполнение. Не переносить на MP3, BM964 или другой педальный узел.';
const safe='Сохраните отчёт CPC и проверяйте на неподвижной машине. ';
const circuit=safe+'По схеме своей машины сверьте разъём и цепь. Не перемыкайте контакты и не подавайте внешнее напряжение.';
const signal=safe+'Сравните оба показания B44 в штатной диагностике. Ищите скачки и выпадения, а не универсальный номинал. Отдельно проверьте разъём.';
const movement=safe+'При выключенном двигателе проверьте, ничто ли не ограничивает возврат педали. При заедании не продолжайте движение до проверки.';
export const actrosCpcPedalRows=[
 ['0BF0E3','supply','Линия массы замкнута на плюс',circuit],
 ['0BF0E4','supply','Цепь питания замкнута на массу',circuit],
 ['0DF0E3','supply','Линия массы замкнута на плюс',circuit],
 ['0DF0E4','supply','Цепь питания замкнута на массу',circuit],
 ['2E0207','movement','Не распознано положение отпущенной педали',movement+' Сам код не доказывает заедание.'],
 ['3F0A08','signal','Сигнал 2: обрыв либо КЗ на плюс или массу',signal+' Проверяется цепь сигнала 2.'],
 ['5B0002','signal','CPC отметил неисправность B44',signal+' Не приговаривайте датчик до проверки условий события и проводки.'],
 ['5B0007','movement','Механическое повреждение или заедание B44',movement],
 ['5B0008','signal','Сигнал 1: обрыв либо КЗ на плюс или массу',signal+' Проверяется цепь сигнала 1.'],
 ['5B000C','signal','Недостоверные значения B44',signal],
 ['5B000D','signal','Процедура адаптации не выполнена или завершилась ошибкой',safe+'Сверьте статус и применимость узла по документации. Не запускайте обучение наугад и не стирайте исходный отчёт.'],
 ['AFFFEC','signal','CPC отметил неисправность B44',signal+' Это отдельный идентификатор; замену датчика код сам по себе не подтверждает.'],
 ['B0FFEE','movement','Педаль не возвращается в исходное положение',movement],
] as const satisfies readonly [string,ActrosCpcPedalMode,string,string][];
const groups={supply:'Питание и масса B44',signal:'Сигналы и состояние B44',movement:'Педаль и механический возврат'} as const;
const placements={
 supply:'B44 относится к педали акселератора. A3 расположен в электронном отсеке со стороны пассажира. Для пар 0B/0D номер канала источником не подтверждён.',
 signal:'B44 относится к педали акселератора. A3 расположен в электронном отсеке со стороны пассажира. Сигналы 1 и 2 различаются в строках 5B0008 и 3F0A08.',
 movement:'Педаль акселератора в зоне ног водителя. Положение крепежа и траектория хода зависят от исполнения.',
} as const;
const core={kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,system,
 type:'diagnostics',language:'RU',source:'Документация производителя',access:'open',applicability:'model',reviewedOn:'2026-12-15',warning} as const;
export const ACTROS_963_CPC_PEDAL:readonly TechDocument[]=[
 {...core,models:[...core.models],id:prefix+'node',title:'Actros 963 · B44 — педаль акселератора и связь с A3 CPC',
  materialStructure:{version:'r1',block:{id:prefix+'overview',label:'Педальный узел B44'},component:{id:prefix+'node',label:'Педаль акселератора B44'},
   coverage:{location:'confirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:'actros-963-cpc-pedal-signal',caption:'Авторская схема двух сигналов B44; не трасса жгута и не распиновка.',
   path:['Кабина · педаль B44','Два сигнала положения','Электронный отсек · A3 CPC'],
   notes:{purpose:'Педальный узел сообщает CPC положение акселератора. Разделяйте питание, отдельные сигналы и механический возврат.',
    placement:placements.signal,signal:'Номиналы, пины, артикул и аналоги для данного исполнения не подтверждены.',checks:signal}}},
 ...actrosCpcPedalRows.map<TechDocument>(([code,mode,event,checks])=>{
  const id=prefix+code.toLowerCase(),group=groups[mode];
  return {...core,models:[...core.models],id,materialDiagnosticKey:{ecu:'A3',code},title:`Actros 963 · A3 CPC ${code}: ${event}`,
   materialStructure:{version:'r1',block:{id:prefix+mode,label:group},component:{id,label:code+' · B44'},coverage:{location:'confirmed',diagram:'functional',parameters:'unconfirmed'}},
   illustratedMaterial:{status:'approved',version:'r1',placementSketch:`actros-963-cpc-pedal-${mode}`,
    caption:'Авторская диагностическая схема. Не распиновка, не точное место короткого замыкания.',
    path:['A3 · CPC',group,'B44 · педаль акселератора'],
    notes:{purpose:event+'.',placement:placements[mode],signal:'Номиналы, пины, артикул и аналоги для данного исполнения не подтверждены.',checks}},
  };
 }),
];
