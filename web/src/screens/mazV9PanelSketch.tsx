const labels={
 overview:'Вся панель',fu601:'FU601',fu602:'FU602',fu603:'FU603',fu604:'FU604',fu605:'FU605',
 starter:'Реле 1 · стартер','battery-lock':'Реле 2 · блокировка АКБ','heater-3':'Реле 3 · подогрев','heater-4':'Реле 4 · подогрев',
 indicator:'Кнопка 7',iso9141:'Разъём 8 · ISO9141',
} as const;
export type MazV9PanelSketchKey=`maz-v9-panel-${keyof typeof labels}`;
export function isMazV9PanelSketch(v?:string):v is MazV9PanelSketchKey{
 return typeof v==='string'&&v.startsWith('maz-v9-panel-')&&Object.prototype.hasOwnProperty.call(labels,v.slice(13));
}
export function MazV9PanelSketch({kind,path}:{kind:MazV9PanelSketchKey;path:readonly string[]}){
 const key=kind.slice(13) as keyof typeof labels;
 const ink='#182838',accent='#905614',blue='#175e72';
 const group=key==='overview'?'all':key.startsWith('fu')?'fuses':key==='iso9141'||key==='indicator'?'diagnostics':'relays';
 return <svg viewBox="0 0 640 360" role="img" aria-label={'МАЗ-5440В9: '+labels[key]+' на панели ЭСУ и БДИ'} data-maz-v9-panel={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="1" y="1" width="638" height="358" rx="19" fill="#eff3f6" stroke="#adbac1"/>
  <g fill={ink} fontFamily="system-ui,sans-serif">
   <text x="23" y="32" fontSize="18" fontWeight="800">TRAKSOS · МАЗ-5440В9</text>
   <text x="23" y="63" fontSize="23" fontWeight="800">Панель ЭСУ и БДИ</text>
   <rect x="18" y="89" width="604" height="167" rx="18" fill="#dbe4e9" stroke={ink} strokeWidth="2"/>
   {[['fuses',32,159,'Предохранители'],['relays',211,205,'Реле'],['diagnostics',433,174,'Диагностика']].map(([id,x,w,label])=>{
    const a=Number(x),width=Number(w),active=group===id||group==='all';
    return <g key={id} opacity={active?1:.72}><rect x={a} y="105" width={width} height="123" rx="13" fill={group===id?'#fae2b9':'#f9fcff'} stroke={group===id?accent:blue} strokeWidth={group===id?3:2}/>
    <text x={a+width/2} y="132" textAnchor="middle" fontSize="18" fontWeight="800">{label}</text>
    {id==='fuses'&&<><rect x={a+13} y="151" width="58" height="38" rx="8" fill="#e6edf2" stroke={blue}/><rect x={a+85} y="151" width="58" height="38" rx="8" fill="#e6edf2" stroke={blue}/><text x={a+42} y="176" textAnchor="middle" fontSize="16">БДИ</text><text x={a+114} y="176" textAnchor="middle" fontSize="16">ЭСУ</text><text x={a+80} y="211" textAnchor="middle" fontSize="15">FU604–05 / FU601–03</text></>}
    {id==='relays'&&[1,2,3,4].map((n,i)=><g key={n}><rect x={a+14+46*i} y="151" width="35" height="41" rx="6" fill="#e6edf2" stroke={blue}/><text x={a+31+46*i} y="178" textAnchor="middle" fontSize="18">{n}</text></g>)}
    {id==='diagnostics'&&<><circle cx={a+45} cy="172" r="15" fill="#e6edf2" stroke={blue} strokeWidth="2"/><circle cx={a+125} cy="172" r="18" fill="#e6edf2" stroke={blue} strokeWidth="2"/><text x={a+45} y="210" textAnchor="middle" fontSize="15">Кнопка 7</text><text x={a+125} y="210" textAnchor="middle" fontSize="15">ISO 8</text></>}
    </g>;
   })}
   <text x="23" y="291" fontSize="22" fontWeight="800">{key.startsWith('fu')?path[2]:labels[key]}</text>
   <text x="23" y="327" fontSize="17">Зоны для поиска · не точная ячейка и не распиновка</text>
  </g>
 </svg>;
}
