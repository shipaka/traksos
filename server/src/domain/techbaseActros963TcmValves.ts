import type {TechDocument} from './techbase.ts';

const groups=[
 ['00','Y900 y8','Цепь клапана y8','Отдельный код клапана выдвижения цилиндра включения передачи. Он не относится к y9 или датчику хода b2.'],
 ['01','Y900 y7/y8/y10/y13','Общее питание четырёх клапанов','Общая ветвь y7 (делитель), y8 (передача), y10 (ряд) и y13 (диапазоны). Код не выбирает виновный клапан.'],
 ['02','Y900 y6/y9/y12','Общее питание трёх клапанов','Общая ветвь y6 (делитель), y9 (передача) и y12 (диапазоны). Не оставляйте в трактовке только один клапан.'],
 ['03','Y900 y5/y11','Общее питание y5 и y11','WIS указывает ветвь y5 и y11; описание позиционера называет y11 клапаном выбора ряда, текст WIS — цилиндра передач. Связь по обозначению y11, не по спорному названию цилиндра.'],
 ['04','Y900 y1/y2','Общее питание медленного сцепления','Ветвь y1 и y2: медленное замыкание и размыкание сцепления. Код не выделяет клапан и не относится к быстрому режиму y3/y4.'],
 ['05','Y900 y3/y4','Общее питание быстрого сцепления','Ветвь y3 и y4: быстрое замыкание и размыкание сцепления. Код не выбирает клапан и не относится к медленному режиму y1/y2.'],
] as const;
const events=[['3','КЗ на плюс'],['4','КЗ на массу'],['5','Обрыв']] as const;
export type ActrosTcmValveGroup=typeof groups[number][0];
export const ACTROS_963_TCM_VALVES:readonly TechDocument[]=groups.flatMap(([g,target,task,description])=>
 events.map<TechDocument>(([tail,event])=>{
 const code=g+'F6E'+tail,id='actros-963-tcm-valve-'+code.toLowerCase();
 return {id,title:`Actros 963 · TCM ${code}: ${target} · ${event}`,
  kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'КПП 715 · коды A5 TCM',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:'Ранний Actros BM963, КПП 715/G5G, A5 TCM и Y900. Сверьте исполнение. Коды не переносить на GS MP3, MP5 или BM964.',
  materialDiagnosticKey:{ecu:'A5',code},
  materialStructure:{version:'r1',block:{id:'actros-tcm-valve-power',label:'Электрические цепи клапанов Y900'},component:{id,label:code+' · '+target},
   coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:`actros-963-tcm-valve-branch-${g}`,
   caption:'Авторская функциональная карта ветви Y900. Не схема проводки, не точка повреждения, не вид гнёзд.',
   path:['A5 · TCM',target,event],
   notes:{purpose:task+'. A5 записал: '+event.toLowerCase()+'.',placement:description,
    checks:'Сохраните отчёт A5 и сопутствующие коды, сверяйте точную ветвь по схеме исполнения. Не снимайте пневмолинии, не подавайте напряжение и не переключайте принудительно.',
    signal:'Номинальное напряжение, контакты, артикул и аналоги для данного исполнения не подтверждены.'}},
 };
 }));
