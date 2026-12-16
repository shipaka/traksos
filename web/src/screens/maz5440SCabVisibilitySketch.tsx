import type {ReactNode} from "react";
const shapes={
 crank:'Ручной стеклоподъёмник','window-left':'Клавиша левого стекла','window-right':'Клавиша правого стекла',
 'mirror-main':'Основное зеркало','mirror-distant':'Нижнее зеркало','mirror-side':'Боковой обзор','mirror-front':'Передний обзор',
 'mirror-holder':'Держатель','mirror-heat':'Два нагреваемых зеркала','wiper-blade':'Щётки очистителя','washer-jet':'Жиклёры омывателя','wiper-stalk':'Подрулевой переключатель',
} as const;
type Key=keyof typeof shapes;
export type Maz5440SCabVisibilitySketchKey=`maz-5440-s-cabvis-${Key}`;
const prefix='maz-5440-s-cabvis-';
export function isMaz5440SCabVisibilitySketch(x:unknown):x is Maz5440SCabVisibilitySketchKey{return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(shapes,x.slice(prefix.length))}
const plate='#273e54',dark='#122336',edge='#799ab8',ink='#eaf4ff',gold='#ffd276',active='#665022';
function Mark({yes,x,y,w,h,children}:{yes:boolean;x:number;y:number;w:number;h:number;children:ReactNode}){
 return <g data-selected={yes||undefined} data-tech-zoom-target={yes||undefined}>
  <rect x={x} y={y} width={w} height={h} rx="8" fill={yes?active:dark} stroke={yes?gold:edge} strokeWidth={yes?3:2}/>
  {children}
 </g>;
}
function Note({x,y,children}:{x:number;y:number;children:string}){return <text x={x} y={y} textAnchor="middle" fill={ink} fontSize="15">{children}</text>}
export function Maz5440SCabVisibilitySketch({kind}:{kind:Maz5440SCabVisibilitySketchKey}){
 const k=kind.slice(prefix.length) as Key;
 const door=k==='crank'||k.startsWith('window'), mirrors=k.startsWith('mirror'), stalk=k==='wiper-stalk';
 return <svg viewBox="0 0 640 374" role="img" aria-label={shapes[k]} data-maz-s-cabvis={k}>
   <rect x="2" y="2" width="636" height="370" rx="18" fill={dark}/>
   <text x="24" y="40" fill={ink} fontSize="23" fontWeight="700">{shapes[k]}</text>
   <text x="611" y="37" textAnchor="end" fill={gold} fontSize="13">TRAKSOS</text>
   <text x="24" y="70" fill={edge} fontSize="15">МАЗ-5440С5/С9 · сверить исполнение кабины</text>
   {door?<g>
      <path d="M92 302V179l42-70h331l66 47v146Z" fill={plate} stroke={edge} strokeWidth="3"/>
      <path d="M131 164l25-42h299l43 28v29H131Z" fill={dark} stroke={edge} strokeWidth="2"/>
      <path d="M113 185h110v41H113Z M121 227h327l38-25" fill="none" stroke={edge} strokeWidth="2"/>
      <Note x={162} y={210}>Ручка двери</Note>
      {k==='crank'?<Mark yes x={283} y={212} w={140} h={82}>
         <path d="M338 238l27 21" stroke={gold} strokeWidth="5"/><circle cx="337" cy="237" r="13" fill={plate} stroke={gold}/><circle cx="368" cy="262" r="8" fill={dark} stroke={gold}/>
         <Note x={353} y={284}>Ручной привод</Note>
      </Mark>:<g>
         <rect x="250" y="195" width="219" height="89" rx="16" fill={dark} stroke={edge}/>
         {[['window-left',262,'1 · Левое'],['window-right',361,'2 · Правое']].map(([id,x,label])=><Mark key={id} yes={k===id} x={+x} y={207} w={91} h={66}>
           <path d={`M${+x+24} 223h42v22h-42z`} fill={plate} stroke={edge}/>
           <Note x={+x+46} y={263}>{String(label)}</Note>
         </Mark>)}
      </g>}
      <Note x={320} y={328}>Внутренняя сторона двери · орган на обшивке</Note>
   </g>:mirrors?<g>
      <path d="M182 315V132l40-39h153l55 50v172Z" fill={plate} stroke={edge} strokeWidth="3"/>
      <path d="M194 158l43-42h143l32 35v90H194Z" fill={dark} stroke={edge} strokeWidth="2"/>
      <path d="M187 198h-38v99h38m204-155V98h42m-242 54h-62" stroke={edge} strokeWidth="4" fill="none"/>
      {k==='mirror-heat'&&<g data-selected="true" data-tech-zoom-target="true"><rect x="72" y="181" width="154" height="143" rx="11" fill={active} fillOpacity=".45" stroke={gold} strokeWidth="2"/><Note x={149} y={317}>Обогрев: 2 + 3</Note></g>}
      <Mark yes={k==='mirror-main'} x={88} y={186} w={110} h={62}><path d="M104 196h79v24h-79Z" fill={plate} stroke={k==='mirror-heat'?gold:edge}/><Note x={143} y={239}>3 · Основное</Note></Mark>
      <Mark yes={k==='mirror-distant'} x={88} y={254} w={110} h={50}><path d="M111 260h67v18h-67Z" fill={plate} stroke={k==='mirror-heat'?gold:edge}/><Note x={143} y={295}>2 · Нижнее</Note></Mark>
      <Mark yes={k==='mirror-side'} x={77} y={106} w={144} h={68}><path d="M106 119h85l-13 22h-58Z" fill={plate} stroke={edge}/><Note x={149} y={161}>1 · Боковой обзор</Note></Mark>
      <Mark yes={k==='mirror-front'} x={400} y={87} w={153} h={65}><path d="M429 98h90l-12 24h-65Z" fill={plate} stroke={edge}/><Note x={475} y={139}>5 · Передний обзор</Note></Mark>
      <path d="M189 298h24l12-16" fill="none" stroke={edge} strokeWidth="2"/><Mark yes={k==='mirror-holder'} x={218} y={255} w={128} h={55}><path d="M240 266h78m-52 0v15" fill="none" stroke={edge} strokeWidth="4"/><Note x={282} y={301}>6 · Держатель</Note></Mark>
   </g>:stalk?<g>
      <circle cx="250" cy="203" r="100" fill="none" stroke={edge} strokeWidth="16"/>
      <path d="M250 203h72m-72 0-58-48m58 48v98" fill="none" stroke={edge} strokeWidth="9"/>
      <circle cx="250" cy="203" r="32" fill={plate} stroke={edge} strokeWidth="3"/>
      <path d="M319 226l102 40" fill="none" stroke={edge} strokeWidth="9"/>
      <Mark yes x={391} y={224} w={174} h={75}>
         <path d="M450 247q21-12 42 0l-7 18h-28zm14 13 14-13" stroke={gold} strokeWidth="2" fill="none"/>
         <Note x={478} y={283}>Щётки и струя</Note>
      </Mark>
      <Note x={249} y={331}>Рулевая колонка · искать по пиктограмме</Note>
   </g>:<g>
      <path d="M115 315h412V128l-48-36H166l-51 36Z" fill={plate} stroke={edge} strokeWidth="3"/>
      <path d="M149 215v-80l34-29h279l30 29v80Z" fill={dark} stroke={edge} strokeWidth="3"/>
      <path d="M177 285h287m-283 18h279" stroke={edge} strokeWidth="4"/>
      <Mark yes={k==='wiper-blade'} x={204} y={146} w={226} h={73}><path d="M232 190l74-21m14 21 80-21" fill="none" stroke={k==='wiper-blade'?gold:edge} strokeWidth="5"/><Note x={317} y={209}>Щётки у стекла</Note></Mark>
      <Mark yes={k==='washer-jet'} x={228} y={228} w={186} h={48}><circle cx="267" cy="242" r="5" fill={gold}/><circle cx="372" cy="242" r="5" fill={gold}/><Note x={320} y={266}>Жиклёры на панели</Note></Mark>
      <Note x={320} y={336}>Перед кабиной · условный вид спереди</Note>
   </g>}
   <text x="24" y="361" fill={edge} fontSize="13">Ориентиры, без схемы цепей и без точных размеров</text>
 </svg>;
}
