type Icon='ecu'|'fuse'|'relay'|'motor'|'pump'|'switch'|'bus'|'light'|'terminal'|'ground';
type Tile=readonly [column:number,row:number,code:string,label:string,icon:Icon];
type Panel={title:string;sheet:'KA'|'LA'|'NA'|'NB';tiles:readonly Tile[];edges:readonly (readonly [number,number])[];focus:number;foot:string};

const panels={
 'volvo-fh4-aux-ka-k28':{
  title:'K28 · Реле насоса кабины',sheet:'KA',focus:1,
  tiles:[[0,0,'VMCU','Цепь управления','ecu'],[1,0,'K28','Реле в FRC','relay'],[2,0,'F45','Силовая ветвь','fuse']],
  edges:[[0,1],[1,2]],foot:'Управление и силовая ветвь показаны отдельно.',
 },
 'volvo-fh4-aux-ka-f45':{
  title:'F45 · Питание насоса кабины',sheet:'KA',focus:1,
  tiles:[[0,0,'K28','Реле в FRC','relay'],[1,0,'F45 · 30 А','Предохранитель','fuse'],[2,0,'M11 / M11_RHD','Насос по оснащению','motor']],
  edges:[[0,1],[1,2]],foot:'30 А относится к F45, а не к маркировке K28.',
 },
 'volvo-fh4-aux-ka-m11':{
  title:'M11 · Электромотор насоса кабины',sheet:'KA',focus:1,
  tiles:[[0,0,'F45','Силовая ветвь','fuse'],[1,0,'M11','Ветвь M11','motor'],[1,1,'M11_RHD','Правый руль','motor']],
  edges:[[0,1],[0,2]],foot:'Две ветви на схеме — по исполнению, не два насоса на машине.',
 },
 'volvo-fh4-aux-ka-s26b':{
  title:'S26B · Выключатель на шасси',sheet:'KA',focus:1,
  tiles:[[0,0,'Цепь KA','Управление','terminal'],[1,0,'S26B','Выключатель','switch'],[2,0,'Ветвь KA','Не силовая линия','terminal']],
  edges:[[0,1],[1,2]],foot:'Координата выключателя в жгуте или на шасси не указана.',
 },
 'volvo-fh4-aux-ka-s52-pair':{
  title:'S52L / S52R · Последовательная ветвь',sheet:'KA',focus:1,
  tiles:[[0,0,'Лист KA','Отдельная цепь','terminal'],[1,0,'S52L','Выключатель','switch'],[2,0,'S52R','Выключатель','switch']],
  edges:[[0,1],[1,2]],foot:'Последовательность подтверждена; функции двух позиций не указаны.',
 },
 'volvo-fh4-aux-la-m14':{
  title:'M14 · Система смазки',sheet:'LA',focus:0,
  tiles:[[0,0,'M14','Мотор','motor'],[1,0,'Насос','Система смазки','pump']],
  edges:[[0,1]],foot:'Опция по комплектации; контур и параметры подачи не заданы.',
 },
 'volvo-fh4-aux-na-a36':{
  title:'A36 · Body Builder Module',sheet:'NA',focus:1,
  tiles:[[0,0,'F19','Питание','fuse'],[1,0,'A36 · BBM','Модуль надстройки','ecu'],[0,1,'Масса','Отдельная ветвь','ground'],[2,0,'Backbone 1 / 2','Две пары CAN','bus']],
  edges:[[0,1],[2,1],[1,3]],foot:'A36 — BBM. Не путать с A187 VMCU.',
 },
 'volvo-fh4-aux-na-f19':{
  title:'F19 · Питание BBM',sheet:'NA',focus:1,
  tiles:[[0,0,'FRC','Держатель','terminal'],[1,0,'F19 · 15 А','Предохранитель','fuse'],[2,0,'A36 · BBM','Питание модуля','ecu']],
  edges:[[0,1],[1,2]],foot:'В этом листе F19 относится к BBM, не к VMCU.',
 },
 'volvo-fh4-aux-na-backbone':{
  title:'A36 · Две пары CAN',sheet:'NA',focus:0,
  tiles:[[0,0,'A36 · BBM','Граница модуля','ecu'],[1,0,'Backbone 1','CAN-H / CAN-L','bus'],[1,1,'Backbone 2','CAN-H / CAN-L','bus']],
  edges:[[0,1],[0,2]],foot:'Две отдельные пары. Не соединять; контакты не показаны.',
 },
 'volvo-fh4-aux-nb-a187':{
  title:'A187 · VMCU и надстройка',sheet:'NB',focus:1,
  tiles:[[0,0,'F88','BBI Supply','fuse'],[1,0,'A187 · VMCU','Граница модуля','ecu'],[2,0,'Свет','Линии опций','light'],[2,1,'Надстройка','Кран / платформа','terminal']],
  edges:[[0,1],[1,2],[1,3]],foot:'Набор внешних опций зависит от исполнения.',
 },
 'volvo-fh4-aux-nb-f88':{
  title:'F88 · Питание BBI у VMCU',sheet:'NB',focus:1,
  tiles:[[0,0,'FRC','Держатель','terminal'],[1,0,'F88 · 15 А','Предохранитель','fuse'],[2,0,'A187','BBI Supply','terminal']],
  edges:[[0,1],[1,2]],foot:'Подтверждена только ветвь BBI Supply, не всё питание VMCU.',
 },
 'volvo-fh4-aux-nb-el2-el3':{
  title:'EL2 / EL3 · Интерфейс рабочего света',sheet:'NB',focus:0,
  tiles:[[0,0,'A187 · VMCU','Граница модуля','ecu'],[1,0,'EL2','Боковой свет','light'],[1,1,'EL3','Кабина / кузов','light']],
  edges:[[0,1],[0,2]],foot:'Линии VMCU (NB). Реле и фонари BBEC описаны отдельно (NE).',
 },
} as const satisfies Record<string,Panel>;

