import {useId} from 'react';
export type Maz5440SConfigSketchKey=`maz-5440-${'c5'|'c9'}-${'air'|'leaf'}-config`;
export function isMaz5440SConfigSketch(x:unknown):x is Maz5440SConfigSketchKey{
 return typeof x==='string'&&/^maz-5440-(?:c5-(?:air|leaf)|c9-air)-config$/.test(x);
}

export function Maz5440SConfigSketch({kind,path}:{kind:Maz5440SConfigSketchKey;path:[string,string,string]}){
 const c5=kind.includes('-c5-'),air=kind.includes('-air-');
 const title=useId(),desc=useId();
 return <svg viewBox="0 0 640 350" width="100%" role="img" aria-labelledby={title} aria-describedby={desc}
    data-maz-s-config={kind} style={{display:'block',maxWidth:'720px',height:'auto',marginInline:'auto',borderRadius:12}}>
  <title id={title}>МАЗ {c5?'5440С5':'5440С9'} · {path[1]} · {path[2]}</title>
  <desc id={desc}>Условный боковой вид: двигатель под кабиной, коробка за двигателем, тип подвески на задней оси. Это схема отличий, не карта креплений.</desc>
  <rect width="640" height="350" rx="12" fill="#101b29"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fb">
   <text x="24" y="34" fontWeight="760" fontSize="21">МАЗ-{c5?'5440С5':'5440С9'} · 4×2</text>
   <text x="617" y="32" fill="#ffc773" fontSize="13" textAnchor="end">TRAKSOS</text>
   <text x="24" y="59" fontSize="16" fill="#bfd3e1">Условный боковой вид · выбор комплектации</text>
   <path d={c5?'M73 221V149l33-55h146l18 42v85z':'M73 221V149l33-59h146l20 46v85z'} fill="#263e50" stroke="#7195ac" strokeWidth="2"/>
   <path d="M92 154l29-43h97l16 43H92zm101 7v45" fill="#122535" stroke="#7195ac" strokeWidth="2"/>
   <path d="M239 223h320m-296 24h287" fill="none" stroke="#7195ac" strokeWidth="6"/>
   <circle cx="142" cy="248" r="31" fill="#16293a" stroke="#718fa5" strokeWidth="3"/>
   <circle cx="493" cy="248" r="33" fill="#16293a" stroke="#718fa5" strokeWidth="3"/>
   <path d="M437 222l25-14h65l-16 14z" fill="#375567" stroke="#9eb8ca" strokeWidth="2"/>
   <rect x="177" y="184" width="61" height="31" rx="6" fill="#203849" stroke="#ffca70" strokeDasharray="4 3"/>
   <path d="M247 193h70l27 18-20 18h-76l-14-16z" fill="#375567" stroke="#ffca70" strokeWidth="2"/>
   {air?<g fill="#203849" stroke="#ffca70" strokeWidth="2">
      <rect x="462" y="222" width="25" height="32" rx="10"/><rect x="502" y="222" width="25" height="32" rx="10"/>
      <path d="M464 232h21m-21 10h21m19-10h21m-21 10h21"/>
     </g>:<g fill="none" stroke="#ffca70" strokeWidth="3"><path d="M440 235q49 41 96 0m-91 8q44 35 87 0"/></g>}
   <text x="209" y="175" fontSize="14" textAnchor="middle">{path[0]}</text>
   <text x="338" y="179" fontSize="15" textAnchor="middle">{path[1]}</text>
   <text x="483" y="196" fontSize="15" textAnchor="middle">Седло</text>
   <text x="489" y="302" fontSize="16" textAnchor="middle" fill="#ffc773">{air?'Пневматическая':'Рессорная'} задняя подвеска</text>
   <text x="23" y="329" fontSize="14" fill="#bfd3e1">Сверьте полный индекс · карта не задаёт положение креплений</text>
  </g>
 </svg>;
}
