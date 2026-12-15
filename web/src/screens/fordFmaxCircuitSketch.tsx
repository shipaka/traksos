const zones={
 'ford-fmax-cab':['Кабина · за блоком предохранителей',166,134],
 'ford-fmax-chassis':['Рама · внутри лонжерона у бака',271,164],
 'ford-fmax-roof':['Крыша · зона тахографа, надстройка',112,91],
 'ford-fmax-fms':['Крыша · зона тахографа, FMS',148,88],
 'ford-fmax-trailer':['Выход на световую розетку прицепа',316,117],
} as const;
export type FordFmaxCircuitKey=keyof typeof zones;
export function isFordFmaxCircuitKey(value:unknown):value is FordFmaxCircuitKey{
 return typeof value==='string'&&Object.prototype.hasOwnProperty.call(zones,value);
}
const ink='#1a2a3a',gold='#97601d',blue='#116276';
export function FordFmaxCircuitSketch({kind,path}:{kind:FordFmaxCircuitKey;path:readonly [string,string,string]}){
 const [zone,x,y]=zones[kind],isCan=path[1]==='Пара I-CAN',isMass=path[2]==='Контакты массы'||path[2]==='Контакт массы';
 const terminal=(isCan?path[0]:isMass||kind==='ford-fmax-trailer'?path[1]:path[2]).split(' · ');
 const connection=terminal.slice(1).join(' · ');
 const fuse=path.find(item=>/^F[0-9]+ ·/.test(item));
 const action=kind==='ford-fmax-trailer'?path[2]:path[0];
 return <svg viewBox="0 0 640 422" role="img" aria-label={'Ford F-MAX: '+zone+', '+action} data-ford-fmax-circuit={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="1" y="1" width="638" height="420" rx="18" fill="#f3f6f9" stroke="#b4bec5"/>
  <g fill={ink} fontFamily="system-ui,sans-serif">
   <text x="24" y="31" fontSize="18" fontWeight="800">TRAKSOS · FORD F-MAX</text>
   <text x="24" y="59" fontSize="22" fontWeight="800">{zone}</text>
   <path d="M66 159V114Q67 96 87 90L109 82h58q18 4 25 22l13 39v19h140v20H66z" fill="#e1e9ed" stroke={ink} strokeWidth="3"/>
   <path d="M85 114h46V94h-23l-20 8zm53-21v24h46l-10-24z" fill="#b9d1db" stroke={ink} strokeWidth="2"/>
   <circle cx="103" cy="181" r="20" fill="#26394a"/><circle cx="293" cy="181" r="20" fill="#26394a"/>
   <circle cx="103" cy="181" r="10" fill="#c7d7e0"/><circle cx="293" cy="181" r="10" fill="#c7d7e0"/>
   <rect x="224" y="160" width="54" height="23" rx="6" fill="#f9fafb" stroke={ink} strokeWidth="2"/>
   <path d="M316 108v50m-8-35h16" fill="none" stroke="#82929e" strokeWidth="2" strokeDasharray="4 4"/>
   {kind!=='ford-fmax-trailer'&&<circle cx={x} cy={y} r="10" fill="#efb760" stroke={gold} strokeWidth="3"/>}
   {kind!=='ford-fmax-trailer'&&<path d={`M${x+11} ${y}h${370-x-11}l14 18v12`} fill="none" stroke={gold} strokeDasharray="4 4" strokeWidth="2"/>}
   <rect x="386" y="100" width="228" height="86" rx="13" fill="#f8e9cf" stroke={gold} strokeWidth="2"/>
   <text x="500" y="135" textAnchor="middle" fontSize="16" fontWeight="800">{terminal[0]}</text>
   <text x="500" y="163" textAnchor="middle" fontSize="18">{connection||'Разъём по маркировке'}</text>
   <text x="65" y="221" fontSize="16">Ориентир, не монтажное фото</text>
   <path d="M22 237h596" stroke="#c1ccd3"/>
   {isCan?<g>
    <rect x="27" y="261" width="111" height="76" rx="12" fill="#dbeaf3" stroke={blue} strokeWidth="2"/>
    <text x="82" y="306" textAnchor="middle" fontSize="22" fontWeight="800">FMS</text>
    <path d="M139 280h182m-182 38h182" fill="none" stroke={blue} strokeWidth="4"/>
    <text x="330" y="286" fontSize="20">I-CAN High · контакт 6</text>
    <text x="330" y="324" fontSize="20">I-CAN Low · контакт 9</text>
   </g>:isMass?<g>
    <path d="M33 282h180m-180 31h180m0-31v31m0-15h104m0-14v28m-14-23v18m-14-12v8" fill="none" stroke={blue} strokeWidth="3"/>
    <text x="340" y="300" fontSize="20" fontWeight="800">Масса · {connection||'по таблице'}</text>
    <text x="33" y="355" fontSize="17">Точка крепления массы не показана</text>
   </g>:<g>
    <rect x="28" y="258" width="584" height="91" rx="13" fill="#fff" stroke="#8da0af" strokeWidth="2"/>
    {fuse?<><path d="M48 300h15l5-8h43l5 8h18m-68-8v16h47v-16" fill="none" stroke={gold} strokeWidth="3"/><text x="149" y="305" fontSize="19" fontWeight="800">{fuse}</text></>
      :<text x="50" y="306" fontSize="19">Предохранитель не указан</text>}
    <text x="50" y="331" fontSize="18">{action}</text>
   </g>}
   <text x="24" y="395" fontSize="16">Назначение контактов · не геометрия разъёма и не трасса проводки</text>
  </g>
 </svg>;
}
