import type {TechDocument} from './techbase.ts';
const functions=[
 ['inputs','A26 · сигналы для управления демпфированием','В BM963 блок A26 исполняет алгоритм WR. Схема показывает участников обмена, не проводку и не распиновку.', 'В показанном 963.403 4×2/A1A A26 учитывает ход подвески B24/B25/B27, давление B20/B21, скорость P1 и статусы EBS, ESP и A5. B27 не выводить как обязательный для любого S1F.', 'Сверьте комплектацию и отчёты соседних блоков. Ошибка связи не подтверждает отказ амортизатора.','A26 · от входов к оси'],
 ['fallback','S1F · резервное демпфирование','Пропорциональные клапаны относятся к амортизаторам. Заводская карта не устанавливает точки измерения тока или номера контактов.', 'При отсутствии управляющего тока или уходе ниже описанной границы система переходит к демпфированию по серийной характеристике. При отказе амортизатора описан резерв амортизаторов соответствующей оси. Это не гарантия безопасного движения.', 'Сохраните предупреждения и данные A26. Не отключайте клапаны, не подавайте ток и не провоцируйте крен для проверки.','Резерв · характеристика оси'],
] as const;
export type ActrosRollControlKey=typeof functions[number][0];
const system='Пневмоподвеска · регулировка крена';
export const ACTROS_963_ROLL_CONTROL:readonly TechDocument[]=[
 ...functions.map<TechDocument>(([key,title,placement,purpose,checks,label])=>{
  const id='actros-963-roll-'+key;
  return {id,title:'Actros 963 · '+title,kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],
   modelYearFrom:2011,componentMake:null,system,type:'diagnostics',language:'RU',source:'Документация производителя',
   access:'open',applicability:'model',reviewedOn:'2026-12-15',
   warning:'Ранний Actros BM963 с S1F по Daimler 09/2011. Состав датчиков уточняйте по шасси; не переносить на ESP или систему выравнивания без S1F.',
   materialStructure:{version:'r1',block:{id:'actros-963-roll-logic',label:'Связи и режимы S1F'},component:{id,label:title},
    coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
   ...(key==='fallback'?{materialParameters:{version:'r1',rows:[{label:'Граница тока для перехода к базовому демпфированию',value:'700',unit:'мА',
    condition:'GF32.34-W-0006H: ниже этой границы или без питания. Это описание алгоритма, не заданный ток для проверки.'}]}}:{}),
   illustratedMaterial:{status:'approved',version:'r1',placementSketch:`actros-roll-control-${key}` as const,
    caption:'Авторская функциональная карта. Не проводка, распиновка или процедура проверки.',
    path:['Actros 963 · S1F','Связи и режимы S1F',label],notes:{purpose,placement,checks,signal:'Артикулы, аналоги и номера контактов не подтверждены.'}},
  };
 }),
];
