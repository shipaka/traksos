const captions={a901:'За левым входом',a13:'Блок A13 на корпусе',a901b1:'B1 у выхода выхлопа',a901e:'Свеча E на вставке горелки','fuel-m2':'M2 внутри левого лонжерона',combustion:'Входы топлива и воздуха',coolant:'Вход и выход жидкости',circulation:'Циркуляция кабины D6G',s914:'Нижняя полка · S914',s915:'Верхняя полка · S915'} as const;
type Key=keyof typeof captions;
const prefix='actros-water-heater-';
export type ActrosWaterHeaterSketchKey=`${typeof prefix}${Key}`;
export function isActrosWaterHeaterSketch(x:unknown):x is ActrosWaterHeaterSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(captions,x.slice(prefix.length));
}
const functionalWaterHeaterKeys:readonly ActrosWaterHeaterSketchKey[]=[
 'actros-water-heater-combustion','actros-water-heater-coolant','actros-water-heater-circulation',
];
export function isActrosWaterHeaterFunctional(x:unknown):boolean{
 return isActrosWaterHeaterSketch(x)&&functionalWaterHeaterKeys.includes(x);
}
const ink='#26374d', gold='#9b4e14', dark='#18293e', paper='#f9fbfe', accent='#ffe4b9', blue='#dceaf8';
const text={fontFamily:'system-ui,sans-serif',fontWeight:650};
const frame={fill:blue,stroke:ink,strokeWidth:4,strokeLinejoin:'round' as const};
const target={fill:accent,stroke:gold,strokeWidth:4,strokeLinejoin:'round' as const};
export function ActrosWaterHeaterSketch({kind}:{kind:ActrosWaterHeaterSketchKey}){
 const k=kind.slice(prefix.length) as Key;
 const parts=k==='a13'||k==='a901b1'||k==='a901e'||k==='combustion'||k==='coolant';
 const ports=k==='combustion'||k==='coolant';
 return <svg viewBox="0 0 640 338" aria-label={captions[k]} role="img" data-actros-water-heater={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="18" fill={paper} stroke="#b3c5d6" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill={dark}/>
  <text x="23" y="36" fill="#fff" fontSize="21" {...text}>TRAKSOS · ACTROS 963</text>
  <text x="617" y="36" fill="#ffd394" fontSize="19" textAnchor="end" {...text}>D6M / D6N</text>
  <text x="27" y="89" fill={dark} fontSize="25" {...text}>{captions[k]}</text>
  {k==='a901'&&<>
   <path {...frame} d="M67 244V169L126 113H318Q348 113 348 137V242H247Q233 204 194 204T142 242Z"/>
   <path d="M105 169l32-39h77v39zM226 130h86v91h-79" stroke={ink} strokeWidth="3" fill="none"/>
   <rect x="237" y="197" width="53" height="31" rx="8" {...target}/>
   <circle cx="194" cy="248" r="32" fill="#f3f6fb" stroke={ink} strokeWidth="4"/>
   <path d="M109 250h30m-55 12h51m153-52h69l26-32" fill="none" stroke={gold} strokeWidth="4"/>
   <text x="394" y="178" fill={gold} fontSize="22" {...text}>A901 на полу</text><text x="394" y="207" fill={ink} fontSize="19" {...text}>Позади входа</text>
  </>}
  {parts&&<>
   <path {...frame} d="M123 190q0-30 30-30h279q38 0 38 35v42q0 27-34 27H150q-27 0-27-25Z"/>
   <path d="M192 162v101m223-102v102m-21-84h-89l-99 31 99 32h89m-38-64v63m-25-63v63m-24-63v63" stroke="#607f9d" strokeWidth="3" fill="none"/>
   {!ports&&<text x="247" y="295" fill={ink} fontSize="18" {...text}>Корпус отопителя A901</text>}
   {k==='a13'&&<><rect x="161" y="121" width="97" height="40" rx="7" {...target}/><path d="M266 141h63" stroke={gold} strokeWidth="4"/><text x="343" y="148" fill={gold} fontSize="21" {...text}>A13 · снаружи</text></>}
   {k==='a901b1'&&<><path d="M425 246v30h37" stroke={ink} strokeWidth="11" fill="none"/><circle cx="424" cy="238" r="11" {...target}/><path d="M436 237l54-42h23" stroke={gold} strokeWidth="4" fill="none"/><text x="526" y="200" fill={gold} fontSize="24" {...text}>B1</text></>}
   {k==='a901e'&&<><path d="M218 188l40 23m-43-32 19 10" stroke={gold} strokeWidth="8" strokeLinecap="round"/><path d="M222 182l-28-43h-35" stroke={gold} strokeWidth="3" fill="none"/><text x="45" y="145" fill={gold} fontSize="23" {...text}>Свеча E</text></>}
   {k==='combustion'&&<><path d="M52 223h67m-13-10 13 10-13 10m156-102v24m-9-9 9 10 9-10m198 77h112m-16-10 16 10-16 10" fill="none" stroke={gold} strokeWidth="4"/>
    <text x="32" y="200" fill={gold} fontSize="20" {...text}>V · воздух</text><text x="215" y="124" fill={gold} fontSize="20" {...text}>K · топливо</text><text x="485" y="196" fill={gold} fontSize="20" {...text}>A · выхлоп</text>
   </>}
   {k==='coolant'&&<><path d="M95 141h89v18m-9-10 9 10 9-10m203 10v-18h153m-10-10 10 10-10 10" fill="none" stroke={gold} strokeWidth="4"/><text x="77" y="126" fill={gold} fontSize="21" {...text}>KE · вход</text><text x="452" y="125" fill={gold} fontSize="21" {...text}>KA · выход</text></>}
  </>}
  {k==='fuel-m2'&&<>
   <path d="M69 137h496v28H69zm0 130h496v28H69zM132 167v98m340-98v98" fill={blue} stroke={ink} strokeWidth="4"/>
   <rect x="258" y="167" width="85" height="31" rx="14" {...target}/>
   <path d="M239 182h18m86 0h19m-91 14-18 25h-28" stroke={gold} strokeWidth="4" fill="none"/>
   <text x="84" y="125" fill={ink} fontSize="19" {...text}>Левый лонжерон</text><text x="86" y="228" fill={gold} fontSize="22" {...text}>M2 · топливо</text>
  </>}
  {k==='circulation'&&<>
   <rect x="66" y="143" width="119" height="66" rx="14" {...target}/><text x="92" y="185" fill={gold} fontSize="23" {...text}>A901</text>
   <path d="M186 171h108m-15-9 15 9-15 9m47-9h86m-13-9 13 9-13 9m105 35v54H185m18-9-18 9 18 9M91 263v-51" fill="none" stroke={gold} strokeWidth="5"/>
   <path {...frame} d="m295 157 33 26v-26l-33 26z"/>
   <rect x="415" y="132" width="120" height="79" rx="13" {...frame}/><path d="M436 146v50m19-50v50m19-50v50m19-50v50m19-50v50" stroke={ink} strokeWidth="3"/>
   <circle cx="148" cy="263" r="26" {...frame}/><path d="m152 253-15 10 15 10z" fill={ink}/>
   <text x="293" y="214" fill={ink} fontSize="19" {...text}>Y49</text><text x="423" y="242" fill={ink} fontSize="18" {...text}>Кабина</text><text x="195" y="293" fill={ink} fontSize="19" {...text}>Насос A901 M2 · обратная ветвь</text>
  </>}
  {(k==='s914'||k==='s915')&&<>
   <path {...frame} d="M122 121h345v146H122zM141 155h259v20H141zm0 76h259v20H141z"/>
   <path d="M160 147h206v8H160zm0 76h206v8H160zM151 172v53m66-53v53m-66-12h66m-66-20h66" stroke={ink} strokeWidth="3" fill="#f9fbfe"/>
   <rect x="414" y={k==='s915'?142:218} width="29" height="22" rx="4" {...target}/>
   <circle cx="436" cy={k==='s915'?149:225} r="3" fill={gold}/>
   <path d={k==='s915'?'M446 152h47':'M446 228h47'} fill="none" stroke={gold} strokeWidth="3"/>
   <text x="506" y={k==='s915'?158:234} fill={gold} fontSize="23" {...text}>{k.toUpperCase()}</text>
  </>}
  <text x="27" y="322" fontSize="15" fontFamily="system-ui,sans-serif" fill="#526477">Авторский ориентир · не в масштабе</text>
 </svg>;
}
