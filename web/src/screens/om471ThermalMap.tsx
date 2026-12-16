const zones={
 pump:['Помпа M7T','Передняя левая часть','Фронт двигателя'],
 fan:['Муфта вентилятора','Между мотором и крыльчаткой','Привод вентилятора'],
 egr:['Узел заслонки EGR','Рядом с трубой и охладителем','Связанные элементы EGR'],
 separator:['Маслоотделитель','Правая сторона, под турбиной','Правая сторона двигателя'],
 sump:['Масляный насос','Поддон у выходного конца','Под двигателем'],
 module:['Модуль масло/ОЖ','На левой стороне двигателя','Левая сторона двигателя']
} as const;
type Zone=keyof typeof zones;
export type Om471ThermalSketch=`om471-thermal-${Zone}`;
export function isOm471ThermalSketch(value:unknown):value is Om471ThermalSketch{
 return typeof value==='string'&&value.startsWith('om471-thermal-')&&Object.prototype.hasOwnProperty.call(zones,value.slice(14));
}
export function Om471ThermalMap({kind}:{kind:Om471ThermalSketch}){
 const z=kind.slice(14) as Zone;
 const [name,detail,side]=zones[z];
 const point:Record<Zone,[number,number]>={pump:[221,228],fan:[155,196],egr:[408,187],separator:[412,241],sump:[449,259],module:[334,218]};
 const [x,y]=point[z];const fill='#214259',line='#a7c7da';
 return <svg viewBox="0 0 640 405" role="img" aria-label={'OM471.9 · '+name} style={{display:'block',width:'100%',maxWidth:640,height:'auto'}}>
  <title>OM471.9: {name}</title><desc>Ориентир относительно соседних агрегатов двигателя, не точное место крепления.</desc>
  <rect x="1" y="1" width="638" height="403" rx="21" fill="#112239" stroke="#375371" strokeWidth="2"/>
  <g fontFamily="sans-serif" fill="#f3f8ff">
   <text x="26" y="42" fontSize="29" fontWeight="700">{name}</text>
   <text x="26" y="76" fontSize="23" fill="#b9c9dd">{side}</text>
   {z==='egr'?<g stroke={line} strokeWidth="3" fill={fill}>
     <rect x="89" y="157" width="175" height="57" rx="14"/><path d="M264 185h58c32 0 38-15 58-15h58v34h-57c-23 0-22 15-61 15h-56z"/>
     <path d="M426 203v53h62" fill="none" strokeWidth="15"/><rect x="468" y="232" width="82" height="52" rx="10"/>
     <text x="105" y="142" stroke="none" fill="#f3f8ff" fontSize="21">Охладитель EGR</text>
     <text x="455" y="308" stroke="none" fill="#f3f8ff" fontSize="20">Заслонка</text>
    </g>:<g stroke={line} strokeWidth="3" fill={fill}>
     <path d="M204 159v-27h257l36 30v81l-35 21H218l-30-26v-61z"/>
     <path d="M222 240h251l-15 43H235l-16-21z"/><path d="M235 130v-24h210v24z"/>
     <path d="M173 169h28v53h-28z"/><circle cx="128" cy="195" r="41"/><circle cx="128" cy="195" r="11"/>
     <path d="M127 184q-25-37-29-1l21 8m18 6q35-25 34 8l-29 1m-15 0q1 48-23 23l15-22" fill="#769eb5" strokeWidth="2"/>
     <path d="M496 176h36v55h-36z"/><path d="M254 155h187M248 176h200" opacity=".55"/>
     {z==='separator'&&<><circle cx="411" cy="198" r="24"/><path d="M411 222v19h-24" fill="none"/><text x="444" y="204" stroke="none" fill="#f3f8ff" fontSize="19">Турбина</text></>}
     <text x="69" y="278" stroke="none" fill="#b9c9dd" fontSize="19">Крыльчатка</text>
     <text x="442" y="307" stroke="none" fill="#b9c9dd" fontSize="19">Выходной конец</text>
    </g>}
   <circle cx={x} cy={y} r="23" fill="#ffd069" opacity=".28" stroke="#ffd069" strokeWidth="3"/>
   <circle cx={x} cy={y} r="7" fill="#ffd069"/>
   <path d={`M${x} ${y+24} L${x} 321 H47`} stroke="#ffd069" strokeWidth="2.5" fill="none"/>
   <text x="26" y="350" fontSize="24" fontWeight="700" fill="#ffe397">{detail}</text>
   <text x="26" y="380" fontSize="18" fill="#b9c9dd">TRAKSOS · Ориентир, не монтажная схема</text>
  </g>
 </svg>;
}
