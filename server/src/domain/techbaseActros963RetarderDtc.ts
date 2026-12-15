import type {TechDocument} from './techbase.ts';

const description={
 air:'Код касается снабжения A11 сжатым воздухом; порог давления и место ограничения из кода не следуют.',
 bus:'A11 записал состояние CAN; по одному событию не локализуйте физический участок шины.',
 temperature:'В листе кодов указан B907. На обзоре B3H указан B933; их взаимозаменяемость и положение B907 не подтверждены.',
 rcm:'Событие внутри блока A11, не указание на конкретную неисправную деталь ретардера.',
 pressure:'Номер и место датчика давления в этой строке WIS не указаны. Не переносить на B907, B933 или датчик другой системы.',
 external:'WIS называет цепь внешнего переключающего клапана. Нет доказательства, что это внутренний клапан 7 или клапан 4.',
 cpc:'A11 получил недостоверное сообщение A3 CPC. Одно сообщение не доказывает неисправность CPC.',
 abs:'A11 не получил сообщение от A10 (четырёхканальный ABS). Не подставлять A10b/Wabco или A10c/Knorr без сверки исполнения.',
};
const airCheck='Оцените штатные предупреждения, сохраните отчёт A11 и состояние других систем. Не отсоединяйте магистрали и не подавайте воздух напрямую.';
const canCheck='Сохраните время и статус события. Сопоставьте доступность и коды прочих ЭБУ; место повреждения подтверждайте схемой исполнения, не заменой по одному коду.';
const sensorCheck='Сохраните значение и статус в A11. Сверьте обозначение по заводской схеме исполнения. Не размыкайте горячий контур и не подавайте неизвестное напряжение.';
const internalCheck='Сохраните отчёт и события питания вокруг сбоя. Не изменяйте кодировку и не стирайте историю до выяснения причины.';
const extCheck='После остановки сохраните отчёт и маркировку. Не включайте клапан напрямую; название узла подтвердите по схеме своего варианта.';
const rows=[
 ['410401','air','A11 · подача воздуха','Нарушена подача воздуха',airCheck],
 ['7F020A','bus','CAN A11','Состояние bus-off',canCheck],
 ['B90B02','temperature','B907 · цепь сигнала','Ненадёжный контакт линии',sensorCheck],
 ['B90B04','temperature','B907 · цепь сигнала','КЗ на массу',sensorCheck],
 ['B90B05','temperature','B907 · цепь сигнала','Обрыв или КЗ на плюс',sensorCheck],
 ['BB0B0C','rcm','A11 RCM','Внутренняя ошибка блока',internalCheck],
 ['BB0B0E','rcm','A11 RCM','Сброс сторожевым таймером',internalCheck],
 ['C60B02','pressure','Датчик давления RCM','Недостоверный сигнал',sensorCheck],
 ['C60B03','pressure','Датчик давления RCM','КЗ на плюс',sensorCheck],
 ['C60B04','pressure','Датчик давления RCM','Обрыв или КЗ на массу',sensorCheck],
 ['C60B0C','pressure','Датчик давления RCM','Ошибка исправности датчика',sensorCheck],
 ['C70B0A','bus','Провода CAN A11','КЗ или обрыв линий CAN',canCheck],
 ['E90204','external','Внешний переключающий клапан','КЗ на массу',extCheck],
 ['E90205','external','Внешний переключающий клапан','Обрыв или КЗ на плюс',extCheck],
 ['EC0B02','cpc','A3 CPC · сообщение в A11','Недостоверное сообщение CAN',canCheck],
 ['ED0B0A','abs','A10 ABS · сообщение в A11','Нет сообщения CAN',canCheck],
] as const;
export type ActrosRetarderDtcMode=typeof rows[number][1];
const groupLabel={
 air:'Воздух и входы RCM',bus:'Сеть и сообщения CAN',temperature:'Датчики и цепи RCM',rcm:'Состояния блока RCM',
 pressure:'Датчики и цепи RCM',external:'Внешний клапан',cpc:'Сеть и сообщения CAN',abs:'Сеть и сообщения CAN',
} as const;
export const ACTROS_963_RETARDER_DTC:readonly TechDocument[]=rows.map(([code,mode,node,event,checks])=>{
 const id='actros-963-b3h-rcm-'+code.toLowerCase(),group=groupLabel[mode];
 return {id,title:`Actros 963 · RCM ${code}: ${node} · ${event}`,
  kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'Ретардер · коды A11',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:'Только ранний Actros BM963 с водяным B3H, A11 RCM и подтверждённым совпадением блока. Не переносить на другой ретардер, MP3 или BM964.',
  materialDiagnosticKey:{ecu:'A11',code},
  materialStructure:{version:'r1',block:{id:'actros-b3h-rcm-'+(['bus','cpc','abs'].includes(mode)?'messages':['pressure','temperature'].includes(mode)?'sensors':mode),label:group},
   component:{id,label:code+' · '+node},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:`actros-963-rcm-dtc-${mode}`,
   caption:'Авторская функциональная карта. Не положение повреждения, не распиновка и не трасса.',
   path:['A11 · RCM',node,event],
   notes:{purpose:node+': '+event.toLowerCase()+'.',placement:description[mode],checks,
    signal:'Номиналы, контакты, артикул и замены по этой строке не подтверждены.'}},
 };
});
