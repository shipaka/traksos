const accent='#ffc16b',outline='#76b3d2',screen='#85cec3';
/** Original teaching sketch; positions correspond only to the 09/2011 example. */
export function ActrosEarly963IcucSketch(){
 return <section aria-label="Ориентиры приборной панели A1 ICUC" data-placement-sketch="actros-early-963-icuc"
   style={{display:'grid',gap:'.6rem',marginBlock:'.55rem 1rem'}}>
  <strong>Комбинация приборов A1 ICUC · вид со стороны водителя</strong>
  <p style={{margin:0}}>Ранний Actros Type 963, пример 09/2011. Схематично, не в масштабе. Состав и исполнение панели зависят от опций.</p>
  <div style={{background:'#101d2e',border:'1px solid #324c66',borderRadius:'.55rem',padding:'.35rem'}}>
   <svg role="img" aria-label="Слева p2 — скорость, по центру p1 — экран, справа p5 — тахометр"
    viewBox="0 0 360 142" width="100%" style={{display:'block',height:'auto',maxWidth:'44rem',margin:'0 auto'}} fill="none" strokeLinecap="round" strokeLinejoin="round">
    <rect x="14" y="12" width="332" height="116" rx="19" fill="#192d43" stroke={outline} strokeWidth="2"/>
    <circle cx="87" cy="69" r="37" fill="#132336" stroke={outline} strokeWidth="2.5"/>
    <circle cx="273" cy="69" r="37" fill="#132336" stroke={outline} strokeWidth="2.5"/>
    <rect x="139" y="44" width="82" height="49" rx="6" fill="#203f4b" stroke={screen} strokeWidth="2.5"/>
    <g fill={accent} fontSize="18" fontWeight="700" fontFamily="system-ui,sans-serif" textAnchor="middle" dominantBaseline="central">
     <text x="87" y="69">p2</text><text x="180" y="69">p1</text><text x="273" y="69">p5</text>
    </g>
   </svg>
  </div>
  <div role="list" aria-label="Обозначения на иллюстрации A1" style={{display:'grid',gap:'.25rem'}}>
   <p role="listitem" style={{margin:0}}><b>p2 · слева.</b> Указатель скорости.</p>
   <p role="listitem" style={{margin:0}}><b>p1 · по центру.</b> Многофункциональный экран.</p>
   <p role="listitem" style={{margin:0}}><b>p5 · справа.</b> Тахометр.</p>
  </div>
 </section>;
}
