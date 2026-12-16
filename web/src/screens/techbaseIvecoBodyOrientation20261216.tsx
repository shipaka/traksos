import {useId} from 'react';

// Only the identity set reviewed against the specific Euro VI bodybuilder
// editions. Coordinates are schematic orientation zones, not mounting points.
const cards={
  'iveco-eurocargo-euro6-61071':'e-foot','iveco-eurocargo-euro6-72071':'e-foot','iveco-eurocargo-euro6-72074-allison':'e-foot',
  'iveco-eurocargo-euro6-72072a':'e-foot','iveco-eurocargo-euro6-72070-fms':'e-roof','iveco-eurocargo-euro6-ibc3':'e-dash',
  'iveco-eurocargo-euro6-bulkhead':'e-hood','iveco-eurocargo-euro6-met':'e-met',
  'iveco-stralis-euro6-st14a':'s-foot','iveco-stralis-euro6-st14b':'s-foot','iveco-stralis-euro6-st14c':'s-foot',
  'iveco-stralis-euro6-st40':'s-roof','iveco-stralis-euro6-bc':'s-dash','iveco-stralis-euro6-ffc':'s-ffc',
  'iveco-stralis-euro6-rfc':'s-rfc','iveco-stralis-euro6-trailer-sockets':'s-sockets',
} as const;
const labels={
  'e-foot':'Под крышкой в ногах пассажира','e-roof':'DIN-отсек над лобовым стеклом у водителя',
  'e-dash':'IBC3: под панелью перед пассажиром','e-hood':'Проход жгута под передним капотом',
  'e-met':'MET: изнутри левого лонжерона у батарей',
  's-foot':'Под крышкой в ногах пассажира','s-roof':'ST40: DIN-отсек над козырьком водителя',
  's-dash':'BC: под панелью перед пассажиром','s-ffc':'FFC: за правой подножкой кабины',
  's-rfc':'RFC: изнутри правого лонжерона','s-sockets':'Розетки прицепа: вид сзади',
} as const;
type Board=typeof cards[keyof typeof cards];
type CabZone='foot'|'roof'|'dash';
const dark='#173447',line='#7595a9',light='#e8f4fc',ink='#1c3749',accent='#992d11',glow='#ffd06a';
const text={fontFamily:'system-ui,sans-serif',fontSize:18,fontWeight:700};
const hint={...text,fontSize:15,fontWeight:600,fill:ink};

