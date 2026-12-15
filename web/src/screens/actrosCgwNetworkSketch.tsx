const entries={"f6fcee":["F6FCEE","CAN 10 · диагностика","bus","Диагностическая сеть",null],"f7fcee":["F7FCEE","CAN 2 · салон","bus","Сеть салона",null],"f8fcee":["F8FCEE","CAN 9 · телематика","bus","Сеть телематики",null],"fafcee":["FAFCEE","CAN 3 · рама","bus","Сеть рамы",null],"fbfcee":["FBFCEE","CAN 1 · внешняя сеть","bus","Внешняя сеть",null],"74020c":["74020C","A2 · CGW","internal","Внутренняя ошибка шлюза",null],"a80003":["A80003","A2 · CGW","high","Высокое питание шлюза",null],"a80004":["A80004","A2 · CGW","low","Низкое питание шлюза",null],"13ffff":["13FFFF","A35 · TPM","timeout","Нет обмена с монитором шин",["actros-driving-signal-a35","A35 · TPM"]],"ceffff":["CEFFFF","P1 · TCO","timeout","Нет обмена с тахографом",["actros-driving-signal-p1","P1 · TCO"]],"e0feff":["E0FEFF","A3 · CPC","timeout","Нет обмена с CPC",["mercedes-actros-mp4-powertrain-a3-cpc","A3 · CPC"]],"e1feff":["E1FEFF","A4 · MCM","timeout","Нет обмена с MCM",["mercedes-actros-mp4-powertrain-a4-mcm","A4 · MCM"]],"e3feff":["E3FEFF","A5 · TCM","timeout","Нет обмена с TCM",["mercedes-actros-mp4-powershift-a5-tcm","A5 · TCM"]],"0affff":["0AFFFF","A15 · радар","timeout","Нет обмена с передним радаром",["actros-adas-reference-a15","A15 · радар"]],"11ffff":["11FFFF","A43 · MSF","timeout","Нет обмена с панелью кнопок",["mercedes-actros-mp4-cabin-interface-a43-msf","A43 · MSF"]],"14ffff":["14FFFF","S1 · EIS","timeout","Нет обмена с замком зажигания",null],"18ffff":["18FFFF","A34 · ASA","timeout","Нет обмена с блоком оси",["actros-asa-location-a34","A34 · ASA"]],"1affff":["1AFFFF","A13 · ITH","timeout","Нет обмена с отопителем ITH",null],"24ffff":["24FFFF","A14 · IAC","timeout","Нет обмена с кондиционером IAC",null],"33ffff":["33FFFF","A40 · SRS","timeout","Нет обмена с SRS",null],"60ffff":["60FFFF","A33 · BESO","timeout","Нет обмена с BESO",["actros-963-start-charge-beso","A33 · BESO"]],"62ffff":["62FFFF","A73 · APS","timeout","Нет обмена с усилителем APS",null],"ccffff":["CCFFFF","A16 · дверь водителя","timeout","Нет обмена с блоком двери водителя",["actros-cab-door-a16","A16 · дверь водителя"]],"cdffff":["CDFFFF","A17 · дверь пассажира","timeout","Нет обмена с блоком двери пассажира",["actros-cab-door-a17","A17 · дверь пассажира"]],"ddffff":["DDFFFF","A30 · FleetBoard","wait","Тайм-аут обмена FleetBoard",null],"ebfeff":["EBFEFF","EBS или ABS","multi","Нарушение обмена с EBS или ABS",null],"effeff":["EFFEFF","RCM или CCM","multi","Нарушение обмена с RCM или CCM",null],"f3feff":["F3FEFF","B66 · SAS","timeout","Нет обмена с датчиком руля SAS",["actros-asa-location-b66","B66 · SAS"]],"f7feff":["F7FEFF","A1 · ICUC","timeout","Нет обмена с приборной панелью",["mercedes-actros-mp4-cabin-interface-a1-icuc","A1 · ICUC"]],"f9feff":["F9FEFF","A12b · HVAC","timeout","Нет обмена с панелью климата",["mercedes-actros-mp4-hvac-a12b-panel","A12b · HVAC"]]} as const;
type Code=keyof typeof entries;
const prefix='actros-cgw-network-dtc-';
export type ActrosCgwNetworkSketchKey=`${typeof prefix}${Code}`;
export function isActrosCgwNetworkSketch(x:unknown):x is ActrosCgwNetworkSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(entries,x.slice(prefix.length));
}
export function actrosCgwRelated(id:string){
 const key=id.startsWith(prefix)?id.slice(prefix.length):'';
 return Object.hasOwn(entries,key)?entries[key as Code][4]:null;
}
export function ActrosCgwNetworkSketch({kind}:{kind:ActrosCgwNetworkSketchKey}){
 const [code,target,mode,title]=entries[kind.slice(prefix.length) as Code];
 const group=mode==='multi',wait=mode==='wait';
 const connection=mode==='bus'||mode==='timeout'||group||wait, stop=mode==='bus',power=mode==='high'||mode==='low';
 const ink='#c0d8e9', amber='#ffce79';
 const targetLines=target.length>18&&target.includes(' · ')?target.split(' · '):null;
 return <svg viewBox="0 0 640 330" role="img" aria-label={code+' · '+title} data-actros-cgw-network={kind}>
  <rect x="1" y="1" width="638" height="328" rx="15" fill="#102337" stroke="#7193ac"/>
  <g fontFamily="system-ui,sans-serif" textAnchor="middle" fill="#edf6fe">
   <text x="320" y="37" fontSize={title.length>28?21:25} fontWeight="700">{code} · {title}</text>
   <g transform="translate(133 147)">
    <rect x="-65" y="-58" width="130" height="116" rx="12" fill="#243f55" stroke={ink} strokeWidth="2"/>
    <path d="M-45 -43h90 M-45 -33h90 M-45 33h90 M-45 43h90" stroke={ink} opacity=".35"/>
    <text y="-7" fontSize="24">A2 · CGW</text><text y="20" fontSize="15" fill={ink}>Записал код</text>
   </g>
   {connection&&<>
    <path d={stop?'M198 134h99m46 0h91 M198 161h99m46 0h91':'M198 134h46m8 0h31m8 0h31m8 0h31m8 0h31m8 0h26 M198 161h46m8 0h31m8 0h31m8 0h31m8 0h31m8 0h26'} fill="none" stroke={ink} strokeWidth="3"/>
    <rect x="434" y="92" width="167" height="111" rx="11" fill="#243f55" stroke={ink} strokeWidth="2"/>
    <text x="518" y={targetLines?122:136} fontSize={targetLines?16:17} data-cgw-target-label aria-label={target}>
     {targetLines?<><tspan x="518" y="122">{targetLines[0]}</tspan><tspan x="518" y="145">{targetLines.slice(1).join(' · ')}</tspan></>:target}
    </text>
    <text x="518" y={targetLines?178:167} fontSize="15" fill={ink}>{stop?'Сегмент CAN':group?'Один из вариантов':'Ожидаемый адресат'}</text>
    {stop?<g stroke={amber} strokeWidth="4"><circle cx="320" cy="148" r="15" fill="#102337"/><path d="M310 158l20-20"/></g>:
     <g fill={amber} fontSize="25"><text x="320" y="119">{group?'?':wait?'◷':'…'}</text><text x="320" y="193">{group?'Сбой обмена':wait?'Тайм-аут':'Нет обмена'}</text></g>}
   </>}
   {power&&<>
    <path d="M199 147h206m15 0h26" fill="none" stroke={ink} strokeWidth="3"/>
    <circle cx="498" cy="147" r="53" fill="#243f55" stroke={ink} strokeWidth="2"/>
    <text x="498" y="137" fontSize="19">Питание</text>
    <path d={mode==='high'?'M498 178v-31m-9 10 9-10 9 10':'M498 147v31m-9-10 9 10 9-10'} fill="none" stroke={amber} strokeWidth="3"/>
   </>}
   {mode==='internal'&&<>
    <path d="M200 148h134" stroke={ink} strokeWidth="3" strokeDasharray="6 6"/>
    <rect x="334" y="104" width="232" height="88" rx="11" fill="#243f55" stroke={amber} strokeWidth="2"/>
    <text x="450" y="141" fontSize="18">Внутреннее событие</text>
    <text x="450" y="167" fontSize="16" fill={ink}>Без локализации причины</text>
   </>}
   <text x="320" y="256" fontSize="18" fill={amber}>{stop?'Bus-off ≠ доказанный обрыв':group?'Сверьте установленный ЭБУ':mode==='timeout'||wait?'Не доказан отказ адресата':power?'Заводской порог здесь не задан':'Не решение о замене A2'}</text>
   <text x="320" y="300" fontSize="15" fill={ink}>TrakSOS · функциональная карта, не распиновка</text>
  </g>
 </svg>;
}
