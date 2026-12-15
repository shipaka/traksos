import type {TechDocument} from './techbase.ts';
const groups={
 '38507':'cab','38508':'cab','4dr02':'rear-cab','4dr03':'rear-cab','1ls02':'bulkhead','5jr02':'harness',
 'bbec-1a':'dashboard','bbec-2a':'dashboard','33816':'batteries','33841':'batteries',
 'jost-sk36':'fifth','jost-42-sensoric':'fifth','rockinger-400':'coupling','rockinger-430':'coupling','13302-trailer':'sockets','62649-climate':'climate',
} as const;
export type RenaultTKey=keyof typeof groups;
const parameters:Partial<Record<RenaultTKey,readonly (readonly [string,string,string,string])[]>>={
 '4dr03':[['Паспортное питание','24','В','По листу 4DR03, не напряжение на контакте.'],['Паспортная мощность','16','Вт','По листу 4DR03, не номинал защиты.']],
 '1ls02':[['Размер проёма','около 80 × 160','мм','Вариант прохода 1LS02, не инструкция по сверлению.']],
 '5jr02':[['Линии CAN','2','провода','Витая пара в составе опции, без распиновки.'],['Сигнальные линии','9','проводов','В составе подготовленного заводского жгута.'],['Линии питания','3','провода','В составе подготовленного заводского жгута, не допуск по току.']],
 'bbec-2a':[['Питание до вынимания ключа','30','А','Линия 24 В BBEC 2A; значение из спецификации, не измерение.'],['Питание до отключения брелоком','20','А','Отдельная линия 24 В BBEC 2A.']],
 'bbec-1a':[['Выходы обычных переключателей','6','выходов','Исполнение BBEC 1A с ноября 2023, не год автомобиля.'],['Выходы гибких кнопок','3','выхода','Исполнение BBEC 1A с ноября 2023.']],
 '33816':[['Ёмкость по спецификации','225','А·ч','Только штатный комплект 33816, не измерение батареи.']],
 '33841':[['Основная группа','210','А·ч','Две основные гелевые батареи, не суммировать с пусковой группой.'],['Пусковая группа','75','А·ч','Выделенные пусковые батареи 33841.']],
 'jost-sk36':[['Масса седла','120','кг','1HE06 по листу; не допустимая масса полуприцепа.'],['Шкворень','2','дюйма','Паспортный размер 1HE06, не разрешение на замену.']],
 'jost-42-sensoric':[['Датчики Sensoric','3','датчика','Только вариант 1HE15 или 1HE16.']],
 'rockinger-400':[['Кольцо','40','мм','60237; тип и совместимость сверять по табличке.'],['Масса муфты','35','кг','60237, не допустимая масса прицепа.']],
 'rockinger-430':[['Кольцо','40','мм','60239; тип и совместимость сверять по табличке.'],['Масса муфты','52','кг','60239, не допустимая масса прицепа.']],
 '13302-trailer':[['Кабель','4,2','м','Паспортная длина при растяжении, не допустимый провис.']],
};
export function renaultTStructure(key:RenaultTKey,id:string,title:string):Pick<TechDocument,'materialStructure'|'materialParameters'>{
 const rows=parameters[key];
 const blockLabels={cab:'Потолок и спальник','rear-cab':'Верхние фонари','bulkhead':'Проход из кабины','harness':'Жгут на раму','dashboard':'Панель BBEC','batteries':'Аккумуляторный отсек','fifth':'Седло на раме','coupling':'Задняя поперечина','sockets':'Держатель разъёмов','climate':'Фильтрация и управление'};
 const group=groups[key];
 return {materialStructure:{version:'r1',block:{id:'renault-t-'+group,label:blockLabels[group]},component:{id,label:title},
   coverage:{location:key==='33816'?'unconfirmed':'confirmed',diagram:'functional',parameters:rows?'confirmed':'unconfirmed'}},
   ...(rows?{materialParameters:{version:'r1',rows:rows.map(([label,value,unit,condition])=>({label,value,unit,condition}))}}:{})};
}
