const items={
 'heater-core':['dash','Радиатор отопителя',226,134],
 'expansion':['dash','ТРВ на фланце испарителя',393,153],
 'd6h-exchanger':['rear','Теплообменник D6H',345,101],
 'd6h-check':['a41','Обратный клапан',211,195],
 'd6h-expansion':['a41','ТРВ накопителя A41',271,165],
 'd6h-y27':['flap','Клапан Y27',413,175],
 'condenser':['front','Конденсатор',235,164],
 'receiver':['arch','Ресивер-осушитель',352,168],
 'compressor':['engine','Компрессор кондиционера',314,156],
 'y40':['engine','Муфта на компрессоре',268,156],
 'aux-exchanger':['burner','Теплообменник',297,107],
 'aux-burner':['burner','Горелка и жаровая труба',238,160],
} as const;
type Key=keyof typeof items;
const prefix='actros-hvac-part-';
export type ActrosHvacPartSketchKey=`${typeof prefix}${Key}`;
export function isActrosHvacPartSketch(x:unknown):x is ActrosHvacPartSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(items,x.slice(prefix.length));
}
export function ActrosHvacComponentSketch({kind}:{kind:ActrosHvacPartSketchKey}){
 const key=kind.slice(prefix.length) as Key,[view,target,x,y]=items[key];
 const ink='#aecde2',accent='#ffd278',pale='#edf7ff',metal='#233a4d',glass='#152a3a';
 const blade=(cx:number,cy:number)=> <g><circle cx={cx} cy={cy} r="33" fill={glass}/><circle cx={cx} cy={cy} r="6" fill={ink}/>
  <path d={`M${cx} ${cy-8}q-19-24 0-23q10 3 6 22m1 14q28-1 16 15q-6 7-20-10m-9-5q-11 24-19 6q-8-10 14-13`} fill="#52778d"/></g>;
 const grid=(a:number,b:number,w:number,h:number)=> <g><rect x={a} y={b} width={w} height={h} rx="6" fill={glass}/>
  {[1,2,3,4,5].map(i=><path key={i} d={`M${a+8} ${b+i*h/6}h${w-16}`} stroke="#63879d" strokeWidth="2"/>)}</g>;
 const text=(a:number,b:number,s:string)=> <text x={a} y={b} stroke="none" fill={pale} fontSize="18" textAnchor="middle">{s}</text>;
 const roof=(rear=false)=><g><path d="M136 213V105q-1-35 42-49l35-10h176l35 10q42 14 42 49v108z" fill={metal}/>
  <path d="M155 188h294M151 206h303" fill="none"/>
  {!rear?<path d="M165 109l20-29h225l25 29l8 35H157z" fill={glass}/>:<path d="M178 83h245v96H178z" fill={glass}/>}</g>;
 const labels={dash:'Внутри корпуса вентилятора отопителя',rear:'Кабина · вид сзади',a41:'Под кабиной слева · зона A41',flap:'Спереди: слева по ходу — справа на виде',
 front:'Радиаторы · вид сбоку',arch:'Левая передняя колёсная арка',engine:'Передняя правая сторона двигателя',burner:'Корпус жидкостного отопителя · разрез'};
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · '+target} data-actros-hvac-component={kind}>
  <rect x="3" y="3" width="634" height="324" rx="14" fill="#192d3e"/>
  <g fill="none" stroke={ink} strokeWidth="2.6" strokeLinejoin="round">
   {view==='dash'&&<><path d="M113 105h72l33-32h142l38 30h97v115H113z" fill={metal}/>{blade(153,168)}
     {grid(201,105,63,92)}{grid(293,105,71,92)}<path d="M364 132l33-1v48h-33m33-13h56m-56-20h56"/>
     {text(152,241,'Вентилятор')}{text(327,241,'Испаритель')}</>}
   {view==='rear'&&<>{roof(true)}<path d="M276 91h127v43H276V91m-14-12v72h161V82" fill="#29485b"/>{grid(314,85,82,42)}
     {text(307,240,'Задняя стенка кабины')}</>}
   {view==='a41'&&<><path d="M129 137V60h212q27 3 46 37l27 40z" fill={metal}/><path d="M158 83h142l47 31H158z" fill={glass}/>
     <path d="M149 144h294l50 18v42H148z" fill={metal}/><circle cx="414" cy="210" r="37" fill={glass}/>
     <rect x="286" y="160" width="71" height="45" rx="8" fill="#346176"/><path d="M286 175h-29m29 19h-60m-21 0h-34" strokeDasharray="5 5"/>
     <rect x="257" y="157" width="29" height="19" rx="3" fill={metal}/><path d="M194 185l38 0v19h-38z" fill={metal}/>
     {text(322,235,'Накопитель A41')}</>}
   {view==='flap'&&<>{roof()}<path d="M158 144l58 6 75-6 67 6 80-6M195 168h239v33H195z" fill="#314e61"/>
     <path d="M167 146l43-8m81 8 42-8" strokeWidth="5"/>
     <path d="M394 175h37m-18-10v20" stroke={accent}/>
     {text(323,236,'Тяги стеклоочистителей выше клапана')}</>}
   {view==='front'&&<><path d="M140 112l39-35h307v124H140z" fill={metal}/>
     {grid(216,102,39,113)}{grid(274,94,58,128)}{blade(398,164)}
     <path d="M207 162h-42l13-11m-13 11 13 11" stroke={accent}/>
     {text(172,243,'Перед')}{text(315,244,'Радиатор двигателя')}</>}
   {view==='arch'&&<><path d="M134 174V99l34-30h316v145H134z" fill={metal}/><path d="M154 187a92 92 0 0 1 184 0" fill={glass}/>
     <circle cx="245" cy="190" r="64" fill={glass}/><circle cx="245" cy="190" r="26" fill={metal}/>
     <rect x="337" y="146" width="30" height="57" rx="10" fill="#395d73"/><path d="M347 146v-13h9v13m11 10h39m-39 30h39" strokeDasharray="3 5"/>
     {text(407,232,'B33 на ресивере')}</>}
   {view==='engine'&&<><path d="M312 85h148l46 37v89H304l-27-33V99z" fill={metal}/><path d="M350 102h102l27 29H342z" fill={glass}/>
     <path d="M279 141l47-13h30v50h-30l-47-10z" fill="#39576b"/><circle cx="267" cy="154" r="21" fill={glass}/><circle cx="218" cy="202" r="24" fill={glass}/>
     <path d="M247 141l-49 45m86-18-45 54" stroke="#7999b0" strokeWidth="5"/>
     {text(174,240,'Ремень')}{text(423,240,'Двигатель')}</>}
   {view==='burner'&&<><path d="M145 104h207l29 17h92l33 31-33 42h-92l-29 23H145z" fill={metal}/>
     <path d="M161 116h185v85H161z" fill="#315771"/><path d="M171 139h184v40H171z" fill={glass}/>
     <path d="M181 149h85v20h-85z" fill="#73583c"/><path d="M265 151q41-19 59 8q-28 25-59 8" stroke="#ffd278" strokeDasharray="5 5"/>{blade(431,156)}
     {text(426,239,'Вентилятор A901 M1')}</>}
   <circle cx={x} cy={y} r={key==='aux-burner'?22:17} stroke={accent} fill="none" strokeWidth="3.5"/>
   <path d={`M${x} ${y-17}v-18`} stroke={accent} strokeWidth="2"/>
  </g>
  <g fill={pale} textAnchor="middle" fontFamily="system-ui,sans-serif">
   <text x="320" y="30" fontSize="21" fontWeight="700">{labels[view]}</text>
   <text x="320" y="278" fill={accent} fontSize="26" fontWeight="700">{target}</text>
   <text x="320" y="307" fontSize="17">TRAKSOS · ориентир, не монтажная схема</text>
  </g>
 </svg>;
}
