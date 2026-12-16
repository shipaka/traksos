import {useId} from 'react';
const cases={
 '38507':['cab','38507 · свет потолка и койки'],
 '38508':['cab','38508 · свет над дверями, потолок и койка'],
 '4dr02':['rear','4DR02 · места подготовки, фонари не обязательны'],
 '4dr03':['rear','4DR03 · два рабочих фонаря'],
 '1ls02':['floor','1LS02 · проход под ковром пассажира'],
 '5jr02':['harness','5JR02 · между кабиной и рамой'],
 'bbec-1a':['dashboard','BBEC 1A · середина панели'],
 'bbec-2a':['dashboard','BBEC 2A · середина панели'],
 '33816':['battery','33816 · штатный отсек на раме'],
 '33841':['battery','33841 · два исполнения расположения'],
 'jost-sk36':['fifth','1HE06 · JOST SK36 на раме'],
 'jost-42-sensoric':['fifth','1HE15 / 1HE16 · Sensoric на седле'],
 'rockinger-400':['coupling','60237 · Rockinger 400'],
 'rockinger-430':['coupling','60239 · Rockinger 430'],
 '13302-trailer':['sockets','13302 · 15 контактов и две линии 7'],
 '62649-climate':['climate','62649 · внешний фильтр спереди кабины'],
} as const;
const prefix='renault-t-map-';
export type RenaultTSketchKey=`renault-t-map-${keyof typeof cases}`;
export function isRenaultTSketch(x:unknown):x is RenaultTSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(cases,x.slice(prefix.length));
}
const cabPath="M77 237v-83l34-63h135l29 42v104z";
const chassis="M86 236h461m-449 28h449";
export function RenaultTReferenceSketch({kind}:{kind:RenaultTSketchKey}){
 const key=kind.slice(prefix.length) as keyof typeof cases;
 const [zone,label]=cases[key];const title=useId(),desc=useId();
 const cabin=zone==='rear'||zone==='harness'||zone==='floor'||zone==='climate';
 return <svg role="img" aria-labelledby={title} aria-describedby={desc} width="100%" viewBox="0 0 640 360" data-renault-t-map={key}
  style={{display:'block',maxWidth:'720px',height:'auto',marginInline:'auto',borderRadius:12}}>
  <title id={title}>{label}</title>
  <desc id={desc}>Условный авторский ориентир. Масштаб, контакты, соединения и крепёж не показаны.</desc>
  <rect width="640" height="360" rx="12" fill="#101b29"/>
  <g fontFamily="system-ui,sans-serif" fill="#ebf4fb">
   <text x="24" y="34" fontWeight="760" fontSize="21">RENAULT T / T HIGH</text>
   <text x="617" y="32" fill="#ffc773" fontSize="13" textAnchor="end">TRAKSOS</text>
   <text x="24" y="59" fontSize="15" fill="#bfd3e1">{label}</text>
   {cabin&&<g>
    <path d={cabPath} fill="#263e50" stroke="#7195ac" strokeWidth="2"/>
    <path d="M92 154l28-47h112l18 42H92z" fill="#122535" stroke="#7195ac"/>
    <path d="M105 235h173m-14-99v90" stroke="#7195ac"/>
    <circle cx="142" cy="252" r="29" fill="#16293a" stroke="#7195ac"/>
    {zone==='rear'&&<g>
      <path d={chassis} stroke="#7195ac" strokeWidth="5"/>
      <path d="M338 230l20-12h65l-16 12z" fill="#375567" stroke="#9eb8ca"/>
      <g data-tech-zoom-target="true">
       <rect x="260" y="125" width="22" height="20" rx="4" fill="#ffca70"/>
       <text x="302" y="131" fontSize="17">{key==='4dr02'?'Зона разъёмов':'Рабочие фонари'}</text>
      </g>
      <text x="338" y="215" fontSize="15">Седло</text>
    </g>}
    {(zone==='floor'||zone==='climate')&&<g>
     <rect x={zone==='floor'?208:74} y={zone==='floor'?215:194} width="35" height="14" rx="5" fill="#ffca70"/>
     <text x="296" y="216" fontSize="17">{zone==='floor'?'Зона ног пассажира':'Передняя сторона кабины'}</text>
    </g>}
    {zone==='harness'&&<g>
     <path d={chassis} stroke="#7195ac" strokeWidth="5"/>
     <rect x="180" y="183" width="59" height="35" rx="6" fill="none" stroke="#ffca70" strokeDasharray="5 4"/>
     <rect x="322" y="222" width="115" height="52" rx="8" fill="none" stroke="#ffca70" strokeDasharray="5 4"/>
     <text x="324" y="200" fontSize="15">Зона рамы</text><text x="181" y="174" fontSize="15">Кабина</text>
    </g>}
   </g>}
   {zone==='cab'&&<g>
    <path d="M118 269v-104l52-58h305l51 58v104z" fill="#263e50" stroke="#7195ac" strokeWidth="2"/>
    <path d="M191 127h258v47H191zM148 221h344v29H148z" fill="#122535" stroke="#7195ac"/>
    <path d="M196 117h248m-230 67h24m164 0h24m-215 29h26m167 0h26" stroke="#ffca70" strokeWidth="5" strokeLinecap="round"/>
    {key==='38508'&&<path d="M129 164l34-32m347 32l-33-32" stroke="#ffca70" strokeWidth="5" strokeLinecap="round"/>}
    <text x="320" y="156" fontSize="17" textAnchor="middle">Верхний отсек</text>
    <text x="321" y="242" fontSize="17" textAnchor="middle">Спальная зона</text>
   </g>}
   {zone==='dashboard'&&<g>
    <path d="M94 214l55-63h335l62 63v38H94z" fill="#263e50" stroke="#7195ac" strokeWidth="2"/>
    <circle cx="179" cy="217" r="40" fill="#122535" stroke="#7195ac" strokeWidth="4"/>
    <rect x="275" y="171" width="97" height="57" rx="8" fill="#ffca70"/>
    <text x="323" y="206" fill="#192633" textAnchor="middle" fontSize="19" fontWeight="760">BBEC</text>
    <text x="317" y="277" fontSize="15" textAnchor="middle">Середина панели · маркировка на блоке</text>
   </g>}
   {zone==='battery'&&<g>
    {key==='33816'?<g>
      <rect x="143" y="126" width="357" height="150" rx="15" fill="#263e50" stroke="#7195ac"/>
      <path d="M173 159h142v87H173zM328 159h142v87H328z" fill="#ffca70"/>
      <text x="322" y="114" textAnchor="middle" fontSize="17">Отсек на раме · сторону сверьте по машине</text>
    </g>:<g>
      <path d="M97 146h446m-446 100h446" stroke="#7195ac" strokeWidth="9" strokeLinecap="round"/>
      <rect x="439" y="110" width="70" height="25" rx="5" fill="#375567" stroke="#9eb8ca"/>
      <rect x="187" y="116" width="55" height="24" rx="5" fill="#ffca70"/>
      <rect x="185" y="206" width="70" height="26" rx="5" fill="#375567" stroke="#9eb8ca"/>
      <rect x="193" y="258" width="55" height="22" rx="5" fill="#ffca70"/>
      <text x="112" y="120" fontSize="15">73511</text><text x="428" y="101" fontSize="15">Задний свес</text>
      <text x="112" y="228" fontSize="15">73506</text><text x="272" y="267" fontSize="15">Янтарным · пусковые</text>
    </g>}
   </g>}
   {zone==='fifth'&&<g>
    <path d="M89 159h456m-456 105h456" stroke="#7195ac" strokeWidth="10" strokeLinecap="round"/>
    <path d="M233 164q34-30 85-30h94q25 12 21 38v57q-2 15-24 34h-86l-87-32v-17l80-12-81-11z" fill="#375567" stroke="#ffca70" strokeWidth="3"/>
    {key==='jost-42-sensoric'&&<circle cx="372" cy="192" r="27" fill="none" stroke="#ffca70" strokeDasharray="5 5" strokeWidth="3"/>}
    <text x="322" y="292" textAnchor="middle" fontSize="15">Седло между лонжеронами · не дышловая муфта</text>
   </g>}
   {zone==='coupling'&&<g>
    <rect x="86" y="165" width="467" height="68" rx="9" fill="#263e50" stroke="#7195ac"/>
    <path d="M259 174h128v48H259l-22-11v-25z" fill="#375567" stroke="#ffca70" strokeWidth="3"/>
    <ellipse cx="371" cy="198" rx="26" ry="19" fill="#122535" stroke="#ffca70" strokeWidth="3"/>
    <text x="318" y="150" textAnchor="middle" fontSize="17">Задняя поперечина</text>
    <text x="318" y="267" textAnchor="middle" fontSize="15">Различайте 400 и 430 по табличке, не по силуэту</text>
   </g>}
   {zone==='sockets'&&<g>
    <rect x="96" y="127" width="446" height="144" rx="16" fill="#263e50" stroke="#7195ac"/>
    {[199,321,443].map((x,i)=><g key={x}><circle cx={x} cy="190" r="36" fill="#122535" stroke={i===0?'#ffca70':'#9eb8ca'} strokeWidth="3"/>
      <text x={x} y="198" textAnchor="middle" fontSize="22">{i===0?'15':'7'}</text></g>)}
    <text x="318" y="250" textAnchor="middle" fontSize="16">Группа на держателе · порядок разъёмов условный</text>
   </g>}
   <text x="320" y="335" textAnchor="middle" fontSize="14" fill="#bfd3e1">Условный ориентир · без размеров, трасс и контактов</text>
  </g>
 </svg>;
}
