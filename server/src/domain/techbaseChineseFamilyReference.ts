import type {TechDocument} from './techbase.ts';

// Identity only: independently reported ordinary facts, not service data or fitment.
const rows=[
 {brand:'dongfeng',make:'Dongfeng',key:'gx',label:'GX',alias:'Dongfeng GX',primary:'https://dongfeng-cv.ru/news/vozobnovlenie-prodazh-sedelnyh-tyagachej-dongfeng-gx-4times2nbspv-rossii',secondary:'https://reis.zr.ru/article/avtomobili/gruzoviki/sedelnyi-tyagach-dongfeng-gx-dfh-41804kh2-kandidat-na-obnovlenie-parka/',fact:'В двух публикациях описан седельный тягач Dongfeng GX DFH4180 с формулой 4×2.',detail:'Сверить обозначение шасси; GX и GX Pro не считаются взаимозаменяемыми.'},
 {brand:'dongfeng',make:'Dongfeng',key:'gx-pro',label:'GX Pro',alias:'Dongfeng GX Pro',primary:'https://dongfeng-cv.ru/news/dongfeng-predstavil-novye-modeli-kommercheskoj-tehniki-nanbspvystavke-comvex-2025',secondary:'https://www.kolesa.ru/test-drive/evropeiskii-dux-s-kolesnoi-formuloi-42-test-draiv-dongfeng-gx-pro',fact:'В публикациях представлен седельный тягач Dongfeng GX Pro в исполнении 4×2.',detail:'Силовые агрегаты и комплектации различаются; параметры двигателя и коробки здесь не устанавливаются.'},
 {brand:'jac',make:'JAC',key:'n90',label:'N90',alias:'JAC N90',primary:'https://jacrus.ru/jac-n90',secondary:'https://autoreview.ru/articles/gruzoviki-i-avtobusy/devyatitonnyy-jac-n90-vyshel-na-rossiyskiy-rynok',fact:'Дистрибьютор и отраслевое издание указывают полную массу описанного грузового шасси JAC N90 в 9030 кг.',detail:'Масса конкретной надстройки и фактическая грузоподъёмность зависят от исполнения.'},
 {brand:'jac',make:'JAC',key:'n120x',label:'N120X',alias:'JAC N120X',primary:'https://jacrus.ru/jac-n120x',secondary:'https://jac-rus.ru/product/jac-n120x/',fact:'В двух описаниях JAC N120X указана полная масса 11980 кг.',detail:'Не смешивать N120X и N120; сверять конкретное исполнение.'},
 {brand:'faw',make:'FAW',key:'j7',label:'J7',alias:'FAW J7',primary:'https://www.fawtrucks-global.com/EN/Tractor/',secondary:'https://faw74.ru/',fact:'В источниках FAW J7 представлен как седельный тягач.',detail:'Колёсная формула, двигатель и варианты топлива требуют отдельной сверки.'},
 {brand:'faw',make:'FAW',key:'j6l',label:'J6L',alias:'FAW J6L',primary:'https://faw.pro/tech/chassis/shassi-j6l-4x2/',secondary:'https://www.avtomagistral74.ru/catalog/bortovye-avtomobili/bortovoy-avtomobil-faw-j6l-s-kmu-kanglim-1256/',fact:'Опубликованы грузовые исполнения FAW J6L 4×2, в том числе шасси с надстройкой.',detail:'Наличие конкретной надстройки не подтверждает её наличие на другом автомобиле.'}
] as const;

export const CHINESE_REFERENCE_VARIANTS=rows.map(({brand,make,key,label,alias})=>({brand,make,key,label,alias}));
export const CHINESE_FAMILY_REFERENCES:readonly TechDocument[]=rows.map(r=>{
 const id=r.brand+'-'+r.key+'-identity';
 return {id,title:r.alias+' · выбор семейства',audience:'master',kind:'truck',vehicleMake:r.make,componentMake:null,models:[r.label],system:'Обслуживание',type:'service',language:'RU',source:'Публикации производителя или дилера; независимая сверка',url:r.primary,access:'open',applicability:'model',reviewedOn:'2026-12-27',
 catalogSearchAliases:[r.label,r.alias],
 catalogFolder:{brand:r.brand,series:r.key,system:'maintenance',block:'general',subtype:'general'},
 warning:'Справка для выбора семейства. Не подтверждает год выпуска, VIN-применимость или совместимость запчастей и диагностики. Только грузовые исполнения.',
 materialStructure:{version:'r1',block:{id:r.brand+'-family-identity',label:'Выбор семейства'},component:{id,label:r.alias},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
 illustratedMaterial:{status:'approved',version:'r1',caption:'Авторская карта идентификации TrakSOS, не заводская схема.',path:[r.alias,'Маркировка шасси','Фактическое оснащение'],
 notes:{purpose:r.fact,placement:'Расположение узлов и диагностических разъёмов не установлено.',signal:r.detail,checks:'Сверить документы автомобиля и установленное оборудование. Дополнительный источник: '+r.secondary}}
 };
});
