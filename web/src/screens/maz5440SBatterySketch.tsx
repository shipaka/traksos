const maps={"pair":["Стартерные батареи в контейнере","tray","pair"],"case":["Крышка и крепление АКБ","tray","case"],"main-switch":["Силовой выключатель на контейнере","wall","wall"],"remote":["Дистанционная клавиша D","dash","remote"],"interlock":["Блокировка команды зажиганием","signal","interlock"],"indicator":["Индикатор C отключателя АКБ","dash","indicator"],"voltage":["Напряжение на дисплее A","dash","voltage"],"terminals":["Выводы АКБ и полярность","tray","term"],"after-stop":["Пауза перед отсоединением АКБ","timeline","stop"],"charging":["АКБ и бортовой зарядный контур","signal","charge"]} as const;
type Key=keyof typeof maps;
const prefix='maz-5440-s-battery-';
export type Maz5440SBatteryKey=`${typeof prefix}${Key}`;
export function isMaz5440SBatterySketch(k:unknown):k is Maz5440SBatteryKey{return typeof k==='string'&&k.startsWith(prefix)&&Object.hasOwn(maps,k.slice(prefix.length))}
const plate='#273d51',blue='#92b4ca',gold='#ffd176',ink='#edf5fa',dark='#122336';
function Acc({x,y}:{x:number;y:number}){return <g transform={`translate(${x},${y})`} stroke={blue} fill={dark} strokeWidth="2"><rect width="111" height="58" rx="8"/><path d="M17 0v-8h14v8m47 0v-8h14v8M17 22h15m53 0h15m-7-7v14"/></g>}
function Slot({x,y,mark,text,children}:{x:number;y:number;mark:boolean;text:string;children?:import('react').ReactNode}){return <g data-tech-zoom-target={mark||undefined}>
 <rect x={x} y={y} width="142" height="91" rx="10" stroke={mark?gold:blue} strokeWidth={mark?3:2} fill={mark?'#4b4332':plate}/>
 {children}<text x={x+71} y={y+75} textAnchor="middle" fill={ink}>{text}</text>
 </g>}
