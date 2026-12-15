const entries={"s20":["wiper","S20"],"m15":["wiper","M15"],"park":["wiper","Парковка"],"m16":["wiper","M16"],"interval":["wiper","Интервал"],"b81":["glass","B81"],"lin1":["wiper","LIN 1"],"s111":["horn","S111 s4"],"h1":["horn","H1"],"s59":["horn","S59"],"y41":["horn","Y41"],"y41a":["pillar","Y41a"]} as const;
type Key=keyof typeof entries;
export type ActrosVisibilitySketchKey=`actros-visibility-${Key}`;
const prefix='actros-visibility-';
export function isActrosVisibilitySketch(x:unknown):x is ActrosVisibilitySketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(entries,x.slice(prefix.length));
}
export function isActrosVisibilityFunctional(x:unknown){
 return isActrosVisibilitySketch(x)&&['wiper','horn'].includes(entries[x.slice(prefix.length) as Key][0]);
}
export function ActrosVisibilitySketch({kind}:{kind:ActrosVisibilitySketchKey}){
 const [art,target]=entries[kind.slice(prefix.length) as Key];
 const physical=art==='glass'||art==='pillar';
 const title=art==='glass'?'Лобовое стекло из кабины':art==='pillar'?'Кабина · сторона водителя':art==='wiper'?'Управление дворниками и омывателем':'Управление звуковым сигналом';
 const ink='#bdd6ed',gold='#ffd07e';
 function box(x:number,y:number,label:string,sub:string,w=112){
  const active=target===label;
  return <g><rect x={x} y={y} width={w} height="51" rx="8" fill={active?'#67451d':'#234358'} stroke={active?gold:ink} strokeWidth={active?3:1.5}/>
   <text x={x+w/2} y={y+22} fontSize="18" fontWeight="700">{label}</text><text x={x+w/2} y={y+40} fontSize="13">{sub}</text></g>;
 }
 function edge(x:number,y:number,to:number,label:string){
  return <g><path d={`M${x} ${y}h${to-x-7}m0 -4l7 4-7 4`} fill="none" stroke={target===label?gold:ink} strokeWidth={target===label?4:2}/><text x={(x+to)/2} y={y-10} fontSize="13" fill={target===label?gold:ink}>{label}</text></g>;
 }
 return <svg viewBox="0 0 640 338" role="img" aria-label={title+' · '+target} data-actros-visibility-sketch={kind}>
  <rect x="1" y="1" width="638" height="336" rx="16" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" fill="#edf6fe" textAnchor="middle">
   <text x="320" y="33" fontSize="24" fontWeight="700">{title}</text>
   {art==='glass'?<>
    <path d="M137 212 169 68H466l37 144z" fill="#315972" stroke={ink} strokeWidth="4"/>
    <path d="M151 191h336M194 83h252" stroke="#587e95" strokeWidth="2"/>
    <path d="M117 214q200 25 406 0v41H117z" fill="#243f55" stroke={ink} strokeWidth="3"/>
    <circle cx="320" cy="188" r="13" fill="#684921" stroke={gold} strokeWidth="4"/>
    <path d="M332 181l61-45" stroke={gold} strokeWidth="3" fill="none"/>
    <text x="420" y="130" fontSize="20" fill={gold}>B81</text>
    <text x="320" y="288" fontSize="17">Внутри, внизу по центру лобового стекла</text>
   </>:art==='pillar'?<>
    <path d="M117 229V129l52-58h250l51 48v110z" fill="#24465a" stroke={ink} strokeWidth="4"/>
    <path d="m140 132 46-44h160v48H140z" fill="#52778c"/>
    <path d="M351 84v143" stroke={ink} strokeWidth="10"/>
    <path d="M373 88v137" stroke="#7394a9" strokeWidth="3" strokeDasharray="5 6"/>
    <path d="M216 48h200" stroke={gold} strokeWidth="9" strokeLinecap="round"/>
    <text x="506" y="54" fontSize="15">Сигналы на крыше</text>
    <circle cx="351" cy="177" r="14" fill="#60401d" stroke={gold} strokeWidth="4"/>
    <path d="M368 177h85" stroke={gold} strokeWidth="3"/>
    <text x="500" y="185" fill={gold} fontSize="20">Y41a</text>
    <text x="320" y="266" fontSize="17">За облицовкой в зоне стойки B</text>
    <text x="320" y="290" fontSize="16">Только F6R · точка условная</text>
   </>:art==='wiper'?<>
    {box(22,67,'S20','Левый рычаг')}{edge(134,93,207,'LIN 4')}{box(207,67,'A43','MSF')}{edge(319,93,398,'CAN 2')}{box(398,67,'A7','SCA')}
    {box(22,147,'B81','Только F8X')}{edge(134,173,380,'LIN 1')}{<path d="M380 173h74v-53" fill="none" stroke={target==='LIN 1'?gold:ink} strokeWidth={target==='LIN 1'?4:2}/>}
    <path d="M512 115h94v110H570M512 115h94v83H405v27" fill="none" stroke={ink} strokeWidth="2"/>
    {box(346,225,'M15','Мотор')}{box(466,225,'M16','Насос')}
    {box(22,225,target==='Парковка'?'Парковка':'Интервал',target==='Парковка'?'Концевик M15':'Положения S20',175)}
    {target==='Парковка'?<path d="M197 251h149" stroke={gold} strokeWidth="2" strokeDasharray="7 4"/>:null}
    <text x="320" y="301" fontSize="16" fill={gold}>{target==='Интервал'?'Без F8X: около 10 с / 5 с':target==='Парковка'?'Отслеживание конечного положения':'Акцент: '+target}</text>
   </>:<>
    {box(23,67,'S111 s4','Кнопка руля')}{edge(135,93,207,'LIN 7')}{box(207,67,'A43','MSF')}{edge(319,93,396,'CAN 2 / Z1')}{box(396,67,'A7','SCA')}
    {box(23,146,'S59','Селектор A48')}{edge(135,172,255,'ASIC')}
    <path d="M255 172h8v-54M452 118v91M452 209H204v26M452 209H357v26M452 209h55v26" fill="none" stroke={ink} strokeWidth="2"/>
    {box(147,235,'H1','Электросигнал')}{box(301,235,'Y41','Только F6Q')}{box(451,235,'Y41a','Только F6R')}
    <text x="320" y="308" fontSize="16" fill={gold}>Пневмоварианты переключаются отдельно</text>
   </>}
   <text x="320" y="328" fontSize="13" fill="#b9cddd">TrakSOS · {physical?'ориентир, не монтажная схема':'функциональная карта, не распиновка'}</text>
  </g>
 </svg>;
}