export type IvecoBodyOrientationId=keyof typeof cards;
export function isIvecoBodyOrientationId(value:unknown):value is IvecoBodyOrientationId {
  return typeof value==='string'&&Object.prototype.hasOwnProperty.call(cards,value);
}
export function ivecoBodyOrientationBoard(id:string):Board|null {
  return isIvecoBodyOrientationId(id)?cards[id]:null;
}
function Zone({x,y,w,h}:{x:number;y:number;w:number;h:number}){
  return <rect x={x} y={y} width={w} height={h} rx={8} fill={glow} fillOpacity={.8} stroke={accent} strokeWidth={3} strokeDasharray="8 4"/>;
}
function Cab({heavy,zone}:{heavy:boolean;zone:CabZone}){
  const top=heavy?54:76, dash=heavy?161:154;
  return <g>
    <path d={heavy?'M81 234V103Q81 61 119 54H362Q402 62 404 103V234Z':'M94 221V120L116 76H367L391 120V221Z'} fill={light} stroke={dark} strokeWidth="4"/>
    <path d={`M110 ${top+39}H373V${dash-18}H110Z`} fill="#aecde0" stroke={line} strokeWidth="2"/>
    <path d={`M109 ${dash}H375M128 ${dash+20}Q147 ${dash+48} 163 ${dash+13}M298 ${dash+53}H355M242 ${top+37}V${dash-25}`} fill="none" stroke={dark} strokeWidth="4"/>
    <circle cx="147" cy={dash+6} r="25" fill="none" stroke={dark} strokeWidth="4"/>
    <path d={`M281 ${dash+15}H356V${dash+40}H281Z`} fill="white" stroke={line} strokeWidth="2"/>
    {zone==='roof'?<Zone x={116} y={top+8} w={99} h={25}/>:zone==='dash'?<Zone x={276} y={dash+4} w={92} h={35}/>:<Zone x={286} y={dash+42} w={83} h={25}/>}
    <text x="146" y="260" textAnchor="middle" {...hint}>Водитель</text>
    <text x="326" y="260" textAnchor="middle" {...hint}>Пассажир</text>
  </g>;
}
function Hood(){
  return <g>
    <path d="M132 218V100L153 74H328L350 100V218Z" fill={light} stroke={dark} strokeWidth="4"/>
    <path d="M149 99H335V142H149Z" fill="#aecde0" stroke={line} strokeWidth="2"/>
    <path d="M155 168H326V213H155Z" fill="none" stroke={dark} strokeWidth="3" strokeDasharray="8 5"/>
    <Zone x={164} y={171} w={154} h={38}/>
    <path d="M142 217H341V230H142Z" fill="#aecde0" stroke={dark} strokeWidth="2"/>
    <rect x="144" y="214" width="47" height="13" rx="4" fill="white" stroke={line} strokeWidth="2"/>
    <rect x="292" y="214" width="47" height="13" rx="4" fill="white" stroke={line} strokeWidth="2"/>
    <text x="242" y="247" textAnchor="middle" {...hint}>Перед кабиной · капот</text>
  </g>;
}
function Chassis({board}:{board:'e-met'|'s-ffc'|'s-rfc'}){
  const rfc=board==='s-rfc';
  const rails=(y:number,rigid:boolean)=><g transform={`translate(480 ${y}) scale(-1 1)`}>
    <path d="M87 7V64H149V7Z" fill={light} stroke={dark} strokeWidth="3"/>
    <path d="M149 17H411M149 54H411M163 17V54M405 17V54" stroke={dark} strokeWidth="4"/>
    <path d={`M${rigid?305:333} 8V64M176 8V64`} stroke={line} strokeWidth="5"/>
    <rect x="163" y="1" width="27" height="13" rx="4" fill={dark}/><rect x="163" y="58" width="27" height="13" rx="4" fill={dark}/>
    <rect x={rigid?292:320} y="1" width="27" height="13" rx="4" fill={dark}/><rect x={rigid?292:320} y="58" width="27" height="13" rx="4" fill={dark}/>
    {rfc?(rigid?<Zone x={342} y={35} w={53} h={18}/>:<><ellipse cx="288" cy="33" rx="26" ry="15" fill={light} stroke={line} strokeWidth="2"/><Zone x={261} y={36} w={50} h={17}/></>):board==='e-met'?<><rect x="231" y="0" width="61" height="15" rx="3" fill={light} stroke={line} strokeWidth="2"/><Zone x={236} y={19} w={51} h={17}/></>:<><path d="M99 64V74H134V64" fill={light} stroke={line} strokeWidth="2"/><Zone x={105} y={49} w={45} h={16}/></>}
  </g>;
  return <g>
    <text x="85" y="77" {...hint}>Вид сверху</text><text x="305" y="77" {...hint}>Перед →</text>
    {rfc?<><text x="89" y="103" {...hint}>Тягач · у седла</text>{rails(111,false)}
      <text x="89" y="212" {...hint}>Грузовик · за задней осью</text>{rails(220,true)}
      <text x="408" y="199" textAnchor="end" {...hint}>Правый борт снизу</text></>:<>{rails(112,true)}
      <text x="89" y="227" {...hint}>{board==='e-met'?'Левый борт сверху · зона батарей':'Правый борт снизу · зона подножки'}</text>
      {board==='e-met'&&<text x="89" y="249" {...hint}>Продольное положение условное</text>}</>}
  </g>;
}
function Sockets(){
  const pair=(y:number,rigid:boolean)=><g transform={`translate(0 ${y})`}>
    {rigid?<path d="M91 15H389V61H91Z M121 61V72H146V61M334 61V72H359V61" fill={light} stroke={dark} strokeWidth="3"/>:
      <path d="M122 8L142 0H338L358 8V67H122Z M144 8H336V28H144Z" fill={light} stroke={dark} strokeWidth="3"/>}
    <circle cx="174" cy="49" r="15" fill={glow} stroke={accent} strokeWidth="3"/><circle cx="308" cy="49" r="15" fill={glow} stroke={accent} strokeWidth="3"/>
    <text x="174" y="55" textAnchor="middle" {...hint}>15</text><text x="308" y="55" textAnchor="middle" {...hint}>7</text>
  </g>;
  return <g>
    <text x="112" y="78" {...hint}>Тягач · задняя стенка кабины</text>{pair(88,false)}
    <text x="112" y="177" {...hint}>Грузовик · задняя поперечина</text>{pair(185,true)}
    <text x="174" y="279" textAnchor="middle" {...hint}>Слева · электрика</text>
    <text x="308" y="279" textAnchor="middle" {...hint}>Справа · EBS*</text>
    <text x="174" y="303" {...hint} fontSize="13">* На оснащённой машине</text>
  </g>;
}
export function IvecoBodyOrientation({id}:{id:string}){
  const labelId=useId();
  const board=ivecoBodyOrientationBoard(id);
  if(!board)return null;
  const heavy=board.startsWith('s-');
  const model=heavy?'Stralis Euro VI':'Eurocargo Euro VI';
  const cabZone=board.endsWith('foot')?'foot':board.endsWith('roof')?'roof':board.endsWith('dash')?'dash':null;
  return <svg viewBox="0 0 480 319" role="img" aria-labelledby={labelId}
    data-iveco-orientation={board} style={{width:'100%',height:'auto',display:'block'}}>
    <title id={labelId}>{`${model} · ${labels[board]}`}</title>
    <rect x="2" y="2" width="476" height="315" rx="18" fill="#f3f8fc" stroke={line} strokeWidth="2"/>
    <text x="23" y="34" fill={ink} {...text}>{model}</text>
    <text x="393" y="34" {...hint}>TRAKSOS</text>
    {cabZone?<Cab heavy={heavy} zone={cabZone}/>:board==='e-hood'?<Hood/>:board==='s-sockets'?<Sockets/>:
      (board==='e-met'||board==='s-ffc'||board==='s-rfc')?<Chassis board={board}/>:null}
    {board!=='s-sockets'&&<text x="240" y="305" textAnchor="middle" {...hint} fontSize="14">Ориентир зоны, не точка крепления</text>}
  </svg>;
}