export type VolvoFh4CabTiltBodyBuilderSketchKey=keyof typeof panels;
export function isVolvoFh4CabTiltBodyBuilderSketch(value:unknown):value is VolvoFh4CabTiltBodyBuilderSketchKey{
 return typeof value==='string'&&Object.prototype.hasOwnProperty.call(panels,value);
}
const glyph:Record<Icon,string>={
 ecu:'M-16-9h32V9h-32zM-10-9v-4m10 4v-4m10 4v-4m-20 22v4m10-4v4m10-4v4M-8 0h16',
 fuse:'M-19 0h8m22 0h8M-11-6h22V6h-22zM-9 0h18',
 relay:'M-17 8h34M-13 8v-6m26 6V2M-13 2l20-11M-15-9h8m18 0h7',
 motor:'M0-12a12 12 0 1 1 0 24 12 12 0 1 1 0-24M-5 5V-5l5 4 5-4V5m7-5h7',
 pump:'M0-12a12 12 0 1 1 0 24 12 12 0 1 1 0-24M-5-5l11 5-11 5zM-19 0h7m24 0h7',
 switch:'M-20 2h7m26 0h7M-9 2l18-11m-20 11h0m22 0h0',
 bus:'M-19-4h10Q0-4 3 2t7 2h9m-38 0h10Q0 4 3-2t7-2h9',
 light:'M-16-7h14a7 7 0 0 1 0 14h-14zM8-7l10-4M9 0h11M8 7l10 4',
 terminal:'M-19 0h9m20 0h9M-10 0a10 10 0 1 0 20 0 10 10 0 1 0-20 0',
 ground:'M0-12V1m-13 0h26M-9 6H9M-5 11H5',
};
const sheetTint={KA:'#80d2f3',LA:'#82e8ce',NA:'#ffcf7e',NB:'#c0b9ff'} as const;
const xFor=(column:number)=>24+column*204;
const yFor=(row:number)=>99+row*114;
const tileWidth=184,tileHeight=91;
export function VolvoFh4CabTiltBodyBuilderSketch({kind}:{kind:VolvoFh4CabTiltBodyBuilderSketchKey}){
 const panel:Panel=panels[kind],color=sheetTint[panel.sheet],height=234+114*Math.max(...panel.tiles.map(t=>t[1]));
 return <svg viewBox={`0 0 640 ${height}`} role="img" aria-label={panel.title} data-volvo-fh4-aux={kind}>
  <rect x="2" y="2" width="636" height={height-4} rx="22" fill="#112437"/>
  <text x="24" y="32" fill={color} fontSize="13" fontWeight="700">VOLVO FH (4) · {panel.sheet}</text>
  <text x="616" y="32" fill={color} fontSize="13" textAnchor="end">TRAKSOS</text>
  <text x="24" y="63" fill="#fff" fontSize="22" fontWeight="700">{panel.title}</text>
  {panel.edges.map(([a,b])=>{
   const [col1,row1]=panel.tiles[a],[col2,row2]=panel.tiles[b],same=col1===col2;
   const x1=xFor(col1)+(same?tileWidth/2:tileWidth),x2=xFor(col2)+(same?tileWidth/2:0);
   const y1=yFor(row1)+(same?tileHeight:tileHeight/2),y2=yFor(row2)+(same?0:tileHeight/2),mid=(x1+x2)/2;
   return <path key={a+':'+b} d={`M${x1} ${y1} C${mid} ${y1},${mid} ${y2},${x2} ${y2}`}
     fill="none" stroke={color} strokeWidth="2" strokeDasharray={row1===row2?undefined:'5 4'}/>;
  })}
  {panel.tiles.map(([column,row,code,label,icon],i)=>{
   const x=xFor(column),y=yFor(row),selected=i===panel.focus;
   return <g key={code} transform={`translate(${x} ${y})`} data-tech-zoom-target={selected?'true':undefined}>
    <rect x="0" y="0" width={tileWidth} height={tileHeight} rx="12" fill={selected?'#294559':'#1a3043'} stroke={selected?color:'#536c80'} strokeWidth={selected?2:1}/>
    <path d={glyph[icon]} transform="translate(92 22)" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
    <text x="92" y="58" fill="#f3f8ff" fontSize="17" fontWeight="700" textAnchor="middle">{code}</text>
    <text x="92" y="78" fill="#cfe2ee" fontSize="13" textAnchor="middle">{label}</text>
   </g>;
  })}
  <text x="24" y={height-17} fill="#b8ccda" fontSize="12">{panel.foot}</text>
 </svg>;
}
