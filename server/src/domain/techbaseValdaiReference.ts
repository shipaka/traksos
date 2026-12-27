import type {TechDocument} from './techbase.ts';

// Selective identity references. Only ordinary facts corroborated by the
// distributor and a dealer's separate published vehicle configuration.
// The second URL is editorial evidence, not a copied catalogue or a fitment rule.
const rows=[
 {key:'valdai-8',label:'Валдай 8',alias:'Valdai 8',primary:'https://stt.ru/catalog/detail/954701.pdf#page=1',secondary:'https://www.avtogaz.ru/models/valdai-8/prom/specifications/',fact:'В документах на бункеровоз и промтоварный фургон совпадают полная масса 7490 кг и формула 4×2.',detail:'Сверить исполнение кузова; обе указанные комплектации не доказывают заводскую применяемость других узлов.'},
 {key:'valdai-12',label:'Валдай 12',alias:'Valdai 12',primary:'https://stt.ru/catalog/detail/957216.pdf#page=1',secondary:'https://www.avtogaz.ru/models/valdai-12/special/evacuators/specifications/',fact:'В спецификациях вакуумной машины и эвакуатора совпадает полная масса: 11990 кг.',detail:'Это совпадение двух исполнений, а не утверждение о всех машинах семейства.'},
 {key:'valdai-18',label:'Валдай 18',alias:'Valdai 18',primary:'https://stt.ru/press-center/news/stt-na-vystavke-zolotaya-niva-27-30-maya',secondary:'https://www.avtogaz.ru/models/valdai-18/euro/specifications/',fact:'В обоих источниках имеется грузовая европлатформа на базе Валдай 18.',detail:'Мощность и прочие параметры конкретного шасси здесь не установлены.'},
 {key:'valdai-45',label:'Валдай 45',alias:'Valdai 45',primary:'https://stt.ru/press-center/news/kompaniya-sovremennye-transportnye-tekhnologii-peredast-123-tyagacha-valdaj-45-perevozchiku-povolzhe-trans',secondary:'https://www.avtogaz.ru/models/valdai-45/tyag/specifications/',fact:'Оба источника относят Валдай 45 к седельным тягачам.',detail:'Не подставлять характеристики версии PRO. Значение мощности требует сверки конкретного двигателя.'},
 {key:'valdai-45-pro',label:'Валдай 45 PRO',alias:'Valdai 45 PRO',primary:'https://stt.ru/press-center/news/stt-peredali-ozon-krupnuyu-partiyu-tyagachey-valday-45-pro',secondary:'https://www.avtogaz.ru/about-company/news/valday-45-pro-ukreplyaet-magistralnye-perevozki-kr/',fact:'Для описанной версии PRO в двух источниках заявлены 490 л. с. и суммарный объём баков до 1040 л.',detail:'Объём указан как верхнее значение, не как фактический запас. Не переносить сведения с Валдай 45 без PRO.'}
] as const;

export const VALDAI_REFERENCE_VARIANTS=rows.map(({key,label,alias})=>({key,label,alias}));
export const VALDAI_FAMILY_REFERENCES:readonly TechDocument[]=rows.map(r=>{
 const id='gaz-'+r.key+'-identity';
 return {id,title:r.label+' · выбор семейства',audience:'master',kind:'truck',vehicleMake:'ГАЗ',componentMake:null,models:[r.label],system:'Обслуживание',type:'service',language:'RU',source:'СТТ; сверка АвтоГАЗ',url:r.primary,access:'open',applicability:'model',reviewedOn:'2026-12-27',
 catalogSearchAliases:[r.label,r.alias],
 catalogFolder:{brand:'gaz',series:r.key,system:'maintenance',block:'general',subtype:'general'},
 warning:'Справка для выбора семейства. Не подтверждает год выпуска, VIN-применимость или совместимость запчастей и диагностики. Только грузовые исполнения.',
 materialStructure:{version:'r1',block:{id:'gaz-valdai-family-identity',label:'Выбор семейства'},component:{id,label:r.label},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
 illustratedMaterial:{status:'approved',version:'r1',caption:'Авторская карта идентификации TrakSOS, не заводская схема.',path:[r.label,'Маркировка шасси','Фактическое оснащение'],
 notes:{purpose:r.fact,placement:'Расположение узлов и диагностических разъёмов не установлено.',signal:r.detail,checks:'Сверить документы автомобиля и установленное оборудование. Дополнительный источник: '+r.secondary}}
 };
});
