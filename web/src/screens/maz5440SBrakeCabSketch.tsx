type FuseKey=`maz-5440-s-connector-${'1'|'2'|'3'}-${'a'|'b'|'v'|'g'}`;
export type Maz5440SBrakeCabKey=FuseKey|'maz-5440-s-pressure-rear'|'maz-5440-s-pressure-front'|'maz-5440-s-pressure-low'|'maz-5440-s-obd';
export function isMaz5440SBrakeCabSketch(value:unknown):value is Maz5440SBrakeCabKey{
 return typeof value==='string'&&/^maz-5440-s-(connector-[123]-[abvg]|pressure-(rear|front|low)|obd)$/.test(value);
}
const gold='#f5cb6b', panel='#273f55', line='#86a9c5', text='#f0f7ff', dark='#132235';
export function Maz5440SBrakeCabSketch({kind}:{kind:Maz5440SBrakeCabKey}){
 const connector=kind.startsWith('maz-5440-s-connector-');
 const pressure=kind.startsWith('maz-5440-s-pressure-');
 const [holder,position]=kind.split('-').slice(-2);
 const selected=kind.split('-').at(-1);
 return <svg viewBox="0 0 640 342" role="img" aria-label="Ориентиры МАЗ-5440С5 и С9" data-maz-s-brake-cab={kind}>
  <rect x="2" y="2" width="636" height="338" rx="19" fill={dark}/>
  <text x="23" y="35" fill={text} fontSize="21" fontWeight="700">МАЗ-5440С5 / С9</text><text x="616" y="33" fill={gold} textAnchor="end" fontSize="14">TRAKSOS</text>
  {connector?<g fontSize="17">
   <path d="M37 67h251v218H37z" fill={panel} stroke={line}/>
   {[70,185].map(x=><g key={x}><rect x={x} y="85" width="70" height="34" rx="6" fill={dark} stroke={line}/>{[93,102,111].map(y=><path key={y} d={'M'+(x+10)+' '+y+'h50'} stroke={line}/>)}</g>)}
   <rect x="57" y="137" width="211" height="65" rx="5" fill="#604a21" stroke={gold} strokeWidth="2.5"/><text x="163" y="176" textAnchor="middle" fill={text}>Электронные системы</text>
   <rect x="57" y="217" width="211" height="50" rx="6" fill={dark} stroke={line}/><text x="163" y="247" textAnchor="middle" fill={text}>Нижняя крышка</text>
   <path d="M268 167H306l19-43" stroke={gold} strokeWidth="2" fill="none"/>
   <rect x="326" y="70" width="277" height="106" rx="9" fill={panel} stroke={line}/>
   {['4','3','2','1'].map((h,i)=><g key={h}><rect x={345+i*59} y="89" width="47" height="61" rx="5" fill={h===holder?'#604a21':dark} stroke={h===holder?gold:line} strokeWidth={h===holder?3:1}/><text x={369+i*59} y="128" fill={h===holder?gold:text} textAnchor="middle">{h}</text></g>)}
   <path d={'M'+(369+(4-Number(holder))*59)+' 151v41l-16 31'} stroke={gold} strokeWidth="2" fill="none"/>
   <path d="M326 227h277v55h-277z" fill={panel} stroke={line}/>
   {(['g','v','b','a'] as const).map((s,i)=><g key={s}><rect x={345+59*i} y="213" width="39" height="52" rx="4" fill={s===position?'#604a21':dark} stroke={s===position?gold:line} strokeWidth={s===position?3:1}/><text x={364+59*i} y="247" fill={s===position?gold:text} textAnchor="middle">{{g:'Г',v:'В',b:'Б',a:'А'}[s]}</text></g>)}
   <text x="321" y="315" textAnchor="middle" fill={line} fontSize="15">Сначала проверьте крышку, номер кассеты и букву на корпусе</text>
  </g>:pressure?<g>
   <path d="M65 225V110q0-34 34-34h442q34 0 34 34v115z" fill={panel} stroke={line} strokeWidth="3"/>
   <rect x="111" y="96" width="418" height="112" rx="9" fill={dark} stroke={line}/>
   {[['rear','1 · Задний',135],['front','2 · Передний',338]].map(([k,label,x])=><g key={k}><rect x={x} y="121" width="166" height="61" rx="8" fill={selected===k?'#604a21':panel} stroke={selected===k?gold:line} strokeWidth={selected===k?3:1}/><text x={Number(x)+83} y="157" fill={text} fontSize="19" textAnchor="middle">{label}</text></g>)}
   {['Общий','Задний','Передний'].map((s,i)=><g key={s}><circle cx={177+i*140} cy="247" r="13" fill={selected==='low'?'#9c3e3a':panel} stroke={selected==='low'?'#ff8c84':line} strokeWidth="2"/><text x={177+i*140} y="287" fill={text} textAnchor="middle" fontSize="16">{s}</text></g>)}
   <text x="320" y="315" textAnchor="middle" fill={line} fontSize="15">Лампы — под шкалами; положение зависит от версии щитка</text>
  </g>:<g>
   <path d="M78 120h488v88H427v88H78z" fill={panel} stroke={line} strokeWidth="2"/>
   <path d="M78 120q126-77 250 0M444 140h87m-87 33h87" fill="none" stroke={line} strokeWidth="3"/>
   <circle cx="238" cy="164" r="58" fill={dark} stroke={line} strokeWidth="8"/><path d="M184 164h108m-54 0v55" stroke={line} strokeWidth="9"/><circle cx="238" cy="164" r="14" fill={panel}/>
   <path d="M212 279l13-16m53 16l13-16" stroke={line} strokeWidth="12" strokeLinecap="round"/>
   <rect x="92" y="221" width="81" height="50" rx="12" fill="#604a21" stroke={gold} strokeWidth="3" strokeDasharray="7 4"/>
   <path d="M172 239h149l33-24" stroke={gold} strokeWidth="2" fill="none"/>
   <text x="415" y="239" textAnchor="middle" fill={text} fontSize="18">OBD2 · зона поиска</text><text x="320" y="319" textAnchor="middle" fill={line} fontSize="15">Слева и ниже от водителя; кронштейн не указан</text>
  </g>}
 </svg>;
}
