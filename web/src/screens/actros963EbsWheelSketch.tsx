type Axle = 'front' | 'rear';

/** Original orientation drawing only, from Daimler GF42.30-W-4552H.
 * Left/right in direction of travel; dots indicate areas, not seats. */
export function Actros963EbsWheelSketch({axle}:{axle:Axle}){
 const front=axle==='front';
 const [left,right]=front?['B13','B14']:['B15','B16'];
 const where=front?'Поворотные кулаки':'Корпус задней оси';
 const name=front?'Передняя ось':'Задняя ось';
 return <svg viewBox="0 0 360 236" role="img"
   aria-label={name+': '+left+' слева, '+right+' справа по ходу движения. '+where+'. Схематично, не в масштабе.'}
   style={{display:'block',width:'100%',height:'auto',maxWidth:'32rem',margin:'0 auto'}}>
  <rect x="1" y="1" width="358" height="234" rx="14" fill="#121d28" stroke="#64788c"/>
  <g fill="#eaf3fb" fontFamily="system-ui,sans-serif" textAnchor="middle">
   <text x="180" y="26" fontSize="17" fontWeight="700">{name}</text>
   <text x="180" y="59" fontSize="13">Ход движения</text>
   <text x="62" y="91" fontSize="13">Левая сторона</text>
   <text x="298" y="91" fontSize="13">Правая сторона</text>
   <text x="180" y="177" fontSize="13">{where}</text>
   <text x="180" y="222" fontSize="12">Дисковые тормоза · не в масштабе</text>
  </g>
  <path d="M119 62V43l-5 5m5-5 5 5" fill="none" stroke="#eaf3fb" strokeWidth="2"/>
  <g fill="#26394c" stroke="#a9bacb" strokeWidth="2">
   <rect x="29" y="103" width="53" height="65" rx="9"/>
   <rect x="278" y="103" width="53" height="65" rx="9"/>
   {front?<><path d="M104 136H256" strokeWidth="9"/><rect x="83" y="120" width="25" height="32" rx="5"/><rect x="252" y="120" width="25" height="32" rx="5"/></>:<path d="M82 124h70l11-8h34l11 8h70v24h-70l-11 8h-34l-11-8H82z"/>}
  </g>
  <g fill="#ffd67d" stroke="#121d28" strokeWidth="2">
   <circle cx="97" cy="135" r="6"/><circle cx="263" cy="135" r="6"/>
  </g>
  <g fill="none" stroke="#ffd67d" strokeWidth="2">
   <path d="M97 142v31l-23 15m189-46v31l23 15"/>
  </g>
  <g fill="#ffd67d" fontFamily="system-ui,sans-serif" textAnchor="middle" fontWeight="700" fontSize="19">
   <text x="56" y="199">{left}</text><text x="304" y="199">{right}</text>
  </g>
 </svg>;
}
