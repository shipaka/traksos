import type {TechDocument} from './techbase.ts';
const scope='Volvo 89141432 · FH (4) · шасси A740874–, B645496–, D200003–, W112925– соответствующих серий. Сверьте полный CHID и оснащение. Карта не указывает, где установлен элемент, и не описывает проверку под питанием.';
const rows=[
  {
    "id": "volvo-fh4-comfort-it-f13",
    "title": "F13 · питание ветвей сидений",
    "key": "F13",
    "sub": "Сиденья · IT",
    "purpose": "Раздельно от F90 электропривода. На IT цепь через F13 приходит на A:3 обоих сидений.",
    "checks": "По одному отказу подогрева не считать предохранитель сгоревшим; сверить точный CHID и ветвь.",
    "labels": [
      "K09 (FRC)",
      "F13 (15 А)",
      "A06D A:3 + A06P A:3"
    ],
    "rating": "15",
    "page": 92
  },
  {
    "id": "volvo-fh4-comfort-it-f90",
    "title": "F90 · питание перемещения",
    "key": "F90",
    "sub": "Сиденья · IT",
    "purpose": "Цепь перемещения водительского сиденья через K24/F90 отдельно от комфорта A:3.",
    "checks": "Если не работает положение сиденья, не подменять F90 предохранителем F13. Не включать привод при осмотре.",
    "labels": [
      "K24 (FRC)",
      "F90 (15 А)",
      "A06D A:1"
    ],
    "rating": "15",
    "page": 92
  },
  {
    "id": "volvo-fh4-comfort-it-driver-movement",
    "title": "A06D A:1 · ветвь перемещения",
    "key": "A06D",
    "sub": "Сиденья · IT",
    "purpose": "Вход A:1 водительского узла относится к цепи движения; соседний вход питания A:3 — другая ветвь.",
    "checks": "Сверить маркировку разъёма и вариант сиденья. Не переносить на пассажирское сиденье.",
    "labels": [
      "FRC / F90",
      "A06D A:1",
      "Привод перемещения"
    ],
    "rating": null,
    "page": 92
  },
  {
    "id": "volvo-fh4-comfort-it-driver-heat",
    "title": "A06D A:3 · питание водительского сиденья",
    "key": "A06D",
    "sub": "Сиденья · IT",
    "purpose": "На водительской ветви A:3 видны обогрев R03 и группа M12. Это не ветвь перемещения A:1.",
    "checks": "Рассматривать работу отопителя сиденья и регулировку раздельно; проверить соответствие комплектации.",
    "labels": [
      "F13",
      "A06D A:3",
      "Ветви R03 и M12"
    ],
    "rating": null,
    "page": 92
  },
  {
    "id": "volvo-fh4-comfort-it-passenger-heat",
    "title": "A06P A:3 · питание пассажирского сиденья",
    "key": "A06P",
    "sub": "Сиденья · IT",
    "purpose": "Пассажирская точка A:3 получает ветвь F13; на этой схеме у неё показан R03.",
    "checks": "Искать A06P на маркировке, не применять соседнюю точку A:1 водительского сиденья.",
    "labels": [
      "F13",
      "A06P A:3",
      "R03 пассажира"
    ],
    "rating": null,
    "page": 92
  },
  {
    "id": "volvo-fh4-comfort-it-passenger-return",
    "title": "A06P A:4 · общий провод",
    "key": "A06P",
    "sub": "Сиденья · IT",
    "purpose": "Обратная ветвь пассажирского R03 связана с A:4 на этой схеме.",
    "checks": "Не считать A:4 заменой любой массы кабины без карты соответствующего исполнения.",
    "labels": [
      "R03 пассажира",
      "A06P A:4",
      "Общая ветвь"
    ],
    "rating": null,
    "page": 92
  },
  {
    "id": "volvo-fh4-comfort-iu-f52",
    "title": "F52 · цепь люка",
    "key": "F52",
    "sub": "Люк · IU",
    "purpose": "Питает релейные ветви K04/K03 люка на листе IU. Не козырёк.",
    "checks": "Сверить номинал с FRC соответствующего CHID. Не повышать уставку и не включать привод при проверке.",
    "labels": [
      "FRC / F52",
      "K04 и K03",
      "Мотор люка M51"
    ],
    "rating": "15",
    "page": 93
  },
  {
    "id": "volvo-fh4-comfort-iu-relays",
    "title": "K04 и K03 · реле люка",
    "key": "K04",
    "sub": "Люк · IU",
    "purpose": "Два реле входят в ветви двигателя люка; оба получают питание со стороны F52.",
    "checks": "Это обзор связи, не таблица перемычек или активная проверка двигателя.",
    "labels": [
      "F52",
      "K04 / K03",
      "Две линии M51"
    ],
    "rating": null,
    "page": 93
  },
  {
    "id": "volvo-fh4-comfort-iu-m51",
    "title": "M51 · двигатель люка",
    "key": "M51",
    "sub": "Люк · IU",
    "purpose": "Два вывода 1/2 показаны на ветвях реле люка. Передний козырёк обозначен M43.",
    "checks": "Не переносить полярность и разъёмы из схемы козырька и не подавать питание по этой карте.",
    "labels": [
      "K04 · K03",
      "M51 · 1 и 2",
      "Двигатель люка"
    ],
    "rating": null,
    "page": 93
  },
  {
    "id": "volvo-fh4-comfort-iu-f22",
    "title": "F22 · цепь переднего козырька",
    "key": "F22",
    "sub": "Передний козырёк · IU",
    "purpose": "Питание переключателя козырька через F22, отдельно от люка с F52.",
    "checks": "Не подменять F22 предохранителем люка. Уточнить оснащение кабины.",
    "labels": [
      "FRC / F22",
      "S238",
      "M43 козырька"
    ],
    "rating": "5",
    "page": 93
  },
  {
    "id": "volvo-fh4-comfort-iu-s238",
    "title": "S238 · выключатель козырька",
    "key": "S238",
    "sub": "Передний козырёк · IU",
    "purpose": "Различаются питание цепи переключателя, подсветка и выход к M43.",
    "checks": "Ветвь подсветки не означает, что исправен мотор или питающая ветвь; не перемыкайте контакты.",
    "labels": [
      "F22 · питание",
      "S238 · управление",
      "M43 · двигатель"
    ],
    "rating": null,
    "page": 93
  },
  {
    "id": "volvo-fh4-comfort-iu-m43",
    "title": "M43 · мотор переднего козырька",
    "key": "M43",
    "sub": "Передний козырёк · IU",
    "purpose": "На IU мотор козырька показан отдельно, с выводами A1/A2 на линии S238.",
    "checks": "Сверить маркировку M43. Не использовать выводы люка M51 или процедуру питания привода.",
    "labels": [
      "S238",
      "M43 · A1 и A2",
      "Передний козырёк"
    ],
    "rating": null,
    "page": 93
  }
] as const;
export type VolvoFh4ComfortSketchKey=typeof rows[number]['id'];
export const VOLVO_FH4_COMFORT:readonly TechDocument[]=rows.map(r=>({
 id:r.id,title:'Volvo FH4 · '+r.title,kind:'truck',audience:'master',vehicleMake:'Volvo',models:['FH (4)','Volvo FH4'],
 componentMake:null,system:r.page===92?'Электрика сидений':'Люк и передний козырёк',type:'wiring',language:'RU',access:'open',applicability:'model',
 source:'Документация производителя',reviewedOn:'2026-12-16',...(r.key==='K04'?{}:{catalogLiteralCode:r.key}),
 warning:scope+' Лист '+(r.page===92?'IT':'IU')+', печатная стр. '+r.page+'.',
 materialStructure:{version:'r1',block:{id:'volvo-fh4-comfort-'+(r.page===92?'it':'iu'),label:r.sub},
 component:{id:r.id,label:r.key},coverage:{location:'unconfirmed',diagram:'functional',parameters:r.rating?'confirmed':'unconfirmed'}},
 ...(r.rating?{materialParameters:{version:'r1',rows:[{label:'Номинал '+r.key,value:r.rating,unit:'А',condition:'FRC · '+r.sub+', только по указанному исполнению.'}]}}:{}),
 illustratedMaterial:{status:'approved',version:'r1',placementSketch:r.id,caption:'Оригинальная функциональная карта TrakSOS. Не трассировка жгута, не место монтажа и не инструкция подачи питания.',
 path:['Volvo FH (4)',r.sub,r.key],notes:{purpose:r.purpose,placement:'Точка монтажа источником не подтверждена.',signal:r.labels.join(' → ')+'. Артикулы и аналоги не подтверждены.',checks:r.checks}}
}));
