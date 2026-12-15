const data={
 b32:['cab','B32 · температура салона',254,83],
 b930:['foot','B930 · температура выхода к ногам',414,182],
 b931:['cab','B931 · два канала в одном корпусе',211,167],
 b49:['fog','B49 · наружная температура',305,164],
 b928:['intake','B928 · в потоке свежего воздуха',371,128],
 m900:['intake','M900 · над салонным фильтром',490,101],
 m901:['box','M901 · справа от отопителя',457,175],
 m902:['glass','M902 · заслонка обдува стекла',331,122],
 m905:['box','M905 · вверху возле отопителя',380,94],
 m20:['underside','M20 · насос остаточного тепла',255,167],
 y49:['intake','Y49 · слева у входа воздуха',187,145],
 a41:['underside','A41 · накопитель холода D6H',348,190],
} as const;
type Key=keyof typeof data;
const prefix='actros-climate-node-';
export type ActrosClimateLocationSketchKey=`${typeof prefix}${Key}`;
export function isActrosClimateLocationSketch(x:unknown):x is ActrosClimateLocationSketchKey{
 return typeof x==='string'&&x.startsWith(prefix)&&Object.hasOwn(data,x.slice(prefix.length));
}
export function ActrosClimateLocationSketch({kind}:{kind:ActrosClimateLocationSketchKey}){
 const key=kind.slice(prefix.length) as Key,[view,target,x,y]=data[key];
 const ink='#b3cee0',accent='#ffd278',pale='#edf7ff',muted='#7399af',metal='#263f53',dark='#172b3b';
 const captions={cab:'Кабина · левый руль',foot:'Воздуховод к ногам',fog:'За противотуманной фарой · вид сбоку',
  intake:'Зона забора свежего воздуха',box:'Корпус отопителя и вентилятор',glass:'Воздуховод к лобовому стеклу',underside:'Под кабиной слева · вид сбоку'};
 const label=(a:number,b:number,s:string)=> <text x={a} y={b} stroke="none" fill={pale} fontSize="18" textAnchor="middle">{s}</text>;
 const lines=(a:number,b:number,w:number,h:number)=><g><rect x={a} y={b} width={w} height={h} rx="6" fill={dark}/>
  {[1,2,3,4,5].map(i=><path key={i} d={`M${a+8} ${b+i*h/6}h${w-16}`} stroke={muted} strokeWidth="2"/>)}</g>;
 const fan=(x:number,y:number)=><g><circle cx={x} cy={y} r="35" fill={dark}/><circle cx={x} cy={y} r="8"/>
  <path d={`M${x} ${y-8}q-19-24 0-23q10 3 6 22m1 14q28-1 16 15q-6 7-20-10m-9-5q-11 24-19 6q-8-10 14-13`} fill="#52778d"/></g>;
 return <svg viewBox="0 0 640 330" role="img" aria-label={'Actros BM963 · '+target} data-actros-climate-location={kind}>
  <rect x="3" y="3" width="634" height="324" rx="14" fill={dark}/>
  <g stroke={ink} strokeWidth="2.6" strokeLinejoin="round" fill="none">
   {view==='cab'&&<>
    <path d="M92 207V99l34-43h384l38 43v108z" fill={metal}/>
    <path d="M129 103h381v52H129z" fill={dark}/>
    <path d="M143 72h355v25H143zM150 76h78v17h-78zM237 74h65v20h-65z"/>
    <path d="M107 197l61-26h274l86 27v33H107z" fill="#314c61"/>
    <path d="M157 197q29-34 60-10m-38 10h38" stroke={muted}/><circle cx="181" cy="210" r="20" fill={dark}/>
    <path d="M201 170l19 0m-16-5 12 0" stroke={accent}/>
    {label(406,86,'Потолочный лоток')}{label(368,217,'Панель приборов')}
   </>}
   {view==='foot'&&<>
    <path d="M120 96h211l18 57v64H120z" fill={metal}/>{fan(204,167)}
    <path d="M320 151h75l63 28h59v48h-31l-55-27H320z" fill="#36566b"/>
    <path d="M414 167v22m-10 0h18" stroke={accent}/>{label(485,249,'Выход к ногам')}
   </>}
   {view==='fog'&&<>
    <path d="M130 105l50-35h304v109H130z" fill={metal}/><path d="M137 135h94l40 23v39H137z" fill="#304e64"/>
    <path d="M168 151h45q21 0 30 24v13h-75z" fill="#496276"/>
    <path d="M271 151h48v14h-14v20m-7 0 7 11 7-11" stroke={accent}/>
    {label(216,232,'Противотуманная фара')}{label(439,143,'Внутренняя зона')}
   </>}
   {view==='intake'&&<>
    <path d="M121 167l45-37h172l88-33h96v100H121z" fill={metal}/>
    {lines(421,121,99,66)}<path d="M327 134h102m-15-9 13 9-13 9m-45-21v25m-13-5h26" stroke={muted}/>
    <path d="M470 121v-22h40v15h-17v7m-319 17h27v15h-27z" fill="#426177"/>
    {label(254,218,'Отопитель')}{label(473,218,'Салонный фильтр')}
   </>}
   {view==='box'&&<>
    <path d="M153 99h216l27 30h77v73l-84 17H153z" fill={metal}/>
    {fan(226,155)}{lines(295,129,66,72)}<path d="M362 108v-23h36v23m43 52h31v29h-31z" fill="#426177"/>
    {label(231,239,'Вентилятор')}{label(364,239,'Отопитель')}
   </>}
   {view==='glass'&&<>
    <path d="M118 131l69-55h250l53 55z" fill={dark}/><path d="M171 126l41-34h202l29 34"/>
    <path d="M173 206h194v-41l63-39H293l-69 41h-51z" fill={metal}/>
    <path d="M274 157l56-35 42 21" stroke={accent}/>
    {label(307,104,'Лобовое стекло')}{label(264,229,'К распределению воздуха')}
   </>}
   {view==='underside'&&<>
    <path d="M126 136V64h236l32 72z" fill={metal}/><path d="M159 81h153l48 32H159z" fill={dark}/>
    <path d="M147 146h350v45H147z" fill="#314e61"/><circle cx="418" cy="204" r="33" fill={dark}/>
    {key==='m20'?<><circle cx="255" cy="163" r="17" fill="#426177"/><path d="M239 163h-24m57 0h18"/></>:
    <><rect x="314" y="172" width="68" height="38" rx="7" fill="#426177"/><path d="M314 181h-31m31 16h-31m99-16h14m-14 16h13"/></>}
    {label(309,244,'Кабина и рама · ориентиры')}
   </>}
   <circle cx={x} cy={y} r="17" stroke={accent} strokeWidth="3.5"/>
  </g>
  <g fontFamily="system-ui,sans-serif" textAnchor="middle">
   <text x="320" y="32" fill={pale} fontSize="23" fontWeight="700">{captions[view]}</text>
   <text x="320" y="280" fill={accent} fontSize="24" fontWeight="700">{target}</text>
   <text x="320" y="308" fill={ink} fontSize="17">TRAKSOS · ориентир, не монтажная схема</text>
  </g>
 </svg>;
}
