const areas={
 air:['Подача воздуха','К A11','air'],
 bus:['CAN ретардера','Участок не установлен','wire'],
 temperature:['В записи WIS: B907','Не отождествлять с B933','sensor'],
 rcm:['Внутреннее событие','Причина не локализована','chip'],
 pressure:['Датчик давления','Маркировка не указана','sensor'],
 external:['Внешний клапан','Не доказана связь с №7','valve'],
 cpc:['A3 · CPC','Источник сообщения','wire'],
 abs:['A10 · ABS','Только указанный вариант','wire'],
} as const;
type Key=keyof typeof areas;
const prefix='actros-963-rcm-dtc-';
export type ActrosRetarderDtcSketchKey=`${typeof prefix}${Key}`;
export function isActrosRetarderDtcSketch(x:unknown):x is ActrosRetarderDtcSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.prototype.hasOwnProperty.call(areas,x.slice(prefix.length));
}
const ink='#263b55',warm='#923f0e';
const blue={fill:'#deebf8',stroke:ink,strokeWidth:4,strokeLinejoin:'round' as const};
const gold={fill:'#ffe2ae',stroke:warm,strokeWidth:4,strokeLinejoin:'round' as const};
const font={fontFamily:'system-ui,sans-serif',fontWeight:650};
export function ActrosRetarderDtcSketch({kind}:{kind:ActrosRetarderDtcSketchKey}){
 const k=kind.slice(prefix.length) as Key,[label,note,glyph]=areas[k];
 return <svg viewBox="0 0 640 330" aria-label={'A11 RCM · '+label} role="img" data-actros-rcm-dtc={kind} style={{width:'100%',height:'auto',display:'block'}}>
  <rect x="3" y="3" width="634" height="324" rx="18" fill="#f9fbfe" stroke="#b3c5d6" strokeWidth="2"/>
  <path d="M4 23 Q4 4 25 4 H615 Q636 4 636 23V55H4Z" fill="#18293e"/>
  <text x="23" y="37" fill="#fff" fontSize="21" {...font}>TRAKSOS · ACTROS 963</text>
  <text x="614" y="37" textAnchor="end" fill="#ffd394" fontSize="20" {...font}>B3H / RCM</text>
  <text x="23" y="87" fill={ink} fontSize="26" {...font}>{label}</text>
  <rect x="46" y="129" width="205" height="127" rx="20" {...blue}/>
  <path d="M73 151h150m-150 83h150" stroke={ink} strokeWidth="3" opacity=".42"/>
  <text x="72" y="187" fontSize="27" fill={ink} {...font}>A11 · RCM</text>
  <text x="72" y="215" fontSize="19" fill={ink} {...font}>Записал событие</text>
  <path d={glyph==='wire'?'M249 180h110m-110 22h110':'M249 191h110'} stroke={warm} strokeWidth="4" strokeDasharray={glyph==='chip'?'8 7':undefined}/>
  <rect x="359" y="129" width="234" height="127" rx="20" {...gold}/>
  {glyph==='wire'&&<path d="M421 167h110m-110 19h110m-97-9 13-21 17 42 17-28 15 16" stroke={ink} strokeWidth="3" fill="none"/>}
  {glyph==='air'&&<><circle cx="474" cy="176" r="25" {...blue}/><path d="M445 176h57m-15-10 15 10-15 10" fill="none" stroke={ink} strokeWidth="3"/></>}
  {glyph==='sensor'&&<><path d="M427 176h34l64 2m-31-13 13 13-13 13" fill="none" stroke={ink} strokeWidth="4"/><circle cx="473" cy="176" r="19" {...blue}/><path d="M473 177l10-8" stroke={ink} strokeWidth="3"/></>}
  {glyph==='chip'&&<><rect x="451" y="154" width="49" height="47" rx="5" {...blue}/><path d="M459 144v11m13-11v11m14-11v11m-27 46v13m13-13v13m14-13v13" stroke={ink} strokeWidth="3"/></>}
  {glyph==='valve'&&<><rect x="424" y="157" width="101" height="40" rx="6" {...blue}/><path d="M475 159v36m-38-17h26m-8-7 8 7-8 7m34-7h23m-11-8v16" fill="none" stroke={ink} strokeWidth="3"/></>}
  <text x="476" y="230" textAnchor="middle" fill={ink} fontSize="17" {...font}>{note}</text>
  <text x="23" y="302" fill="#526477" fontFamily="system-ui,sans-serif" fontSize="16">Диагностическая связь · не физическая трасса</text>
 </svg>;
}
