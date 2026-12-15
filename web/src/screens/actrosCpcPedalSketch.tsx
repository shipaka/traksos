export type ActrosCpcPedalSketchKey='actros-963-cpc-pedal-supply'|'actros-963-cpc-pedal-signal'|'actros-963-cpc-pedal-movement';
export function isActrosCpcPedalSketch(v?:string):v is ActrosCpcPedalSketchKey {
 return v==='actros-963-cpc-pedal-supply'||v==='actros-963-cpc-pedal-signal'||v==='actros-963-cpc-pedal-movement';
}
export function ActrosCpcPedalSketch({kind}:{kind:ActrosCpcPedalSketchKey}){
 const movement=kind.endsWith('-movement'), supply=kind.endsWith('-supply');
 const ink='#1c2938',amber='#a75416',blue='#11657b';
 return <svg viewBox="0 0 640 350" role="img" aria-label="Actros 963: педаль B44 и блок A3 CPC" data-actros-cpc-pedal={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="1" y="1" width="638" height="348" rx="18" fill="#f1f5f8" stroke="#afbcc8"/>
  <g fill={ink} fontFamily="system-ui,sans-serif">
   <text x="24" y="31" fontSize="18" fontWeight="800">TRAKSOS · ACTROS 963</text>
   <text x="24" y="61" fontSize="22" fontWeight="800">{movement?'Возврат педали':supply?'Питание и масса B44':'Два сигнала B44'}</text>
   <path d="M37 241h175m-171-1V94h160m-122 0v19l38 21" fill="none" stroke="#788995" strokeWidth="4"/>
   <circle cx="115" cy="135" r="13" fill="#daaa61" stroke={amber} strokeWidth="3"/>
   <path d="M115 135l37 61m-46 17 74-22" fill="none" stroke={ink} strokeWidth="10" strokeLinecap="round"/>
   {movement?<><path d="M194 179q14 29-20 47m-6-12 5 13 14-1" fill="none" stroke={blue} strokeWidth="4" strokeLinecap="round"/><text x="250" y="172" fontSize="20">Проверить свободный ход</text><text x="250" y="204" fontSize="18">и положение после отпускания</text></>:<>
    <path d="M144 128h298m-298 58h298" fill="none" stroke={blue} strokeWidth="3" strokeDasharray={supply?'7 5':undefined}/>
    <path d={supply?'M149 122l-8 6 8 6m282 46 9 6-9 6':'M430 122l9 6-9 6m0 46 9 6-9 6'} fill="none" stroke={blue} strokeWidth="3"/>
    <text x="285" y="114" textAnchor="middle" fontSize="19">{supply?'Питание':'Сигнал 1'}</text>
    <text x="285" y="173" textAnchor="middle" fontSize="19">{supply?'Линия массы':'Сигнал 2'}</text>
    <rect x="444" y="97" width="155" height="125" rx="12" fill="#dbeaf3" stroke={blue} strokeWidth="3"/>
    <rect x="488" y="116" width="64" height="44" rx="6" fill="#fff" stroke={ink} strokeWidth="3"/>
    <path d="M501 111v7m19-7v7m19-7v7m-38 40v9m19-9v9m19-9v9" fill="none" stroke={ink} strokeWidth="3"/>
    <text x="521" y="201" textAnchor="middle" fontSize="22" fontWeight="800">A3 CPC</text>
    <text x="521" y="257" textAnchor="middle" fontSize="17">Отсек пассажира</text>
   </>}
   <text x="121" y="276" textAnchor="middle" fontSize="20" fontWeight="700">B44 · педаль</text>
   <text x="24" y="322" fontSize="17">Функциональная схема · без распиновки и трассы жгута</text>
  </g>
 </svg>;
}