export function Maz5440SBatterySketch({kind}:{kind:Maz5440SBatteryKey}){
 const key=kind.slice(prefix.length) as Key,[title,zone,target]=maps[key];
 return <svg viewBox="0 0 640 358" role="img" aria-label={title} data-maz-s-battery={key}>
 <rect x="2" y="2" width="636" height="354" rx="16" fill={dark}/>
 <g fontSize="15" fontFamily="system-ui,sans-serif" fill={ink}>
 <text x="24" y="40" fontWeight="700" fontSize={title.length>29?19:22}>{title}</text><text x="616" y="35" textAnchor="end" fill={gold} fontSize="12">TRAKSOS</text>
 <text x="24" y="67" fill={blue}>МАЗ‑5440С5/С9 · ориентиры без заводской распиновки</text>
 {zone==='tray'&&<g>
  <path d="M99 243l40 57h377l25-57zM96 197h450" fill={plate} stroke={blue} strokeWidth="3"/>
  <rect x="125" y="135" width="391" height="132" rx="12" fill={dark} stroke={blue} strokeWidth="2"/>
  <path d="M125 131l38-43h313l40 43z" fill={plate} stroke={target==='case'?gold:blue} strokeWidth="3"/>
  <g data-tech-zoom-target={target==='case'||undefined}><text x="322" y="116" textAnchor="middle">Крышка контейнера</text>{target==='case'&&<path d="M283 128h78" stroke={gold} strokeWidth="3"/>}</g>
  <Acc x={192} y={179}/><Acc x={326} y={179}/>
  {target==='pair'&&<g data-tech-zoom-target="true"><rect x="183" y="163" width="264" height="83" rx="8" fill="none" stroke={gold} strokeWidth="3"/><text x="321" y="277" textAnchor="middle">Стартерные батареи</text></g>}
  {target==='term'&&<g data-tech-zoom-target="true" fill={gold} stroke={gold} strokeWidth="2"><circle cx="217" cy="170" r="13" fill="none"/><circle cx="277" cy="170" r="13" fill="none"/><text x="245" y="151" fill={ink} stroke="none" textAnchor="middle">Выводы − и +</text></g>}
  <text x="322" y="327" textAnchor="middle" fill={blue}>Контейнер на шасси · сторона не задана</text>
 </g>}
 {zone==='wall'&&<g>
  <path d="M41 255h558l-38 42H82z" fill={plate} stroke={blue} strokeWidth="3"/>
  <path d="M186 159l36-42h191l41 42v93H186z" fill={plate} stroke={blue} strokeWidth="2"/>
  <text x="320" y="144" textAnchor="middle">Контейнер АКБ</text>
  <Slot x={32} y={155} mark={false} text="Передняя стенка"><circle cx="103" cy="187" r="15" stroke={gold} fill={dark}/><path d="M94 193l17-13" stroke={gold} strokeWidth="3"/></Slot>
  <Slot x={468} y={155} mark={false} text="Задняя стенка"><circle cx="539" cy="187" r="15" stroke={gold} fill={dark}/><path d="M530 193l17-13" stroke={gold} strokeWidth="3"/></Slot>
  <g data-tech-zoom-target="true"><text x="320" y="204" textAnchor="middle" fill={gold}>Один выключатель +24 В</text><text x="320" y="228" textAnchor="middle">Два варианта установки</text></g>
 </g>}
 {zone==='dash'&&<g>
  <path d="M55 278V172l85-51h345l99 51v106z" fill={plate} stroke={blue} strokeWidth="3"/>
  <circle cx="94" cy="256" r="30" fill={dark} stroke={blue} strokeWidth="2"/>
  <text x="95" y="301" textAnchor="middle" fill={blue}>Руль</text>
  <Slot x={126} y={164} mark={target==='remote'} text="D · команда"><rect x="164" y="181" width="65" height="33" rx="6" stroke={blue} fill={dark}/><text x="197" y="204" textAnchor="middle">D</text></Slot>
  <Slot x={276} y={164} mark={target==='indicator'} text="C · индикатор"><circle cx="347" cy="199" r="18" stroke={gold} strokeWidth="2" fill={dark}/><text x="347" y="204" textAnchor="middle">C</text></Slot>
  <Slot x={426} y={164} mark={target==='voltage'} text="A · напряжение"><rect x="461" y="181" width="72" height="35" rx="6" stroke={blue} fill={dark}/><text x="497" y="204" textAnchor="middle">… В</text></Slot>
  <text x="350" y="311" textAnchor="middle" fill={blue}>Метки по РЭ, не координаты на щитке</text>
 </g>}
 {zone==='signal'&&<g>
  <path d="M193 196h48m-8-6 8 6-8 6m165-6h48m-8-6 8 6-8 6" fill="none" stroke={gold} strokeWidth="3"/>
  <Slot x={44} y={155} mark={false} text={target==='interlock'?'Клавиша D':'Генератор'}>
   {target==='interlock'?<rect x="96" y="171" width="39" height="40" rx="7" stroke={blue} fill={dark}/>:<><circle cx="115" cy="192" r="19" fill={dark} stroke={blue}/><text x="115" y="197" textAnchor="middle">G</text></>}
  </Slot>
  <Slot x={249} y={155} mark text={target==='interlock'?'Замок зажигания':'Регулятор'}>
   {target==='interlock'?<path d="M290 195a12 12 0 1 1 24 0h22v-6h12v10h-34" fill="none" stroke={gold} strokeWidth="3"/>:<path d="M291 205h14l9-23 13 24 13-16h15" stroke={gold} fill="none" strokeWidth="3"/>}
  </Slot>
  <Slot x={451} y={155} mark={false} text={target==='interlock'?'D блокируется':'АКБ'}><g transform="translate(485 171) scale(.67)"><Acc x={0} y={10}/></g></Slot>
  <text x="322" y="300" textAnchor="middle" fill={blue}>Функциональная связь · не электрическая цепь</text>
 </g>}
 {zone==='timeline'&&<g>
  <path d="M108 208h429m-8-6 8 6-8 6" fill="none" stroke={blue} strokeWidth="3"/>
  <Slot x={42} y={154} mark={false} text="Мотор остановлен"><path d="M93 185h18v-8h20v8h14v28H93z" fill={dark} stroke={blue}/></Slot>
  <Slot x={249} y={154} mark text="Пауза ≥ 5 мин"><circle cx="320" cy="192" r="19" fill={dark} stroke={gold}/><path d="M320 178v16l10 4" fill="none" stroke={gold} strokeWidth="2"/></Slot>
  <Slot x={456} y={154} mark={false} text="Сервис по РЭ"><g transform="translate(490 170) scale(.67)"><Acc x={0} y={10}/></g></Slot>
  <text x="320" y="296" textAnchor="middle" fill={blue}>Не разрывать силовую цепь на работающем моторе</text>
 </g>}
 </g></svg>;
}
