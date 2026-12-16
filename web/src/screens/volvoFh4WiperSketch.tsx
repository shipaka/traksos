const prefix='volvo-fh4-wiper-';
const groups={f51:'wiper',k05:'wiper',k06:'wiper',xc213:'wiper',m01:'wiper',
 f71:'head',k16:'head',m03:'head',b243:'rain',a162:'wash',m02:'wash',b249:'wash'} as const;
type Key=keyof typeof groups;
export type VolvoFh4WiperSketchKey=`volvo-fh4-wiper-${Key}`;
export function isVolvoFh4WiperSketch(v:unknown):v is VolvoFh4WiperSketchKey{
 return typeof v==='string'&&v.startsWith(prefix)&&Object.hasOwn(groups,v.slice(prefix.length));
}
const labels={
 f51:'F51 · 20 А',k05:'K05 · включение',k06:'K06 · скорость',xc213:'XC213 · проход',m01:'M01 · мотор щёток',
 f71:'F71 · 15 А',k16:'K16 · реле фар',m03:'M03 · насос фар',b243:'B243 · дождь',a162:'A162 FCIOM',m02:'M02 · насос стекла',b249:'B249 · уровень',
} as const;
const bg='#12293b',panel='#233f54',wire='#85c2dd',rim='#7298ad',gold='#ffd07e',ink='#effbff',mag='#73e1ca';
export function VolvoFh4WiperSketch({kind}:{kind:VolvoFh4WiperSketchKey}){
 const key=kind.slice(prefix.length) as Key,group=groups[key];
 const box=(id:Key,x:number,y:number,width:number,sub:string)=><g data-volvo-fh4-wiper-node={id} data-tech-zoom-target={key===id||undefined}>
  <rect x={x} y={y} width={width} height="48" rx="8" fill={key===id?'#4b3b20':panel} stroke={key===id?gold:rim} strokeWidth={key===id?3:2}/>
  <text x={x+width/2} y={y+20} textAnchor="middle" fill={key===id?gold:ink} fontSize="16" fontWeight="700">{labels[id]}</text>
  <text x={x+width/2} y={y+37} textAnchor="middle" fill={ink} fontSize="12">{sub}</text>
 </g>;
 const route=(path:string,color=wire)=><path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/>;
 const tag=(str:string,x:number,y:number)=> <text x={x} y={y} fill={ink} fontSize="14" textAnchor="middle">{str}</text>;
 const heading={wiper:'Передний очиститель: питание и скорости',head:'Отдельная ветвь омывателя фар',rain:'Датчик дождя: разъёмные связи',wash:'FCIOM: омыватель стекла и уровень'};
 return <svg viewBox="0 0 640 356" role="img" aria-label={heading[group]+' · Volvo FH4'} data-volvo-fh4-wiper={kind}>
  <rect width="640" height="356" rx="18" fill={bg}/>
  <text x="21" y="35" fill={ink} fontSize="20" fontWeight="700">{heading[group]}</text>
  <text x="615" y="34" fill={gold} fontSize="13" textAnchor="end">TRAKSOS</text>
  {group==='wiper'&&<>
   <rect x="22" y="65" width="598" height="97" rx="12" stroke={rim} strokeWidth="2" fill="#192f42"/>
   {tag('FRC · блок схемы, не раскладка гнёзд',320,89)}
   {route('M177 126H209M378 126H408M506 148v24H408v30M527 148v32H432v22')}
   {route('M391 248v21H414v13M428 248v21H450v13')}
   {route('M295 282v-34h57v-46h-49v-23',mag)}
   {box('f51',39,101,138,'Питание цепи')}
   {box('k05',209,101,169,'Управление VMCU')}
   {box('k06',408,101,187,'Низкая / высокая')}
   {tag('Парковка ↑ к VMCU',210,185)}
   {box('xc213',323,201,187,'20 · 21 · 22')}
   {box('m01',257,282,252,'2 парковка · 3 / 4 скорости')}
  </>}
  {group==='head'&&<>
   <rect x="27" y="73" width="586" height="112" rx="13" stroke={rim} fill="#192f42"/>
   {tag('FRC · только цепь омывания фар',320,99)}
   {route('M267 143h113M475 163v49H310v43')}
   {box('k16',63,117,204,'Команда VMCU')}
   {box('f71',380,117,190,'Защита ветви')}
   {tag('Проход XC203:28',457,237)}
   {box('m03',206,255,208,'Отдельно от M02')}
   {tag('Комплектность сверить по шасси',320,333)}
  </>}
  {group==='wash'&&<>
   {box('a162',208,75,224,'Разъём X2')}
   {route('M269 123v88H176v41M305 123v109H216v20',mag)}
   {route('M396 123v86H475v42')}
   {tag('X2:19 масса',184,169)}{tag('X2:20 сигнал',370,191)}{tag('X2:7 к M02',490,209)}
   {box('b249',91,252,205,'Контроль уровня')}
   {box('m02',377,252,199,'Омывание стекла')}
   {tag('Контакты по листу GP, не вид колодки',320,333)}
  </>}
  {group==='rain'&&<>
   {tag('A160 B:2',125,92)}{tag('A187 CN1:18',320,92)}{tag('A187 CN1:5',511,92)}
   {route('M125 106v37l118 44v64M320 106v145M511 106v37l-115 44v64')}
   {tag('1',223,235)}{tag('2',337,235)}{tag('3',412,235)}
   {box('b243',216,251,208,'Опция датчика дождя')}
   {tag('Тип сигнала и место крепления не определены',320,333)}
  </>}
 </svg>;
}
