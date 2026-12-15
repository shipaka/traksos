import type {ReactNode} from 'react';
const layout={
 windscreen:['cab','Стекло'], 'dash-air':['cab','Салон'], 'door-air':['cab','Дверь'], 'side-air':['cab','Края панели'], 'foot-air':['cab','Зона ног'],
 controller:['sum','СУМ'], recirculation:['sum','Рециркуляция'], reheat:['sum','Reheat'],
 vents:['vent','Два исполнения'], 'roof-hatch':['roof','Поручни'],
 'liquid-heater':['heater','Корпус'], 'coolant-hoses':['heater','Шланги жидкости'], 'heater-tank':['heater','Бачок'],
 'heater-filter':['heater','Фильтр'], 'heater-fuel-line':['heater','Топливопровод'], 'heater-air-inlet':['heater','Вход воздуха'],
} as const;
type Key=keyof typeof layout;
export type Maz5440SHvacSketchKey=`maz-5440-s-hvac-${Key}`;
export function isMaz5440SHvacSketch(value:unknown):value is Maz5440SHvacSketchKey{
 return typeof value==='string'&&value.startsWith('maz-5440-s-hvac-')&&Object.hasOwn(layout,value.slice('maz-5440-s-hvac-'.length));
}
const edge='#7296a9',metal='#263f51',deep='#142b3c',muted='#c5dfe9',white='#effaff',gold='#ffd27e',blue='#6ac6ed';
export function Maz5440SHvacSketch({kind}:{kind:Maz5440SHvacSketchKey}){
 const key=kind.slice('maz-5440-s-hvac-'.length) as Key, [mode,title]=layout[key];
 const is=(id:Key)=>key===id;
 const clr=(id:Key)=>is(id)?gold:edge;
 const target=(id:Key,children:ReactNode)=><g data-tech-zoom-target={is(id)||undefined} data-hvac-zone={id}>{children}</g>;
 const vent=(x:number,y:number,w:number,h:number,c:string)=><g>
  <rect x={x} y={y} width={w} height={h} rx="5" fill={deep} stroke={c} strokeWidth="2"/>
  {[1,2,3].map(i=><path key={i} d={`M${x+5} ${y+h*i/4}h${w-10}`} stroke={c}/>)}
 </g>;
 const captions={cab:'Кабина · вид изнутри',sum:'Пульт · вид со стороны водителя',vent:'Прямоугольный и круглый выходы',roof:'Внутренняя сторона крыши',heater:'Сборка подогревателя · связь частей'};
 return <svg viewBox="0 0 640 362" role="img" aria-label={captions[mode]+': '+title} data-maz-s-hvac={kind}>
  <rect width="640" height="362" rx="18" fill="#122638"/>
  <text x="24" y="33" fill={white} fontSize="21" fontWeight="700">{captions[mode]}</text>
  <text x="616" y="32" fill={gold} textAnchor="end" fontSize="13">TRAKSOS</text>
  {mode==='cab'&&<>
   <path d="M91 135L117 64H529L550 135V229L500 279H135L91 229Z" fill={metal} stroke={edge} strokeWidth="2"/>
   <path d="M136 73H507L533 132H113Z" fill="#23506b" stroke={edge} strokeWidth="2"/>
   <path d="M86 105L62 136V244L95 263V142M551 142V263L582 242V136L557 105" fill={deep} stroke={edge} strokeWidth="2"/>
   <path d="M100 212Q193 177 256 193H520V228L487 244H366L344 265H280L256 245H144Z" fill={deep} stroke={edge} strokeWidth="2"/>
   <circle cx="206" cy="219" r="37" fill="none" stroke="#a2bcc7" strokeWidth="7"/>
   <path d="M179 217H233M207 220V246M323 203V227M347 241v31" fill="none" stroke={edge} strokeWidth="3"/>
   <rect x="273" y="176" width="56" height="30" rx="5" fill={metal} stroke={edge}/>
   <path d="M286 186h25M286 194h25" stroke={muted}/>
   <g data-hvac-zone="windscreen" stroke={clr('windscreen')} fill="none" strokeWidth="3">
    <path d="M143 142H492"/>{[176,248,323,397,471].map(x=><path key={x} data-tech-zoom-target={is('windscreen')&&x===323||undefined} d={`M${x} 138v-26l-5 7m5-7l5 7`}/>)}
   </g>
   {target('dash-air',<g>{vent(358,169,54,24,clr('dash-air'))}{vent(421,169,54,24,clr('dash-air'))}</g>)}
   <g data-hvac-zone="door-air" stroke={clr('door-air')} strokeWidth="4" fill="none">
    <path data-tech-zoom-target={is('door-air')||undefined} d="M72 207v-43l-5 7m5-7l6 7"/><path d="M570 207v-43l-5 7m5-7l6 7"/>
   </g>
   <g data-hvac-zone="side-air"><g data-tech-zoom-target={is('side-air')||undefined}>{vent(111,171,45,20,clr('side-air'))}</g>{vent(495,171,38,20,clr('side-air'))}</g>
   <g data-hvac-zone="foot-air" stroke={clr('foot-air')} strokeWidth="4" fill="none">
    <path data-tech-zoom-target={is('foot-air')||undefined} d="M157 242v44l-7-8m7 8l7-8"/><path d="M475 242v44l-7-8m7 8l7-8"/>
   </g>
  </>}
  {mode==='sum'&&<>
   <rect x="100" y="57" width="440" height="232" rx="25" fill={metal} stroke={is('controller')?gold:edge} strokeWidth="2"/>
   {target('controller',<rect x="210" y="80" width="220" height="18" rx="4" fill={deep} stroke={is('controller')?gold:edge}/>)}
   {[...Array(20)].map((_,i)=><path key={i} d={`M${216+i*11} 84v10`} stroke={i<8?gold:edge}/>)}
   <rect x="238" y="108" width="164" height="49" rx="7" fill={deep} stroke={edge} strokeWidth="2"/>
   <text x="320" y="141" textAnchor="middle" fill={muted} fontSize="25">A22°</text>
   <rect x="147" y="116" width="60" height="33" rx="7" fill={deep} stroke={edge}/>
   <text x="177" y="139" textAnchor="middle" fill={white} fontSize="19">A</text>
   <rect x="434" y="116" width="60" height="33" rx="7" fill={deep} stroke={is('reheat')?gold:edge}/>
   <text x="464" y="139" textAnchor="middle" fill={white} fontSize="15">AC</text>
   {['Вент.','Стекло','Ноги','Приток','Темп.'].map((l,i)=>{
    const x=126+i*79,highlight=is('recirculation')&&i===3||is('reheat')&&i<2;
    return <g key={l} data-tech-zoom-target={is('recirculation')&&i===3||undefined}>
     <rect x={x} y="179" width="68" height="68" rx="9" fill={deep} stroke={highlight?gold:edge} strokeWidth="2"/>
     <path d={`M${x+8} 214h52`} stroke={edge}/>
     <text x={x+34} y="203" textAnchor="middle" fill={highlight?gold:white} fontSize="14">{l}</text>
     <text x={x+34} y="237" textAnchor="middle" fill={muted} fontSize="16">{[5,7,8,9,6][i]}</text>
    </g>;
   })}
   {is('reheat')&&<rect data-tech-zoom-target="true" x="125" y="178" width="149" height="70" rx="8" fill="none" stroke={gold} strokeDasharray="4 4"/>}
   <path d="M265 263h110m-110 6h110m-110 6h110" stroke={edge} strokeWidth="2"/>
  </>}
  {mode==='vent'&&<g data-hvac-zone="vents">
   <path d="M73 109h223v146H73Z" fill={metal} stroke={edge} strokeWidth="3"/>
   <rect x="88" y="126" width="160" height="111" rx="15" fill={deep} stroke={gold} strokeWidth="3"/>
   {[0,1,2,3,4,5].map(i=><path key={i} d={`M102 ${141+i*16}h133`} stroke={edge} strokeWidth="4"/>)}
   <rect x="153" y="166" width="33" height="22" rx="6" fill={metal} stroke={gold} strokeWidth="2"/>
   <rect x="265" y="163" width="15" height="54" rx="5" fill={deep} stroke={gold} strokeWidth="2"/>
   <circle cx="442" cy="180" r="77" fill={metal} stroke={gold} strokeWidth="4"/>
   <circle cx="442" cy="180" r="61" fill={deep} stroke={edge} strokeWidth="2"/>
   <path d="M396 151h92m-103 29h114m-101 29h88" stroke={edge} strokeWidth="8"/>
  </g>}
  {mode==='roof'&&<g data-hvac-zone="roof-hatch">
   <path d="M99 243V92L165 58H475L540 92V243L466 280H171Z" fill={metal} stroke={edge} strokeWidth="2"/>
   <path d="M198 94H443L468 130V218L430 235H210L173 218V130Z" fill={deep} stroke={gold} strokeWidth="3"/>
   <path data-tech-zoom-target="true" d="M269 125v14h102v-14M269 188v14h102v-14" fill="none" stroke={gold} strokeWidth="7" strokeLinecap="round"/>
   <text x="320" y="166" textAnchor="middle" fill={muted} fontSize="17">Два поручня</text>
  </g>}
  {mode==='heater'&&<>
   {target('coolant-hoses',<path d="M219 196h-65l-16-16V98h-67m164 112h-96l-28-28v-49H65" fill="none" stroke={is('coolant-hoses')?gold:blue} strokeWidth="8" strokeLinecap="round"/>)}
   {target('heater-air-inlet',<path d="M213 248H152q-12 0-19 14l-11 20H80" fill="none" stroke={clr('heater-air-inlet')} strokeWidth="9" strokeLinecap="round"/>)}
   {target('heater-fuel-line',<path d="M438 247H392l-41-37h-35" fill="none" stroke={clr('heater-fuel-line')} strokeWidth="6" strokeLinecap="round"/>)}
   {target('liquid-heater',<g><rect x="214" y="175" width="112" height="84" rx="21" fill={metal} stroke={clr('liquid-heater')} strokeWidth="3"/>
    <path d="M243 183v69m14-69v69" stroke={edge} strokeWidth="2"/>
    <rect x="261" y="155" width="56" height="21" rx="4" fill={deep} stroke={clr('liquid-heater')}/></g>)}
   {target('heater-tank',<g><rect x="432" y="85" width="108" height="119" rx="21" fill={metal} stroke={clr('heater-tank')} strokeWidth="3"/>
    <path d="M500 85V68h26m-68 136v26" fill="none" stroke={clr('heater-tank')} strokeWidth="6" strokeLinecap="round"/>
    <text x="487" y="151" fill={muted} textAnchor="middle" fontSize="19">Бачок</text></g>)}
   {target('heater-filter',<g><rect x="434" y="230" width="50" height="34" rx="9" fill={deep} stroke={clr('heater-filter')} strokeWidth="3"/>
    <path d="M447 237v20m10-20v20m10-20v20" stroke={clr('heater-filter')}/></g>)}
  </>}
  <rect x="148" y="307" width="344" height="37" rx="8" fill={deep} stroke={gold}/>
  <text x="320" y="332" textAnchor="middle" fill={white} fontSize="19">{title}</text>
 </svg>;
}
