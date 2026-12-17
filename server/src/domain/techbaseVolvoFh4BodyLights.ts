import type {TechDocument} from './techbase.ts';
const scope='Volvo 89141432 · FH (4) · шасси A740874–, B645496–, D200003–, W112925– соответствующих серий. Сверьте полный CHID и оснащение.';
type Row={k:string;page:102|103;code:string;title:string;purpose:string;check:string;lines:string[][];rating?:string};
const rows:readonly Row[]=[
  {
    "k": "k31",
    "page": 102,
    "code": "K31",
    "title": "K31 · допфара спереди EL6",
    "purpose": "На листе NE реле K31 находится в блоке BBEC1 и относится к передней дополнительной фаре EL6. Оно не является реле крышной EL1.",
    "check": "Сверить маркировку допоптики EL6 и наличие BBEC1. Отсутствие переднего дополнительного света не подтверждает неисправность реле.",
    "lines": [
      [
        "BBEC1",
        "K31 · реле",
        "EL6 · допфара"
      ]
    ]
  },
  {
    "k": "k32",
    "page": 102,
    "code": "K32",
    "title": "K32 · боковой рабочий свет EL2",
    "purpose": "Реле K32 на листе NE выделено для бокового рабочего света при движении назад. Показаны группы EL2 спереди и сзади, не штатные фонари заднего хода.",
    "check": "Сначала развести отказ рабочей группы EL2 и обычных фонарей заднего хода. Сверить какие позиции EL2 фактически установлены.",
    "lines": [
      [
        "BBEC1 / K32",
        "EL2 · спереди",
        "EL2LF / EL2RF"
      ],
      [
        "BBEC1 / K32",
        "EL2 · сзади",
        "EL2LR / EL2RR"
      ]
    ]
  },
  {
    "k": "k33",
    "page": 102,
    "code": "K33",
    "title": "K33 · рабочий свет EL3",
    "purpose": "Реле K33 связано с группой рабочего света кабины или надстройки EL3. Отдельно на листе отмечен крышный вариант.",
    "check": "Проверить присутствие рабочего света EL3 и исполнение надстройки. Не выбирать реле маяка или передней EL6 вместо K33.",
    "lines": [
      [
        "BBEC1",
        "K33 · реле",
        "EL3 · рабочий свет"
      ]
    ]
  },
  {
    "k": "el6",
    "page": 102,
    "code": "EL6",
    "title": "EL6 · передняя дополнительная фара",
    "purpose": "EL6 — передняя дополнительная фара по NE, ветвь BBEC1/K31. В NF EL1 относится к крышной группе и не является заменой EL6.",
    "check": "Сопоставить обозначение на схеме надстройки, прежде чем искать связь с реле. Номер контакта и точная установка этим обзором не задаются.",
    "lines": [
      [
        "BBEC1 · NE",
        "K31 · реле",
        "Передняя EL6"
      ]
    ]
  },
  {
    "k": "el2",
    "page": 102,
    "code": "EL2",
    "title": "EL2 · боковые рабочие фонари",
    "purpose": "В NE различены передние EL2LF/EL2RF и задние EL2LR/EL2RR под реле K32. Отдельные позиции не означают, что на машине стоят все четыре.",
    "check": "Если погасла часть бокового света, назвать сторону и группу по обозначению. Не заменять все фонари или K32 по одному отказу.",
    "lines": [
      [
        "K32 · EL2",
        "Слева и справа",
        "EL2LF / EL2RF"
      ],
      [
        "K32 · EL2",
        "Слева и справа",
        "EL2LR / EL2RR"
      ]
    ]
  },
  {
    "k": "el3",
    "page": 102,
    "code": "EL3",
    "title": "EL3 · рабочие фонари кабины и крыши",
    "purpose": "В ветви K33 показаны EL3L/EL3R и отдельно крышные обозначения EL3AL/EL3AR. Крышный вариант отличать от пары обычных рабочих фонарей.",
    "check": "Определить обозначение установленного фонаря и исполнение надстройки. Одна метка EL3 не задаёт точку крепления и наличие крышной пары.",
    "lines": [
      [
        "K33 · NE",
        "Рабочие фонари",
        "EL3L / EL3R"
      ],
      [
        "K33 · NE",
        "Крышный вариант",
        "EL3AL / EL3AR"
      ]
    ]
  },
  {
    "k": "f11",
    "page": 103,
    "code": "F11",
    "title": "F11 · допфары крыши EL1",
    "purpose": "На листе NF ветвь FRC K10/F11 связана с крышными дополнительными фарами EL1. Передняя и центральная крышные ветви показаны отдельно.",
    "check": "Сверить комплектацию, поле F11 и область EL1. Не переносить назначение на передний свет EL6 из NE.",
    "lines": [
      [
        "K10 · реле",
        "F11 · 15 А",
        "EL1 · крыша спереди"
      ],
      [
        "K10 · реле",
        "F11 · 15 А",
        "EL1 · центр крыши"
      ]
    ],
    "rating": "15"
  },
  {
    "k": "f12",
    "page": 103,
    "code": "F12",
    "title": "F12 · предупреждающие маяки EL4",
    "purpose": "Ветвь FRC K13/F12 питает группу предупреждающих маяков EL4. Лист разносит передние и задние обозначения; состав оборудования зависит от комплектации.",
    "check": "Сверить маркировку F12, K13 и EL4. Не проверять через перестановку предохранителя или реле с мощностью из другой ветви.",
    "lines": [
      [
        "K13 · реле",
        "F12 · 15 А",
        "EL4 · маяки"
      ]
    ],
    "rating": "15"
  },
  {
    "k": "f15",
    "page": 103,
    "code": "F15",
    "title": "F15 · световой знак на крыше EL5",
    "purpose": "Ветвь FRC K12/F15 в NF относится к световому знаку на крыше: EL5L/EL5R. Это не маяки EL4 и не индикатор EL0.",
    "check": "Различить тип светового элемента по оснащению и схеме. Не менять номинал по данных реле вместо предохранителя.",
    "lines": [
      [
        "K12 · реле",
        "F15 · 10 А",
        "EL5L / EL5R"
      ]
    ],
    "rating": "10"
  },
  {
    "k": "f16",
    "page": 103,
    "code": "F16",
    "title": "F16 · световая ветвь EL0",
    "purpose": "Ветвь K15/F16 связана с EL0L/EL0R, обозначенными в NF как Full beam sign. Лист не подтверждает принадлежность индикатору в приборной панели.",
    "check": "Сверить конкретную опцию EL0 и точный держатель. Не переносить номинал на основную фару или другой вариант Volvo.",
    "lines": [
      [
        "K15 · реле",
        "F16 · 10 А",
        "EL0L / EL0R"
      ]
    ],
    "rating": "10"
  }
];
export type VolvoFh4BodyLightsSketchKey=`volvo-fh4-body-lights-ne-nf-${string}`;
export const VOLVO_FH4_BODY_LIGHTS:readonly TechDocument[]=rows.map(r=>{
 const id=`volvo-fh4-body-lights-ne-nf-${r.k}` as const;
 const io=r.page===102,system=io?'Рабочие фонари надстройки NE':'Дополнительный свет и маяки NF';
 return {id,title:'Volvo FH4 · '+r.title,kind:'truck',audience:'master',vehicleMake:'Volvo',models:['FH (4)','Volvo FH4'],
 componentMake:null,system,type:'wiring',language:'RU',access:'open',applicability:'model',source:'Документация производителя',
 catalogFolder:{brand:'volvo',series:'fh4',system:'electric',block:'lighting',subtype:io?'work-lights':'warning-lights'},
 catalogLiteralCode:r.code,reviewedOn:'2026-12-16',warning:scope+` Лист ${io?'NE':'NF'}, печатная стр. ${r.page}. Не переносить на другое оснащение.`,
 materialStructure:{version:'r1',block:{id:io?'volvo-fh4-io':'volvo-fh4-ip',label:system},
 component:{id,label:r.code},coverage:{location:'unconfirmed',diagram:'functional',parameters:r.rating?'confirmed':'unconfirmed'}},
 ...(r.rating?{materialParameters:{version:'r1',rows:[{label:'Номинал '+r.code,value:r.rating,unit:'А',condition:'Держатель FRC, лист NF; сверить точное исполнение.'}]}}:{}),
 illustratedMaterial:{status:'approved',version:'r1',placementSketch:id,caption:'Функциональная карта TrakSOS. Не трассировка жгута, схема монтажа или инструкция подачи питания.',
 path:['Volvo FH (4)',system,r.code],notes:{purpose:r.purpose,placement:'Точка монтажа источником не подтверждена.',signal:r.lines.map(l=>l.join(' → ')).join('; ')+'. Артикулы и аналоги не подтверждены.',checks:r.check}}
 };
});
