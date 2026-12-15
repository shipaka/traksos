export type Actros963715SketchKind='actros-963-715-a5'|'actros-963-715-y900'|'actros-963-715-b505';
export function isActros963715Sketch(value:unknown):value is Actros963715SketchKind {
 return value==='actros-963-715-a5'||value==='actros-963-715-y900'||value==='actros-963-715-b505';
}
const frame='#83b9d1',accent='#ffc16b',muted='#a3bdd2';
const panel={background:'#101d2e',border:'1px solid #324c66',borderRadius:'.55rem',padding:'.45rem'};
const targets={'actros-963-715-a5':'A5 TCM','actros-963-715-y900':'Y900','actros-963-715-b505':'B505'} as const;

/** Two original location aids. Housing outline and highlighted regions do not encode dimensions,
 * component shape, mounting orientation, relative bolt/sensor position or wiring. */
export function Actros963715Sketch({kind}:{kind:Actros963715SketchKind}){
 const target=targets[kind],sensor=kind==='actros-963-715-b505',a5=kind==='actros-963-715-a5';
 const graphic=sensor?'b505-middle-left-zone':'a5-y900-left-assembly';
 return <section aria-label={'Ориентиры КПП 715 · '+target} data-placement-sketch={kind} data-placement-graphic={graphic}
   style={{display:'grid',gap:'.6rem',marginBlock:'.55rem 1rem'}}>
  <strong>{target} · Mercedes Actros 963, КПП 715 / G5G</strong>
  <p style={{margin:0}}>Расположение условное, не в масштабе. Сверьте исполнение коробки и маркировку; по одному году не выбирайте.</p>
  <div style={panel}>
   <b>{sensor?'Где искать: средняя часть слева':'Где искать: левая сторона корпуса'}</b>
   <svg role="img" aria-label={sensor?'Условный корпус КПП, выделена средняя зона слева без точного положения B505':'Условный корпус КПП, выделена левая сторона без координат крепления'}
     viewBox="0 0 360 142" width="100%" style={{display:'block',height:'auto',maxWidth:'44rem',margin:'0 auto'}} fill="none" strokeLinecap="round" strokeLinejoin="round">
    <text x="12" y="23" fill={muted} fontSize="13">к двигателю</text>
    <path d="M92 20h28m-28 0 5-5m-5 5 5 5" stroke={muted} strokeWidth="1.6"/>
    <text x="348" y="23" fill={muted} fontSize="13" textAnchor="end">вид сверху</text>
    <path d="M48 54 68 43h44l27 10h112l30 11h30v27h-30l-30 11H139l-27 10H68l-20-11z" fill="#20354b" stroke={frame} strokeWidth="2"/>
    <path d="M139 55v45m110-45v45" stroke={frame} strokeOpacity=".44" strokeWidth="1.4" strokeDasharray="4 5"/>
    {sensor?<path d="M153 98h81V75h-81z" fill={accent} fillOpacity=".18" stroke={accent} strokeWidth="2" strokeDasharray="4 4"/>:
      <path d="M65 108 112 108 139 99h111l30-10" stroke={accent} strokeWidth="4" strokeDasharray="7 5"/>}
    <text x="180" y="131" fill="#d2e2f2" fontSize="14" textAnchor="middle">{sensor?'средняя зона слева по ходу':'слева по ходу движения'}</text>
   </svg>
  </div>
  {sensor?<p style={{margin:0}}>B505 ввёрнут в среднюю часть корпуса слева. Выделена зона поиска, не отверстие или точка крепления.</p>:
   <div style={panel}>
    <b>Как различить узлы на выделенной стороне</b>
    <svg role="img" aria-label={'Блок A5 установлен на позиционере Y900; выделен '+target}
     viewBox="0 0 360 125" width="100%" style={{display:'block',height:'auto',maxWidth:'44rem',margin:'0 auto'}} fill="none" strokeLinecap="round" strokeLinejoin="round">
     <rect x="22" y="37" width="82" height="59" rx="8" fill="#22364c" stroke={frame} strokeWidth="2"/>
     <path d="M112 44h107l12 15v20l-12 11H112z" fill={a5?'#233b50':'#594327'} stroke={a5?frame:accent} strokeWidth={a5?2:3}/>
     <rect x="141" y="24" width="63" height="29" rx="6" fill={a5?'#594327':'#22364c'} stroke={a5?accent:frame} strokeWidth={a5?3:2}/>
     <path d="M173 24V15h71m-13 58h13" stroke={muted} strokeWidth="1.4"/>
     <text x="251" y="19" fill={a5?accent:'#d2e2f2'} fontSize="15" fontWeight="700">A5 TCM</text>
     <text x="251" y="78" fill={a5?'#d2e2f2':accent} fontSize="15" fontWeight="700">Y900</text>
     <text x="63" y="71" fill="#d2e2f2" fontSize="12" textAnchor="middle">корпус КПП</text>
     <text x="180" y="115" fill={muted} fontSize="12" textAnchor="middle">условная связь крепления, не вид детали</text>
    </svg>
    <p style={{margin:0}}>A5 установлен на Y900; оба узла находятся слева на корпусе коробки.</p>
   </div>}
 </section>;
}
