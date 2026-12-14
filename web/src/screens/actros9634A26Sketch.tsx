const frame='#8bb8d4',plate='#78cbc3',crossbar='#b6cde7',focus='#ffc16b';
function Mark({x,y,n}:{x:number;y:number;n:number}){
 return <g><circle cx={x} cy={y} r="11" fill="#152336" stroke={focus} strokeWidth="1.6"/>
   <text x={x} y={y} dominantBaseline="central" textAnchor="middle" fontSize="12" fontWeight="700"
    fill={focus} fontFamily="system-ui,sans-serif">{n}</text></g>;
}
/** Original, schematic orientation only; dimensions and surrounding chassis geometry are not represented. */
export function Actros9634A26Sketch(){
 return <section aria-label="Ориентиры A26 на Actros 963.4" data-placement-sketch="actros-9634-a26"
   style={{display:'grid',gap:'.7rem',marginBlock:'.55rem 1rem'}}>
  <strong>Где искать A26 CLCS: пример Actros 963.4</strong>
  <p style={{margin:0}}>Ориентиры, не в масштабе. Только показанное исполнение 963.4.</p>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,14rem),1fr))',gap:'.5rem'}}>
   <div style={{padding:'.45rem',background:'#101d2e',border:'1px solid #324c66',borderRadius:'.55rem',color:'#e5f1fa'}}>
    <b>Вид сверху</b>
    <svg role="img" aria-label="Вид сверху: седло над серединой поперечины, маркер A26 по центру"
     viewBox="0 0 320 160" width="100%" style={{display:'block',height:'auto'}} fill="none" strokeLinecap="round" strokeLinejoin="round">
     <path d="M48 23H21m0 0 6-5m-6 5 6 5" stroke={plate} strokeWidth="2"/>
     <text x="54" y="27" fill="#d5f2ee" fontSize="13">к кабине</text>
     <path d="M27 63 38 49h45l9 11v55l-9 9H38l-11-13z" stroke={frame} strokeWidth="2" strokeDasharray="4 4"/>
     <path d="M102 56h195v12H102zm0 56h195v12H102z" fill="#223c54" stroke={frame} strokeWidth="2"/>
     <path d="M191 62v56" stroke={crossbar} strokeWidth="10" strokeDasharray="4 5"/>
     <path d="M157 71q12-13 34-13 25 0 36 13v13l-15 7 15 7v14q-12 12-36 12-22 0-34-12z"
       fill="#296568" fillOpacity=".40" stroke={plate} strokeWidth="2"/>
     <path d="M191 88l53 12m-53 19L151 139m65-72 25-24" stroke={focus} strokeWidth="1.4"/>
     <Mark x={249} y={41} n={1}/><Mark x={144} y={141} n={2}/><Mark x={257} y={103} n={3}/>
     <circle cx={191} cy={88} r="5" fill={focus} stroke="#1b222b" strokeWidth="1.5"/>
    </svg>
   </div>
   <div style={{padding:'.45rem',background:'#101d2e',border:'1px solid #324c66',borderRadius:'.55rem',color:'#e5f1fa'}}>
    <b>Вид сбоку</b>
    <svg role="img" aria-label="Вид сбоку: A26 показан ниже седла, не на оси"
     viewBox="0 0 320 160" width="100%" style={{display:'block',height:'auto'}} fill="none" strokeLinecap="round" strokeLinejoin="round">
     <path d="M48 23H21m0 0 6-5m-6 5 6 5" stroke={plate} strokeWidth="2"/>
     <text x="54" y="27" fill="#d5f2ee" fontSize="13">к кабине</text>
     <path d="M25 99 25 68 43 46h37l8 12v41z" stroke={frame} strokeWidth="2" strokeDasharray="4 4"/>
     <path d="M102 89h195v13H102z" fill="#223c54" stroke={frame} strokeWidth="2"/>
     <path d="M156 70h70l-9 10h-53z" fill="#296568" fillOpacity=".55" stroke={plate} strokeWidth="2"/>
     <path d="M170 80v8m44-8v8" stroke={plate} strokeWidth="2"/>
     <ellipse cx={191} cy={108} rx="10" ry="10" fill="#33475e" stroke={crossbar} strokeWidth="2" strokeDasharray="3 3"/>
     <rect x="182" y="113" width="18" height="10" rx="2" fill={focus} stroke="#1b222b" strokeWidth="1.6"/>
     <path d="M220 72l24-20m-53 56l-44 17m53-7 47 15" stroke={focus} strokeWidth="1.4"/>
     <Mark x={251} y={44} n={1}/><Mark x={137} y={130} n={2}/><Mark x={258} y={137} n={3}/>
    </svg>
   </div>
  </div>
  <div role="list" aria-label="Обозначения на карте A26" style={{display:'grid',gap:'.25rem'}}>
   <p role="listitem" style={{margin:0}}><b>1.</b> Седло.</p>
   <p role="listitem" style={{margin:0}}><b>2.</b> Трубчатая поперечина рамы под седлом.</p>
   <p role="listitem" style={{margin:0}}><b>3.</b> A26 CLCS: в центре трубчатой поперечины.</p>
  </div>
 </section>;
}
