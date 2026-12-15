export function Actros963GmCarrierSketch({zone='GM'}:{zone?:'GM'|'A31'|'A32'|'A1/A2'}={}){return (<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 390" style={{display:'block',width:'100%',maxWidth:640,height:'auto'}} role="img" aria-label={zone==='GM'?'GM между A32 и A31 в главном держателе':zone==='A1/A2'?'Зона A1/A2 рядом с A31 в главном держателе':zone+' в главном держателе'}>
 <title>{zone} в главном держателе</title>
 <desc>Вид в ориентации руководства. GM находится между узкой группой реле A32 и группой реле A31. Правее A31 находятся предохранители A1 и A2. Подсвечена зона {zone}, а не гнёзда или сторона автомобиля.</desc>
 <rect x="1" y="1" width="638" height="388" rx="22" fill="#112239" stroke="#375371" strokeWidth="2"/>
 <g fontFamily="sans-serif" fill="#f3f8ff">
  <text x="25" y="39" fontSize="21" fontWeight="700">Где искать {zone} в держателе</text>
  <text x="25" y="66" fontSize="17" fill="#b9c9dd">Actros BM963 · вид в ориентации руководства</text>
  <rect x="25" y="92" width="590" height="172" rx="14" fill="#0b182b" stroke="#648099" strokeWidth="2"/>
  <rect x="41" y="113" width="72" height="125" rx="10" fill={zone==='A32'?'#154255':'#283e54'} stroke={zone==='A32'?'#f6c95f':'#90a5ba'} strokeWidth={zone==='A32'?4:2}/>
  <rect x="124" y="108" width="293" height="135" rx="10" fill={zone==='GM'?'#154255':'#283e54'} stroke={zone==='GM'?'#f6c95f':'#90a5ba'} strokeWidth={zone==='GM'?4:2}/>
  <rect x="429" y="113" width="72" height="125" rx="10" fill={zone==='A31'?'#154255':'#283e54'} stroke={zone==='A31'?'#f6c95f':'#90a5ba'} strokeWidth={zone==='A31'?4:2}/>
  <rect x="513" y="113" width="86" height="125" rx="10" fill={zone==='A1/A2'?'#154255':'#283e54'} stroke={zone==='A1/A2'?'#f6c95f':'#90a5ba'} strokeWidth={zone==='A1/A2'?4:2}/>
  <g textAnchor="middle" fontWeight="700" fontSize="21">
   <text x="77" y="151">A32</text><text x="465" y="151">A31</text><text x="556" y="151">A1/A2</text>
  </g>
  <g stroke="#b3c6d9" strokeWidth="5" strokeDasharray="17 6">
   <path d="M56 178H99 M56 201H99 M444 178H488 M444 201H488"/>
   <path d="M529 178H584 M529 201H584"/>
  </g>
  <g textAnchor="middle">
   <text x="270" y="151" fontSize="26" fontWeight="700" fill={zone==='GM'?'#ffe283':'#f3f8ff'}>GM</text>
   <text x="270" y="187" fontSize="20">Базовый модуль</text>
   <text x="270" y="214" fontSize="17" fill="#c6dbe8">предохранители · реле · диоды</text>
  </g>
  <text x="25" y="294" fontSize="17">{zone==='GM'?'GM между группами A32 и A31.':zone==='A32'?'A32 рядом с GM, левее на рисунке.':zone==='A1/A2'?'Зона A1/A2 правее A31 на рисунке.':'A31 между GM и группой A1/A2.'}</text>
  <text x="25" y="319" fontSize="17">Затем сверь маркировку по таблице на крышке.</text>
  <text x="25" y="346" fontSize="16" fill="#b9c9dd">Не номера гнёзд. Не сторона автомобиля. Не в масштабе.</text>
  <text x="25" y="370" fontSize="15" fontWeight="700" fill="#f6c95f">TRAKSOS · ИЛЛЮСТРАЦИЯ ЗОНЫ</text>
 </g>
</svg>);}
