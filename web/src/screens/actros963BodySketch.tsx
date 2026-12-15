const names={
 'cab-center':'A43 · центр приборной панели',
 'cab-roof':'A48 / A49 · держатель под крышей',
 'climate-panel':'A12b · справа от руля',
 'climate-evap':'B929 · ниже испарителя',
 'light-head':'E5 / E6 · основные фары',
 'light-fog':'E50 / E51 · передние нижние фонари',
 'light-rear':'E3 / E4 · задние фонарные сборки',
 'light-side':'E10 / E11 · боковые габариты №1',
 'air-front':'B19 · кронштейн Y20',
 'air-bellows':'B20 / B21 · тарелки пневмобаллонов',
 'air-level':'B24 / B25 · наружные стороны рамы',
 'retarder':'A11 · задняя часть ретардера B3H',
} as const;
type Kind=keyof typeof names;
export type ActrosBodySketch=`actros-body-${Kind}`;
export function isActrosBodySketch(value:unknown):value is ActrosBodySketch{
 return typeof value==='string'&&value.startsWith('actros-body-')&&Object.hasOwn(names,value.slice(12));
}
const steel='#9ab9d1',base='#234158',focus='#ffd16a',ink='#eeF6ff';
function Tag({x,y,label}:{x:number;y:number;label:string}){
 return <><circle cx={x} cy={y} r="9" fill="#79571a" stroke={focus} strokeWidth="2"/>
 <text x={x+13} y={y-10} fill={focus} stroke="#13243a" strokeWidth="3" paintOrder="stroke" fontSize="15" fontWeight="bold">{label}</text></>;
}
function Front({fog=false}:{fog?:boolean}){
 return <><path d="M92 59q5-10 18-10h136q18 0 23 14l10 78H82z"/><path d="M110 64h138l9 35H101z" fill="#163448"/>
   <path d="M135 107h89m-90 11h92m-97 11h102" fill="none" strokeWidth="3"/>
   <path d="M86 142v14h31v-14m124 0v14h31v-14" fill="#173648"/>
   <Tag x={110} y={fog?135:113} label={fog?'E51':'E6'}/><Tag x={244} y={fog?135:113} label={fog?'E50':'E5'}/>
   <text x="179" y="169" textAnchor="middle" fill={ink} stroke="none" fontSize="13">Вид спереди · стороны по ходу движения</text></>;
}
function Cab({zone}:{zone:'cab-center'|'cab-roof'|'climate-panel'}){
 return <><path d="M52 119q24-62 116-62h37q70 0 104 62" fill="none" strokeWidth="6"/>
 <path d="M43 136q35-25 73-25h139l59 25v15H43z"/>
 <circle cx="102" cy="126" r="20" fill="#163448"/><circle cx="102" cy="126" r="6" fill={steel}/>
 {zone==='cab-roof'?<><path d="M74 75h80v13H74z"/><Tag x={112} y={80} label="A48 / A49"/></>:zone==='cab-center'?<><path d="M169 114h43v15h-43z"/><Tag x={188} y={122} label="A43"/></>:<><path d="M133 120h43v15h-43z"/><Tag x={150} y={128} label="A12b"/></>}
 <text x="180" y="173" textAnchor="middle" fill={ink} stroke="none" fontSize="13">Вид из кабины · водительское место слева</text></>;
}
function Air({kind}:{kind:'air-front'|'air-bellows'|'air-level'}){
 return <><path d="M54 68h247M54 133h247" strokeWidth="8" strokeLinecap="round"/>
 {kind==='air-front'?<><path d="M96 72h104v32H96z" fill="none"/><Tag x={130} y={84} label="B19"/><text x="160" y="119" stroke="none" fill={ink} fontSize="13">Кронштейн Y20 · район бака</text></>:<>
 <path d="M205 50v100" strokeWidth="6"/>
 {kind==='air-bellows'?<><circle cx="168" cy="79" r="16"/><circle cx="168" cy="120" r="16"/><Tag x={168} y={79} label="B21"/><Tag x={168} y={120} label="B20"/></>:<>
 <path d="M168 53l37 28m-37 65l37-28" fill="none"/><Tag x={168} y={53} label="B25"/><Tag x={168} y={146} label="B24"/></>}
 </>}
 <text x="180" y="170" textAnchor="middle" fill={ink} stroke="none" fontSize="13">Вид сверху · перед ← · левая сторона снизу</text></>;
}
export function Actros963BodySketch({kind}:{kind:ActrosBodySketch}){
 const k=kind.slice(12) as Kind;
 return <svg viewBox="0 0 360 184" role="img" aria-label={names[k]} data-body-sketch={kind}
    style={{display:'block',width:'100%',maxWidth:510,height:'auto'}}>
  <rect x="1" y="1" width="358" height="182" rx="14" fill="#13243a" stroke="#506d89"/>
  <text x="16" y="25" fill={ink} fontSize="14" fontWeight="bold">{names[k]}</text>
  <g fill={base} stroke={steel} strokeWidth="2.5">
    {k==='light-head'?<Front/>:k==='light-fog'?<Front fog/>:
    k==='light-rear'?<><path d="M104 64h151v62H104z"/><path d="M83 125h195v16H83z"/><Tag x={104} y={132} label="E3"/><Tag x={238} y={132} label="E4"/><text x="180" y="168" textAnchor="middle" fill={ink} stroke="none" fontSize="13">Вид сзади · фонари тягача, не прицепа</text></>:
    k==='light-side'?<><path d="M72 121V78l31-21h56v54h141v18H72z"/><circle cx="105" cy="133" r="20" fill="#172f45"/><circle cx="251" cy="133" r="20" fill="#172f45"/><Tag x={199} y={116} label="E10 / E11"/><text x="180" y="168" textAnchor="middle" fill={ink} stroke="none" fontSize="13">На боковой части · точное крепление не задано</text></>:
    k==='cab-center'||k==='cab-roof'||k==='climate-panel'?<Cab zone={k}/>:
    k==='air-front'||k==='air-bellows'||k==='air-level'?<Air kind={k}/>:
    k==='climate-evap'?<><path d="M87 52h184v91H87z"/><path d="M118 66h123v30H118zm11 8h100m-100 7h100m-100 7h100" fill="none"/><Tag x={116} y={111} label="B929"/><text x="178" y="168" textAnchor="middle" fill={ink} stroke="none" fontSize="13">Левая сторона корпуса · ниже испарителя</text></>:
    <><path d="M71 72h43l24-17h92l34 26v43l-35 16h-95l-20-19H71z"/><path d="M99 77v38m31-45v53m94-63v74" fill="none" strokeWidth="4"/><Tag x={247} y={102} label="A11"/><text x="179" y="166" textAnchor="middle" fill={ink} stroke="none" fontSize="13">Корпус вторичного ретардера · задняя часть</text></>}
  </g>
 </svg>;
}
