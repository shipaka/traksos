const labels={
 b18:'B18 · сверху в задней крышке',b501:'B501 · слева в середине КПП',b502:'B502 · справа в середине КПП',
 b503:'B503 · на корпусе выжимного',b504:'B504 · на модуле диапазонов',bearing:'Соосно первичному валу',
 'range-module':'715.352 · модуль над фланцем','y900-b1':'Y900 b1 · связь с делителем',
 'y900-b2':'Y900 b2 · включение передачи','y900-b3':'Y900 b3 · выбор ряда',
} as const;
type Key=keyof typeof labels;
const prefix='actros-963-shift-node-';
export type ActrosShiftNodeSketchKey=`${typeof prefix}${Key}`;
export function isActrosShiftNodeSketch(x:unknown):x is ActrosShiftNodeSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(labels,x.slice(prefix.length));
}
export function isActrosShiftNodeFunctional(x:unknown):boolean{
 return isActrosShiftNodeSketch(x)&&x.startsWith(prefix+'y900-');
}
const ink='#263b55',orange='#9b4e14';
const frame={fill:'#deebf8',stroke:ink,strokeWidth:4,strokeLinejoin:'round' as const};
const focus={fill:'#ffe2ae',stroke:orange,strokeWidth:4,strokeLinejoin:'round' as const};
const text={fontFamily:'system-ui,sans-serif',fontWeight:650};
export function ActrosShiftNodeSketch({kind}:{kind:ActrosShiftNodeSketchKey}){
 const k=kind.slice(prefix.length) as Key;
 const side=k==='b501'||k==='b502',rear=k==='b18'||k==='b504'||k==='range-module',clutch=k==='b503'||k==='bearing';
 const inner=isActrosShiftNodeFunctional(kind);
 return <svg viewBox="0 0 640 338" aria-label={labels[k]} role="img" data-actros-shift-node={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="332" rx="18" fill="#f9fbfe" stroke="#b3c5d6" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...text}>TRAKSOS · ACTROS 963</text>
  <text x="615" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...text}>715 / G5G</text>
  <text x="26" y="87" fill={ink} fontSize="25" {...text}>{labels[k]}</text>
  {side&&<>
   <path {...frame} d="M125 117h98l66 29h145l44 24h48v83h-48l-44 24H289l-66 26h-98z"/>
   <path d="M151 127v166m68-164v160m75-129v105m43-105v105m45-105v105m46-105v105" fill="none" stroke="#6383a1" strokeWidth="3"/>
   <path d="M125 207h-46v-11H59v29h20v-9h46m402-18h43v30h-43" fill={ink}/>
   <circle cx="353" cy={k==='b501'?278:143} r="12" {...focus}/>
   <path d={k==='b501'?'M367 278h41l22 18':'M367 144h28l33-24'} stroke={orange} strokeWidth="3" fill="none"/>
   <text x="443" y={k==='b501'?304:123} fill={orange} fontSize="23" {...text}>{k.toUpperCase()}</text>
   <text x="58" y="263" fill={ink} fontSize="18" {...text}>Перед</text>
   <text x="540" y="263" fill={ink} fontSize="18" {...text}>Зад</text>
  </>}
  {rear&&<>
   <path {...frame} d="M181 154q20-35 60-35h161q41 0 58 35l28 68-46 60H199l-47-60z"/>
   <circle cx="320" cy="228" r="44" fill="#f9fbfe" stroke={ink} strokeWidth="4"/>
   <circle cx="320" cy="228" r="27" fill="#f9fbfe" stroke={ink} strokeWidth="3"/>
   <circle cx="320" cy="228" r="8" fill={ink}/>
   {k==='b18'?<><circle cx="282" cy="143" r="12" {...focus}/><path d="M269 143h-67l-24-18" stroke={orange} strokeWidth="4" fill="none"/><text x="111" y="127" fill={orange} fontSize="22" {...text}>B18</text></>:<>
    <rect x="258" y="133" width="124" height="48" rx="12" {...(k==='range-module'?focus:frame)}/>
    {k==='b504'?<><circle cx="358" cy="152" r="11" {...focus}/><path d="M370 151h96" stroke={orange} strokeWidth="3"/><text x="480" y="158" fill={orange} fontSize="22" {...text}>B504</text></>:<><path d="M383 157h87" stroke={orange} strokeWidth="3"/><text x="484" y="164" fill={orange} fontSize="22" {...text}>Модуль</text></>}
   </>}
   <path d="M365 228h105l20 24" stroke={ink} strokeWidth="3" fill="none"/><text x="484" y="277" fill={ink} fontSize="19" {...text}>Фланец</text>
  </>}
  {clutch&&<>
   <path {...frame} d="M250 123h132l63 42v92l-64 44H250l-64-44v-92z"/>
   <circle cx="315" cy="210" r="58" {...(k==='bearing'?focus:frame)}/>
   <circle cx="315" cy="210" r="27" fill="#f9fbfe" stroke={ink} strokeWidth="4"/>
   <circle cx="315" cy="210" r="15" fill={ink}/>
   <path d="M315 208l107 44h67" stroke={ink} strokeWidth="3" fill="none"/>
   <text x="462" y="280" fill={ink} fontSize="18" {...text}>Первичный вал</text>
   {k==='b503'?<><rect x="254" y="148" width="29" height="23" rx="5" {...focus}/><path d="M254 155h-81l-25-16" stroke={orange} strokeWidth="3" fill="none"/><text x="82" y="142" fill={orange} fontSize="22" {...text}>B503</text></>:<><path d="M258 204h-79" stroke={orange} strokeWidth="3"/><text x="44" y="211" fill={orange} fontSize="21" {...text}>Выжимной</text></>}
  </>}
  {inner&&<>
   <rect x="50" y="144" width="153" height="110" rx="18" {...frame}/>
   <path d="M66 166h115m-115 66h115m-82-47h53v29H99z" stroke={ink} strokeWidth="3" fill="none"/>
   <text x="74" y="284" fill={ink} fontSize="21" {...text}>Y900</text>
   <path d="M204 201h71m-13-9 13 9-13 9m167-9h72m-13-9 13 9-13 9" stroke={orange} strokeWidth="4" fill="none"/>
   <rect x="278" y="175" width="150" height="53" rx="11" {...focus}/>
   <path d={k==='y900-b1'?'M291 201h31m0-14h28v29h-28zm28 14h58':k==='y900-b2'?'M292 201h61m0-14h27v29h-27zm27 14h32':'M291 201h48m0-14h26v29h-26zm26 14h46'} stroke={orange} strokeWidth="3" fill="none"/>
   <text x="282" y="255" fill={orange} fontSize="20" {...text}>{k==='y900-b1'?'Шток делителя':k==='y900-b2'?'Ход передачи':'Ход выбора ряда'}</text>
   <rect x="503" y="166" width="81" height="68" rx="11" {...frame}/>
   <text x="525" y="208" fill={ink} fontSize="24" {...text}>A5</text>
   <text x="439" y="185" fill={ink} fontSize="17" {...text}>PWM</text>
  </>}
  <text x="27" y="322" fontSize="15" fontFamily="system-ui,sans-serif" fill="#526477">{inner?'Функциональная связь · не расположение':side?'Условный вид сверху · не в масштабе':'Авторский ориентир · отметки условные'}</text>
 </svg>;
}
