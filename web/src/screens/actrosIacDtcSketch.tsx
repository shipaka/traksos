const banks={
 '00':['A41 b1','Температура смеси на выходе','sensor'],
 '01':['B908','Воздух до теплообменника','duct'],
 '02':['B909','Воздух после теплообменника','duct'],
 '20':['A41 y1','Ветвь хладагента накопителя','valve'],
 '21':['Y27','Переключение штатной ветви','valve'],
 '22':['A41 m1','Насос водно-гликолевой смеси','pump'],
 '23':['M904','Вентилятор стояночного климата','fan'],
 '30':['Клемма 30','Питание блока A14','power'],
} as const;
type Bank=keyof typeof banks;
const prefix='actros-iac-dtc-';
export type ActrosIacDtcSketchKey=`${typeof prefix}${Bank}f0e${'3'|'4'}`;
export function isActrosIacDtcSketch(x:unknown):x is ActrosIacDtcSketchKey{
 if(typeof x!=='string'||!x.startsWith(prefix))return false;
 const code=x.slice(prefix.length);
 return Object.hasOwn(banks,code.slice(0,2))&&/^\d{2}f0e[34]$/.test(code);
}
export function ActrosIacDtcSketch({kind}:{kind:ActrosIacDtcSketchKey}){
 const code=kind.slice(prefix.length),bank=code.slice(0,2) as Bank,[node,purpose,shape]=banks[bank],first=code.endsWith('3');
 const event=bank==='30'?(first?'Перенапряжение':'Пониженное напряжение'):
   bank==='23'?(first?'Обрыв или КЗ на массу':'КЗ на плюс'):(first?'КЗ на массу':'Обрыв или КЗ на плюс');
 const ink='#aac9df',pale='#edf7ff',accent='#ffd278',dark='#172b3b',metal='#263f53';
 const tag=(x:number,y:number,text:string,color=pale,size=18)=><text x={x} y={y} fontSize={size} textAnchor="middle" fill={color} stroke="none">{text}</text>;
 const ecu=(x:number)=><g><rect x={x} y="108" width="147" height="88" rx="8" fill={metal}/>
  <path d={`M${x+24} 132h22m-22 12h22m30-18h43v23h-43z`}/>{tag(x+74,178,'A14 · IAC')}</g>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · IAC '+code.toUpperCase()} data-actros-iac-dtc={kind}>
  <rect x="3" y="3" width="634" height="324" rx="14" fill={dark}/>
  <g fontFamily="system-ui,sans-serif">
   {tag(320,35,'A14 IAC · '+code.toUpperCase(),pale,26)}
   <g stroke={ink} strokeWidth="2.5" fill="none" strokeLinejoin="round">
    {shape==='power'?<><rect x="52" y="113" width="147" height="83" rx="8" fill={metal}/>
      <path d="M75 132h21m-10-10v20m67-10h22"/>{tag(125,178,node)}
      <path d="M200 151h241" stroke={accent} strokeWidth="4"/>{ecu(441)}</>:
      <>{ecu(51)}<path d="M198 151h122v-8h100" stroke={accent} strokeWidth="4"/>
       {shape==='sensor'&&<><rect x="419" y="108" width="118" height="80" rx="10" fill={metal}/><path d="M430 152h83m-39-21v41m-10-8h21" stroke={accent}/></>}
       {shape==='duct'&&<><path d="M405 117h91l71 33-71 35h-91z" fill={metal}/>
        <path d="M482 123v57m-15-57v57" stroke={ink}/>
        <circle cx={bank==='01'?438:516} cy="148" r="13" stroke={accent}/></>}
       {shape==='valve'&&<><path d="M413 162h146m-92-31v-29h31v29" stroke={ink}/>
        <rect x="440" y="131" width="82" height="47" rx="8" fill={metal}/><path d="M452 141l57 26v-26l-57 26z" stroke={accent}/></>}
       {shape==='pump'&&<><circle cx="481" cy="151" r="36" fill={metal}/><path d="M468 133l29 18-29 17zM519 150h32" stroke={accent}/></>}
       {shape==='fan'&&<><rect x="421" y="106" width="119" height="91" rx="8" fill={metal}/><circle cx="478" cy="150" r="36"/>
        <circle cx="478" cy="150" r="6"/><path d="M476 144q-19-24 0-23q10 3 6 22m1 14q28-1 16 15q-6 7-20-10m-9-5q-11 24-19 6q-8-10 14-13" fill="#52778d"/></>}
       {tag(477,224,node,accent,21)}
      </>}
   </g>
   {tag(320,257,purpose,pale,22)}{tag(320,290,event,accent,24)}
   {tag(320,316,'D6H · функционально, не место повреждения',ink,15)}
  </g>
 </svg>;
}
