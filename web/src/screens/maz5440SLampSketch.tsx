const panels={
 front:['Передняя блок-фара','Крупные крышки: ближний / дальний','Малые: габарит / поворот'],
 fog:['Передняя противотуманная фара','Крышка и колодка отдельной ПТФ','Ориентир корпуса, не точка крепления'],
 side:['Боковой габаритный фонарь','Два крепления корпуса','Руководство предусматривает замену фонаря целиком'],
 rear:['Задний комбинированный фонарь','Рассеиватель и общий корпус','Порядок патронов здесь не обозначен'],
 coupling:['Освещение сцепки','Фара рядом с разъёмами за кабиной','Ориентир: площадка под группой разъёмов'],
} as const;
type Key=keyof typeof panels;
export type Maz5440SLampSketchKey=`maz-5440-s-lamp-${Key}`;
const prefix='maz-5440-s-lamp-';
export function isMaz5440SLampSketch(value:unknown):value is Maz5440SLampSketchKey{
 return typeof value==='string'&&value.startsWith(prefix)&&Object.hasOwn(panels,value.slice(prefix.length));
}
const focus={fill:'#fbbf2438',stroke:'#fbbf24',strokeWidth:3,rx:14} as const;
export function Maz5440SLampSketch({kind}:{kind:Maz5440SLampSketchKey}){
 const key=kind.slice(prefix.length) as Key,[title,note,detail]=panels[key];
 return <svg viewBox="0 0 640 360" role="img" aria-label={title} data-maz-s-lamp={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x={3} y={3} width={634} height={354} rx={18} fill="#111a24" stroke="#334155" strokeWidth={2}/>
  <text x={25} y={30} fill="#fbbf24" fontSize={13} fontWeight={700}>TRAKSOS · МАЗ-5440С5/С9</text>
  <text x={25} y={60} fill="#f8fafc" fontSize={24} fontWeight={700}>{title}</text>
  {key==='front'&&<g stroke="#94a3b8" strokeWidth={4}>
   <path d="M92 115 Q110 91 142 94 L525 107 Q551 116 552 147 L547 217 Q542 242 512 251 L123 261 Q92 252 92 224Z" fill="#26394c"/>
   <path d="M139 196 H508 M296 117 V233" stroke="#526982" strokeWidth={2} fill="none"/>
   <rect x="177" y="126" width="297" height="103" {...focus}/>
   <rect x="289" y="146" width="64" height="48" fill="none" stroke="none" data-tech-zoom-target="true"/>
   <circle cx="236" cy="174" r="36" fill="#111a24"/><circle cx="415" cy="174" r="36" fill="#111a24"/>
   <circle cx="126" cy="151" r="15" fill="#111a24"/><circle cx="126" cy="216" r="15" fill="#111a24"/>
   <path d="M236 140v13m179-13v13m-289-14v8m0 53v8" stroke="#e2e8f0"/>
  </g>}
  {key==='rear'&&<g stroke="#94a3b8" strokeWidth={3}>
   <path d="M116 132 L538 118 L554 213 L130 229Z" fill="#3b2733"/>
   <rect x="98" y="103" width="460" height="143" {...focus}/>
   <path d="M119 143 L526 130 L538 199 L132 215Z" fill="#733841"/>
   <path d="M239 141 L321 138 L329 204 L244 208Z" fill="#a86720"/>
   <path d="M408 135 L476 133 L486 200 L415 202Z" fill="#8496a7"/>
   <circle cx="155" cy="181" r="7" stroke="#e2e8f0" fill="#111a24"/><circle cx="510" cy="168" r="7" stroke="#e2e8f0" fill="#111a24"/>
   <rect x="281" y="148" width="64" height="56" fill="none" stroke="none" data-tech-zoom-target="true"/>
  </g>}
  {key==='fog'&&<g stroke="#94a3b8" strokeWidth={4}>
   <path d="M227 110 Q367 95 426 139 V205 Q364 254 227 240Z" fill="#37485b"/>
   <rect x="158" y="106" width="153" height="153" {...focus} data-tech-zoom-target="true"/>
   <ellipse cx="227" cy="175" rx="60" ry="65" fill="#223244"/>
   <path d="M201 198q-42 30 -71 23l-16 13" fill="none"/>
   <rect x="86" y="222" width="35" height="24" rx="5" fill="#111a24"/>
   <g fill="#e2e8f0"><circle cx="229" cy="126" r="5"/><circle cx="229" cy="222" r="5"/></g>
  </g>}
  {key==='side'&&<g stroke="#94a3b8" strokeWidth={3}>
   <path d="M163 229L511 211l11 30-350 15z" fill="#273649"/>
   <rect x="184" y="114" width="251" height="114" rx="15" fill="#4a3720"/>
   <rect x="193" y="120" width="231" height="102" {...focus}/>
   <rect x="277" y="147" width="58" height="45" fill="none" stroke="none" data-tech-zoom-target="true"/>
   <path d="M211 201l195-54m-195 40 177-49m-109 70 127-35" stroke="#f59e0b" opacity=".75"/>
   <circle cx="227" cy="174" r="8" fill="#162233"/><circle cx="392" cy="174" r="8" fill="#162233"/>
  </g>}
  {key==='coupling'&&<g stroke="#94a3b8" strokeWidth={3}>
   <path d="M93 99 H220 V239 H93Z" fill="#34485c"/><path d="M98 220h120m-108-88h106m-106 49h106" opacity=".6"/>
   <path d="M153 246 L447 202 L551 229 L259 277Z" fill="#536579"/><path d="M189 244L284 269M235 238l98 23m-52-30 98 22m-56-29 102 23m-57-30 102 22" stroke="#8396ab"/>
   <path d="M230 220 L481 166 L515 178 L265 236Z" fill="#687689"/>
   <rect x="239" y="86" width="106" height="125" {...focus} data-tech-zoom-target="true"/>
   <path d="M281 164v53l16-3v-53" fill="#526982"/>
   <circle cx="288" cy="129" r="34" fill="#223144"/><circle cx="288" cy="129" r="25" fill="#e1b45a"/>
   <path d="M264 129h49m-44-13h39m-39 26h39m-20-38v50m-12-47v45m25-45v45" stroke="#324050" strokeWidth={2}/>
   <circle cx="365" cy="201" r="15" fill="#111a24"/><circle cx="406" cy="192" r="15" fill="#111a24"/><circle cx="447" cy="183" r="15" fill="#111a24"/>
  </g>}
  <text x={25} y={308} fill="#f8fafc" fontSize={18} fontWeight={700}>{note}</text>
  <text x={25} y={334} fill="#cbd5e1" fontSize={15}>{detail}</text>
 </svg>;
}
