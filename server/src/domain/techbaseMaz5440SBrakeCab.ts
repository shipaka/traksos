import type {TechDocument} from './techbase.ts';
type Holder='1'|'2'|'3';
type Slot='a'|'b'|'v'|'g';
type Display='rear'|'front'|'low';
export type Maz5440SBrakeCabKey='maz-5440-s-obd'|`maz-5440-s-pressure-${Display}`|`maz-5440-s-connector-${Holder}-${Slot}`;
const models=['5440С5','5440С9',...['8520','8580'].flatMap(x=>['000','002','030','031'].map(y=>'5440С5-'+x+'-'+y)),
 ...['520','570'].flatMap(x=>['030','031','032'].map(y=>'5440С9-'+x+'-'+y))];
const ref='Документация производителя';
const applicability='Показанное в заводском РЭ 5440С9 исполнение. Для МАЗ-5440С5/С9 сначала сверить индекс и фактическую компоновку; не применять к другому щитку или БКА по одному названию «Простор».';
const blockLabel='БКА электронных систем';
const cover='В кабине под верхней из двух крышек центральной панели, под дефлекторами. Сверьте наклейку изнутри крышки и литые буквы кассеты.';
const names={a:'А',b:'Б',v:'В',g:'Г'} as const;
const points=[
 ['1','a','Инфомодуль АБС прицепа','15',5],
 ['1','b','АБС тягача', '15',5],
 ['1','v','Индикаторы АБС тягача и прицепа',null,5],
 ['1','g','Управление пневмоподвеской (ECAS)','15',5],
 ['2','a','АБС прицепа','30',10],
 ['2','b','АБС тягача','30',10],
 ['2','v','АБС тягача','30',10],
 ['2','g','Управление пневмоподвеской (ECAS)','30',10],
 ['3','a','EDC/SCR', '30',15],
 ['3','b','SCR','30',5],
 ['3','v','EDC','15',5],
 ['3','g','SCR','15',5],
] as const;
const fuseDocs:TechDocument[]=points.map(([block,slot,name,terminal,amps])=>{
 const position=block+names[slot],id='maz-5440-s-electronic-fuse-'+block+'-'+slot;
 return {id,title:'МАЗ-5440С5/С9 · '+position+' · '+name,kind:'truck',audience:'master',vehicleMake:'МАЗ',models,componentMake:null,
  system:'Электрооборудование кабины',type:'wiring',language:'RU',access:'open',applicability:'model',source:ref,reviewedOn:'2026-12-15',warning:applicability,
  materialStructure:{version:'r1',block:{id:'maz-5440-s-electronic-carrier',label:blockLabel},
   component:{id,label:position+' · '+name},coverage:{location:'confirmed',diagram:'functional',parameters:'confirmed'}},
  materialParameters:{version:'r1',rows:[{label:'Номинал плавкой вставки '+position,value:String(amps),unit:'А',
   condition:'Только совпадающая кассета блока электронных систем; сверить маркировку.'+(terminal?' Обозначение цепи: клемма '+terminal+'.':' Клемма питания в таблице не указана.')}]}, 
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:'maz-5440-s-connector-'+block+'-'+slot as Maz5440SBrakeCabKey,
   caption:'Два масштаба: крышка в центральной панели и кассеты БКА; выделено '+position+'. На рисунке РЭ кассеты идут 4–3–2–1, позиции в кассете — Г–В–Б–А. Сверьте ориентацию по маркировке.',
   path:['Верхняя крышка под дефлекторами','Кассета '+block,'Позиция '+names[slot]+': '+amps+' А'],
   notes:{purpose:'Плавкая защита цепи «'+name+'».',
    placement:cover+' Позиция '+position+'.',
    signal:terminal?'В таблице РЭ цепь от клеммы '+terminal+'. Распиновки и цвета проводов здесь нет.':'Для этой позиции таблица РЭ не называет клемму питания.',
    checks:'На обесточенной машине сопоставьте букву позиции и номинал с наклейкой; проверяйте саму вынутую вставку. Не ставьте перемычку или больший номинал. Если новая вставка снова перегорает, сначала найдите причину. Для варианта без совпадающей кассеты эти номера не переносить.'}},
 };
});
const pressureDefs=[
 ['rear','Давление заднего контура','В образце щитка заводская шкала 1 · задний контур. Она слева от шкалы 2; не используйте её вместо измерения на штуцере.','Различайте отсутствие показания и аварийно низкое давление. Если штатный экран и поверенный манометр расходятся, фиксируйте оба показания и точное исполнение щитка.'],
 ['front','Давление переднего контура','В образце щитка шкала 2 · передний контур. Она справа от шкалы 1; шкалы не взаимозаменяемы.','Сверьте номер контура, показание экрана и фактическое давление; пропавшая индикация сама по себе не доказывает неисправность датчика.'],
 ['low','Предупреждение о низком давлении','В образце под двумя шкалами отдельные сигналы: общая неисправность, задний и передний контуры.','Если аварийная индикация горит или давление не подтверждено, не выезжайте; безопасно зафиксируйте автомобиль и передайте на проверку специалисту.'],
] as const;
const pressureDocs:TechDocument[]=pressureDefs.map(([key,title,placement,checks])=>{
 const id='maz-5440-s-brake-pressure-'+key;
 return{id,title:'МАЗ-5440С5/С9 · '+title,kind:'truck',audience:'master',vehicleMake:'МАЗ',models,componentMake:null,
  system:'Тормозная система',type:'service',language:'RU',access:'open',applicability:'model',source:ref,reviewedOn:'2026-12-15',warning:applicability,
  materialStructure:{version:'r1',block:{id:'maz-5440-s-brake-display',label:'Индикация тормозов'},
   component:{id,label:title},coverage:{location:'confirmed',diagram:'functional',parameters:'confirmed'}},
  materialParameters:{version:'r1',rows:[{label:'Ниже этого давления начинается красная зона',value:'550',unit:'кПа',condition:'Заводское РЭ §8.02-01; порог предупреждения, не рабочая норма и не разрешение на выезд.'}]},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:'maz-5440-s-pressure-'+key as Maz5440SBrakeCabKey,caption:'Авторская карта областей щитка; не снимок приборки и не схема датчика. Значения давления на рисунке не имитируются.',
   path:['Щиток водителя','Индикация тормозов',title],
   notes:{purpose:'Различить шкалы двух контуров и предупреждения.',placement,signal:'Руководство подтверждает только индикацию и порог. Распиновка, артикул датчика, маршрут CAN и оконечники здесь не указаны.',checks}},
 };
});
const obd:TechDocument={id:'maz-5440-s-abs-obd',title:'МАЗ-5440С5/С9 · Диагностический разъём АБС',kind:'truck',audience:'master',
 vehicleMake:'МАЗ',models,componentMake:null,system:'Тормозная система',type:'service',language:'RU',access:'open',applicability:'model',source:ref,reviewedOn:'2026-12-15',warning:applicability,
 materialStructure:{version:'r1',block:{id:'maz-5440-s-abs',label:'АБС тягача'},
  component:{id:'maz-5440-s-abs-obd',label:'Диагностический разъём'},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}},
 illustratedMaterial:{status:'approved',version:'r1',placementSketch:'maz-5440-s-obd',caption:'Зона поиска слева внизу от водителя; точная точка крепления и контакты не показаны.',
  path:['Место водителя','Внизу слева','Диагностический разъём OBD2'],
  notes:{purpose:'Ориентир для штатного чтения АБС тягача.',placement:'Руководство указывает OBD2 слева внизу от водителя, без размера от педали и без фотографии кронштейна.',
   signal:'Для диагностики АБС руководство указывает CAN через OBD2. Это не доказательство того, что датчики давления подключены к той же шине или что все блоки отвечают через этот же сегмент.',
   checks:'На неподвижной машине проверьте соответствие разъёма и профиля выбранной АБС. При отсутствии ответа сохраняйте версию и сообщение диагностики; не делайте вывод о К06, датчиках давления или топологии по одному отсутствующему ответу.'}},
};
export const MAZ_5440_S_BRAKE_CAB:readonly TechDocument[]=[...fuseDocs,...pressureDocs,obd];
