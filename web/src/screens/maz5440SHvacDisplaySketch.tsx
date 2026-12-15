export type Maz5440SHvacDisplaySketchKey=`maz-5440-s-panel-${'er01'|'er02'|'er03'|'er04'|'er05'|'er06'|'er07'|'offline'|'timer-a'|'regulator-b'}`;
const keys=new Set(['er01','er02','er03','er04','er05','er06','er07','offline','timer-a','regulator-b']);
const p='maz-5440-s-panel-';
export function isMaz5440SHvacDisplaySketch(v:unknown):v is Maz5440SHvacDisplaySketchKey{
 return typeof v==='string'&&v.startsWith(p)&&keys.has(v.slice(p.length));
}
const outer='#132737',body='#2c4657',dark='#12212e',ice='#89a8b7',gold='#ffd07e',ink='#f4faff';
export function Maz5440SHvacDisplaySketch({kind}:{kind:Maz5440SHvacDisplaySketchKey}){
 const k=kind.slice(p.length),roof=k==='timer-a'||k==='regulator-b',timer=k==='timer-a';
 const code=k==='offline'?'====':'Er'+k.slice(2);
 return <svg viewBox="0 0 640 328" role="img" aria-label={roof?'Верхняя полка над ветровым стеклом':'Табло пульта СУМ: '+code} data-maz-hvac-display={kind}>
  <rect width="640" height="328" rx="18" fill={outer}/>
  <text x="26" y="35" fill={ink} fontSize="21" fontWeight="700">{roof?'Верхняя полка кабины':'Пульт СУМ · табло 2'}</text>
  <text x="614" y="34" fill={gold} fontSize="13" textAnchor="end">TRAKSOS</text>
  {roof?<>
   <path d="M56 77Q118 54 184 58H526L582 89V211H58Z" fill={body} stroke={ice} strokeWidth="2"/>
   <path d="M78 233H565L548 277H91Z" fill="#204866" stroke={ice} strokeWidth="2"/>
   <path d="M321 234v41M107 247h434" stroke={ice} opacity=".7"/>
   <circle cx="128" cy="111" r="32" fill={dark} stroke={ice} strokeWidth="2"/>
   <path d="M102 111h52m-48-10h44m-44 20h44" stroke={ice} strokeWidth="2"/>
   <rect x="203" y="77" width="337" height="62" rx="13" fill={dark} stroke={ice}/>
   <rect x="84" y="161" width="460" height="49" rx="9" fill={dark} stroke={ice}/>
   <g data-tech-zoom-target={!timer||undefined}>
    <rect x="104" y="170" width="124" height="32" rx="6" fill={body} stroke={timer?ice:gold} strokeWidth={timer?1:3}/>
    <circle cx="120" cy="186" r="5" fill={timer?ice:gold}/>
    <text x="168" y="191" textAnchor="middle" fill={ink} fontSize="15">B · регулятор</text>
   </g>
   <g data-tech-zoom-target={timer||undefined}>
    <rect x="267" y="170" width="123" height="32" rx="6" fill={body} stroke={timer?gold:ice} strokeWidth={timer?3:1}/>
    <text x="328" y="191" textAnchor="middle" fill={ink} fontSize="15">A · таймер</text>
   </g>
   <rect x="414" y="170" width="111" height="32" rx="6" fill={body} stroke={ice}/>
   <path d="M427 180h81m-81 9h70" stroke={ice}/>
   <text x="320" y="305" fill={ink} textAnchor="middle" fontSize="17">Ветровое стекло — ниже полки</text>
  </>:<>
   <rect x="97" y="61" width="446" height="217" rx="23" fill={body} stroke={ice} strokeWidth="2"/>
   <path d="M216 82h208m-208 7h208" stroke={ice} strokeWidth="2"/>
   <rect x="133" y="116" width="67" height="35" rx="5" fill={dark} stroke={ice}/>
   <rect x="440" y="116" width="67" height="35" rx="5" fill={dark} stroke={ice}/>
   <text x="166" y="140" fill={ink} fontSize="17" textAnchor="middle">A</text>
   <text x="474" y="140" fill={ink} fontSize="15" textAnchor="middle">AC</text>
   <g data-tech-zoom-target="true">
    <rect x="221" y="106" width="198" height="58" rx="8" fill={dark} stroke={gold} strokeWidth="3"/>
    <text x="320" y="145" fill={gold} fontSize="33" fontWeight="700" textAnchor="middle">{code}</text>
   </g>
   {['Вент.','Стекло','Ноги','Приток','Темп.'].map((l,i)=><g key={l}>
    <rect x={128+i*78} y="187" width="69" height="52" rx="6" fill={dark} stroke={ice}/>
    <text x={162+i*78} y="210" fill={ink} fontSize="15" textAnchor="middle">{l}</text>
    <path d={`M${139+i*78} 219h47`} stroke={ice}/>
   </g>)}
   <path d="M267 251h106m-106 5h106m-106 5h106" stroke={ice} strokeWidth="2"/>
   <text x="320" y="305" fill={ink} textAnchor="middle" fontSize="17">Место чтения, не место неисправности</text>
  </>}
 </svg>;
}
