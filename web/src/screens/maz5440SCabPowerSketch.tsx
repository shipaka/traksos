import type {ReactNode} from 'react';
const cards={
  "socket-24-cab": {
    "title": "Розетка 24 В в кабине",
    "area": "cab",
    "target": "cab"
  },
  "socket-24-frame": {
    "title": "Розетка 24 В на шасси",
    "area": "frame",
    "target": "frame"
  },
  "socket-12": {
    "title": "Выход 12 В бортового преобразователя",
    "area": "dash",
    "target": "socket"
  },
  "switch-12": {
    "title": "Клавиша розетки 12 В",
    "area": "dash",
    "target": "switch"
  },
  "converter-24-12": {
    "title": "Преобразователь питания 24/12 В",
    "area": "converter",
    "target": "converter"
  },
  "tachograph": {
    "title": "Тахограф в верхней консоли",
    "area": "roof",
    "target": "tach"
  },
  "audio": {
    "title": "Аудиоблок верхней консоли",
    "area": "roof",
    "target": "audio"
  },
  "ecu-relay-zone": {
    "title": "Зона реле электронных систем",
    "area": "center",
    "target": "relays"
  },
  "ecu-lower-zone": {
    "title": "Нижняя центральная зона электронных блоков",
    "area": "center",
    "target": "lower"
  },
  "radio-antenna": {
    "title": "Радиоустройство и наружная антенна",
    "area": "radio",
    "target": "radio"
  }
} as const;
type Key=keyof typeof cards;
export type Maz5440SCabPowerSketchKey=`maz-5440-s-cab-power-${Key}`;
const prefix='maz-5440-s-cab-power-';
export function isMaz5440SCabPowerSketch(x:unknown):x is Maz5440SCabPowerSketchKey{return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(cards,x.slice(prefix.length))}
export function isMaz5440SCabPowerFunctional(x:unknown){return x==='maz-5440-s-cab-power-converter-24-12'||x==='maz-5440-s-cab-power-radio-antenna';}
const plate='#213b50',dark='#122336',edge='#91b3c9',ink='#eaf4ff',gold='#ffd276';
function Label({x,y,children}:{x:number;y:number;children:ReactNode}){return <text x={x} y={y} textAnchor="middle" fill={ink} fontSize="14">{children}</text>}
function Node({x,y,w,h,active,label,children,focus=true}:{x:number;y:number;w:number;h:number;active:boolean;label:string;children?:ReactNode;focus?:boolean}){
 return <g data-tech-zoom-target={active&&focus||undefined}>
  <rect x={x} y={y} width={w} height={h} rx="10" fill={active?'#514526':plate} stroke={active?gold:edge} strokeWidth={active?3:2}/>
  {children}<Label x={x+w/2} y={y+h-12}>{label}</Label>
 </g>;
}
function Socket({x,y}:{x:number;y:number}){return <g transform={`translate(${x},${y})`} stroke={edge} strokeWidth="2" fill={dark}><circle r="13"/><path d="M-5-4v7m10-7v7M-2 7h4"/></g>}
export function Maz5440SCabPowerSketch({kind}:{kind:Maz5440SCabPowerSketchKey}){
 const k=kind.slice(prefix.length) as Key,c=cards[k],sel=(key:string)=>c.target===key;
 const assigned=c.area==='converter'||c.area==='radio';
 return <svg viewBox="0 0 640 350" role="img" aria-label={c.title} data-maz-s-cab-power={k}>
   <rect x="2" y="2" width="636" height="346" rx="18" fill={dark}/>
   <text x="24" y="42" fill={ink} fontSize={c.title.length>37?'18':'21'} fontWeight="700">{c.title}</text>
   <text x="614" y="33" fill={gold} fontSize="12" textAnchor="end">TRAKSOS</text>
   <text x="24" y="68" fill={edge} fontSize="14">МАЗ‑5440С5/С9 · исполнение сверить по машине</text>
   {c.area==='cab'&&<g>
    <path d="M77 276l26-101 144-57h260l49 38v120z" fill={plate} stroke={edge} strokeWidth="3"/>
    <path d="M245 173h278m-288-3v86m-97-55h70" fill="none" stroke={edge} strokeWidth="2"/>
    <Label x={317} y={158}>Панель приборов</Label><Label x={150} y={242}>Водитель</Label>
    <Node x={402} y={190} w={126} h={68} active={true} label="24 В · кабина"><Socket x={465} y={213}/></Node>
   </g>}
   {c.area==='frame'&&<g>
    <path d="M68 201h500l-18 83H95z" fill={plate} stroke={edge} strokeWidth="3"/>
    <path d="M171 136l30-23h237l27 21v103H171z" fill={dark} stroke={edge} strokeWidth="3"/>
    <Label x={318} y={150}>Батарейный контейнер</Label>
    <Node x={70} y={176} w={137} h={72} active={true} focus={false} label="Передняя стенка"><Socket x={138} y={200}/></Node>
    <Node x={433} y={176} w={137} h={72} active={true} focus={false} label="Задняя стенка"><Socket x={502} y={200}/></Node>
    <Label x={320} y={267}>Варианты размещения, не две розетки</Label>
   </g>}
   {c.area==='dash'&&<g>
    <path d="M66 281l35-126 43-34h335l94 43v117z" fill={plate} stroke={edge} strokeWidth="3"/>
    <Label x={320} y={152}>Фрагмент приборной панели</Label>
    <Node x={148} y={177} w={147} h={84} active={sel('switch')} label="Клавиша 12V">
     <rect x="199" y="189" width="43" height="36" rx="5" fill={dark} stroke={edge}/><Label x={220} y={212}>12V</Label>
    </Node>
    <Node x={355} y={177} w={147} h={84} active={sel('socket')} label="Розетка 12 В"><Socket x={428} y={209}/></Node>
   </g>}
   {c.area==='converter'&&<g>
    <path d="M196 195h41m-7-6 7 6-7 6m168-6h41m-7-6 7 6-7 6" fill="none" stroke={gold} strokeWidth="3"/>
    <Node x={44} y={155} w={151} h={80} active={false} label="Борт 24 В"><path d="M91 176h55v25H91zM104 174v-4h30v4" fill="none" stroke={edge}/></Node>
    <Node x={240} y={155} w={158} h={80} active={true} label="Преобразователь"><path d="M287 197l61-24m-26 0h26v23" fill="none" stroke={gold} strokeWidth="2"/></Node>
    <Node x={441} y={155} w={151} h={80} active={false} label="Выход 12 В"><Socket x={516} y={182}/></Node>
   </g>}
   {c.area==='roof'&&<g>
    <path d="M66 242l27-98 45-27h357l66 31 16 94z" fill={plate} stroke={edge} strokeWidth="3"/>
    <path d="M156 136h330l-15 37H172z" fill={dark} stroke={edge}/>
    <Label x={320} y={156}>Верхние полки</Label>
    <Node x={155} y={178} w={146} h={69} active={sel('tach')} label="Тахограф"><path d="M198 197h58v15h-58z" fill={dark} stroke={edge}/></Node>
    <Node x={332} y={178} w={146} h={69} active={sel('audio')} label="Аудиоблок"><path d="M365 197h63m-62 7h40m33 1h8" stroke={edge} strokeWidth="3"/></Node>
    <path d="M105 250h420v31H105z" fill={dark} stroke={edge}/><Label x={317} y={270}>Верхняя кромка лобового стекла</Label>
   </g>}
   {c.area==='center'&&<g>
    <path d="M70 282l20-135 76-24h309l80 36 15 123z" fill={plate} stroke={edge} strokeWidth="3"/>
    <circle cx="153" cy="197" r="36" fill={dark} stroke={edge} strokeWidth="2"/>
    <Label x={152} y={200}>Руль</Label>
    <Node x={227} y={142} w={160} h={57} active={sel('relays')} label="27 · реле и защита"/>
    <Node x={406} y={163} w={120} h={57} active={false} label="28 · БКА"/>
    <Node x={227} y={210} w={160} h={57} active={sel('lower')} label="29 · блоки ниже"/>
   </g>}
   {c.area==='radio'&&<g>
    <path d="M113 271V158l78-42h226l64 49v106zM390 149v100" fill={plate} stroke={edge} strokeWidth="3"/>
    <Node x={145} y={172} w={180} h={79} active={false} label="Устройство в кабине">
     <rect x="211" y="180" width="47" height="32" fill={dark} stroke={edge}/>
    </Node>
    <path d="M324 206H448m-7-6 7 6-7 6" fill="none" stroke={gold} strokeWidth="2" strokeDasharray="6 5"/>
    <Node x={449} y={170} w={147} h={82} active={true} label="Наружная антенна">
     <path d="M523 207v-25m-11 0a14 14 0 0 1 22 0m-16 8a7 7 0 0 1 10 0" fill="none" stroke={gold} strokeWidth="2"/>
    </Node>
    <Label x={325} y={295}>Точка крепления и трасса не установлены</Label>
   </g>}
   <text x="24" y="325" fill={edge} fontSize="13">{assigned?'Функциональная карта · не монтаж':'Зоны по РЭ · условные ориентиры, не монтаж'}</text>
 </svg>;
}
