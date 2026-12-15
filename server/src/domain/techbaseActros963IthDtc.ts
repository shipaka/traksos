import type {TechDocument} from './techbase.ts';
import type {ActrosWaterHeaterKey} from './techbaseActros963WaterHeater.ts';

const banks=[
 ['1E','A901 M2','Насос жидкости','На корпусе A901; отдельный топливный M2 расположен на раме.',
  'Сохраните код и штатный статус циркуляции. Осмотрите доступную часть разъёма на остывшем отопителе, не вскрывайте контур.','coolant'],
 ['20','M2','Насос топлива','С внутренней стороны левого лонжерона; не путать с A901 M2.',
  'Сверьте маркировку насоса и внешний жгут по исполнению. При запахе топлива отопление выключить, насос напрямую не питать.','fuel-m2'],
 ['22','A901 M1','Воздух сгорания','На A901; место относительно A13 различается у показанных D6M и D6N.',
  'После остывания осмотрите доступный разъём, сопоставьте фазу отопителя и статус M1. Не отключайте штатный продув.','combustion'],
 ['24','A901 E','Свеча накаливания','На вставке горелки внутри A901.',
  'Сверьте код с фазой запуска штатной диагностики. Не подавайте питание напрямую; внутреннюю проверку выполняет сервис отопителя.','a901e'],
 ['26','A901 B1','Температура выхлопа','В корпусе A901 у выхлопа. B1 отличается от B2 охлаждающей жидкости.',
  'Сопоставьте данные B1 с фазой запуска и видимым состоянием жгута. Код цепи не является измеренной температурой.','a901b1'],
 ['28','A901 B2','Температура жидкости','На теплообменнике A901; не датчик выхлопа B1.',
  'После остывания сопоставьте показание в диагностике с другими температурными данными. Не вскрывайте горячий контур.','coolant'],
] as const satisfies readonly (readonly [string,string,string,string,string,ActrosWaterHeaterKey])[];
const singles=[
 ['0AF0E7','A901 / A901 B3','Перегрев или обрыв защиты','Это два возможных условия одного кода; A901 B3 на теплообменнике, не температурный датчик B2.','Остановите отопитель, дайте остыть. Сохраните сопутствующие коды и обратитесь к специалисту. Не перемыкайте защиту.','a901'],
 ['1CF0E0','A13','Перенапряжение','Код питания контроллера A13, установленного снаружи A901. Точка замера из кода неизвестна.','Сверьте зарегистрированное напряжение и сопутствующие ошибки питания. Пределы и проверку контактов берите по исполнению.','a13'],
 ['1DF0E1','A13','Пониженное напряжение','Код питания A13, а не датчика охлаждающей жидкости; контакт не определяется.','Сопоставьте время сбоя с данными питания других блоков. Не выводите отказ A13 из одного события.','a13'],
 ['2AF0E6','A901 B3','КЗ на массу','Защита B3 установлена на теплообменнике A901. Это не показание температуры.','Остановите отопитель, не перемыкайте B3. После остывания разберите причину по штатной диагностике и схеме исполнения.','a901'],
 ['2CF0E7','A901 M1','Вентилятор вращается с трудом','Вентилятор воздуха сгорания A901 M1, не вентилятор кабины M13.','Не пытайтесь запускать снова при постороннем шуме. Сохраните данные о фазе работы и передайте отопитель на проверку.','combustion'],
 ['2DF0E7','A901 M1','Сработала защита от блокировки','Активирована защита двигателя вентилятора A901 M1, не подтверждён обрыв цепи.','Не обходите защиту и не удерживайте вентилятор включённым. Сохраните сопутствующие события для сервисной проверки.','combustion'],
] as const satisfies readonly (readonly [string,string,string,string,string,ActrosWaterHeaterKey])[];
const dedicatedSketch={
 'A901 M2':'actros-climate-aux-a901m2','A901 M1':'actros-climate-aux-a901m1',
 'A901 B2':'actros-climate-aux-a901b2','A901 B3':'actros-climate-aux-a901b3',
} as const;
function document(code:string,node:string,event:string,placement:string,checks:string,sketch:ActrosWaterHeaterKey,label=node):TechDocument{
 const id='actros-963-ith-dtc-'+code.toLowerCase();
 return {id,title:`Actros 963 · ITH ${code}: ${node} · ${event}`,
  kind:'truck',audience:'master',vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,componentMake:null,
  system:'Жидкостный отопитель · коды A13 ITH',type:'diagnostics',language:'RU',source:'Документация производителя',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',materialDiagnosticKey:{ecu:'A13',code},
  warning:'Ранний Actros BM963 с водяным отопителем D6M или D6N и блоком A13 ITH. Не переносить на A14, A12b, MP3 или BM964.',
  materialStructure:{version:'r1',block:{id:'actros-ith-dtc',label:'A13 · ITH'},component:{id,label:code+' · '+node},
   coverage:{location:code==='1CF0E0'||code==='1DF0E1'?'unconfirmed':'confirmed',diagram:'functional',parameters:'unconfirmed'}},
  illustratedMaterial:{status:'approved',version:'r1',placementSketch:dedicatedSketch[(code==='0AF0E7'?'A901 B3':node) as keyof typeof dedicatedSketch]??`actros-water-heater-${sketch}`,
   caption:'Ориентир связанного узла. Это не точка повреждения и не монтажная схема.',
   path:['A13 · ITH',label,event],
   notes:{purpose:node+': '+event+'. Код не заменяет проверку по схеме исполнения.',placement,checks,
    signal:'Номиналы, номера контактов и артикул по одному коду не подтверждены.'}},
 };
}
export const ACTROS_963_ITH_DTC:readonly TechDocument[]=[
 ...banks.flatMap(([bank,node,label,placement,checks,sketch])=>[
   document(bank+'F0E6',node,'КЗ на массу',placement,checks,sketch,label),
   document((parseInt(bank,16)+1).toString(16).toUpperCase()+'F0E5',node,'Обрыв',placement,checks,sketch,label),
 ]),
 ...singles.map(([code,node,event,placement,checks,sketch])=>document(code,node,event,placement,checks,sketch)),
].sort((a,b)=>a.id.localeCompare(b.id));
