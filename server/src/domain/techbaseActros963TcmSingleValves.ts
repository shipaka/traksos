import type {TechDocument} from './techbase.ts';
const groups=[
 ['08','y2','Медленное размыкание сцепления','Не подменять соседним y1 или общим питанием: общий код 04F6 относится к паре.'],
 ['09','y4','Быстрое размыкание сцепления','Не подменять y3: 05F6 касается общей ветви быстрого сцепления.'],
 ['0A','y1','Медленное замыкание сцепления','Отдельный код y1, не код всей пары 04F6 и не команда на включение.'],
 ['0B','y3','Быстрое замыкание сцепления','Отдельная цепь y3, не y4 и не вся ветвь 05F6.'],
 ['0C','y13','Выдвижение цилиндра диапазонов','Y900 y13 относится к выдвижению задней группы; не смешивать с обратным ходом y12 или выбором ряда y10.'],
 ['0D','y12','Втягивание цилиндра диапазонов','Y900 y12 относится к обратному движению задней группы; код не относится к y13, делителю или датчику хода b3.'],
] as const;
const shiftGroups=[
 ['0E','y6','Выдвижение делителя','Отдельная цепь выдвижения делителя; y7 относится к обратному ходу, b1 — к измерению хода. 02F6 обозначает другое, общее питание.'],
 ['0F','y7','Втягивание делителя','Отдельная цепь втягивания делителя, не y6 и не общая ветвь 01F6. Не путать с датчиком хода b1.'],
 ['10','y5','Торможение промежуточного вала','Клапан y5 относится к тормозу промежуточного вала. Это не датчик частоты B502 и не общая ветвь y5/y11 с кодами 03F6.'],
 ['11','y8','Выдвижение цилиндра передачи','WIS даёт такую же расшифровку y8 у семейства 00F6. Это разные коды: сохраняйте исходный идентификатор. Причина повторяющейся расшифровки не указана.'],
 ['12','y9','Втягивание цилиндра передачи','Отдельная цепь обратного движения цилиндра включения передачи; не путать с y8 или b2. Группа 02F6 описывает общее питание.'],
 ['13','y10','Выдвижение цилиндра ряда','Речь о цилиндре выбора ряда, а не о выдвижении цилиндра передачи y8 и не о датчике положения b3. Это не общая ветвь 01F6.'],
] as const;
const lastGroups=[
 ['14','y11','Втягивание цилиндра ряда','Речь об отдельном y11. WIS по 14F6 и 17F6 называет цилиндр выбора ряда; расхождение формулировок общей ветви 03F6 не переносить сюда.','14','345'],
 ['15','y9','Втягивание цилиндра передачи','В WIS у 12F6 и 15F6 подтверждена одинаковая расшифровка y9; это отдельные идентификаторы, электрическое или конструктивное различие не указано.','12','345'],
 ['17','y11','Втягивание цилиндра ряда','В WIS эта группа для того же y11 содержит только КЗ на плюс и обрыв. Не достраивать код КЗ на массу из соседней группы 14F6.','14','35'],
 ['18','y10','Выдвижение цилиндра ряда','WIS указывает y10, как у 13F6, но содержит только КЗ на плюс и обрыв. Не добавлять сюда КЗ на массу.','13','35'],
] as const;
const events=[
 ['3','КЗ на плюс','Сохраните отчёт A5. По схеме исполнения проверяйте отдельную линию на связь с плюсовой цепью при обесточивании по процедуре изготовителя.'],
 ['4','КЗ на массу','Сохраните отчёт A5. По схеме исполнения проверяйте отдельную линию на связь с массой при обесточивании по процедуре изготовителя.'],
 ['5','Обрыв','Сохраните отчёт A5. Сверьте целостность линии и разъёма по схеме исполнения; код не доказывает обрыв катушки.'],
] as const;
type ValveRow=(typeof groups|typeof shiftGroups|typeof lastGroups)[number];
export type ActrosTcmSingleValveGroup=Lowercase<typeof groups[number][0]|typeof shiftGroups[number][0]|typeof lastGroups[number][4]>;
function valveCards(data:readonly ValveRow[]):readonly TechDocument[]{return data.flatMap(([stem,valve,task,distinction,sketch,allowed])=>events.filter(([tail])=>!allowed||allowed.includes(tail)).map<TechDocument>(([tail,event,check])=>{
 const code=stem+'F6E'+tail,id='actros-963-tcm-valve-'+code.toLowerCase(), group=(sketch??stem).toLowerCase() as ActrosTcmSingleValveGroup;
 return {id,title:`Actros 963 · TCM ${code}: Y900 ${valve} · ${event}`,kind:'truck',audience:'master',
  vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'КПП 715 · коды A5 TCM',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',
  warning:'Ранний Actros BM963 с PowerShift 3 715/G5G, A5 и Y900 по AD00.19-W-5003-35H. Сверьте исполнение; не применять к MP3/MP5/BM964.',
  materialDiagnosticKey:{ecu:'A5',code},
  materialStructure:{version:'r1',block:{id:'actros-y900-single-valve',label:'Отдельные клапаны Y900'},
   component:{id,label:code+' · Y900 '+valve},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:`actros-963-tcm-valve-branch-${group}` as const,
   caption:'Авторская функциональная схема TrakSOS. Не трассировка и не распиновка.',
   path:['A5 · TCM','Y900 '+valve,event],
   notes:{purpose:task+'. A5 записал: '+event.toLowerCase()+'.',placement:'Клапан внутри позиционера Y900, точная трасса и положение катушки не заданы. '+distinction,
    checks:check+' Не подавайте напряжение и не переключайте клапан вручную.',
    signal:'Номиналы, номера контактов, артикул и аналоги для данного исполнения не приведены.'}},
 };
}));
}
export const ACTROS_963_TCM_SINGLE_VALVES=valveCards(groups);
export const ACTROS_963_TCM_SHIFT_VALVES=valveCards(shiftGroups);
export const ACTROS_963_TCM_LAST_VALVES=valveCards(lastGroups);
