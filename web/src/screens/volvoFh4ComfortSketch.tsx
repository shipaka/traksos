const sketches={
  "volvo-fh4-comfort-it-f13": {
    "title": "F13 · питание ветвей сидений",
    "section": "Сиденья · IT",
    "lines": [
      [
        "K09 (FRC)",
        "F13 (15 А)",
        "A06D A:3"
      ],
      [
        "K09 (FRC)",
        "F13 (15 А)",
        "A06P A:3"
      ]
    ]
  },
  "volvo-fh4-comfort-it-f90": {
    "title": "F90 · питание перемещения",
    "section": "Сиденья · IT",
    "lines": [
      [
        "K24 (FRC)",
        "F90 (15 А)",
        "A06D A:1"
      ]
    ]
  },
  "volvo-fh4-comfort-it-driver-movement": {
    "title": "A06D A:1 · ветвь перемещения",
    "section": "Сиденья · IT",
    "lines": [
      [
        "FRC / F90",
        "A06D A:1",
        "Привод перемещения"
      ]
    ]
  },
  "volvo-fh4-comfort-it-driver-heat": {
    "title": "A06D A:3 · питание водительского сиденья",
    "section": "Сиденья · IT",
    "lines": [
      [
        "F13",
        "A06D A:3",
        "Ветви R03 и M12"
      ]
    ]
  },
  "volvo-fh4-comfort-it-passenger-heat": {
    "title": "A06P A:3 · питание пассажирского сиденья",
    "section": "Сиденья · IT",
    "lines": [
      [
        "F13",
        "A06P A:3",
        "R03 пассажира"
      ]
    ]
  },
  "volvo-fh4-comfort-it-passenger-return": {
    "title": "A06P A:4 · общий провод",
    "section": "Сиденья · IT",
    "lines": [
      [
        "R03 пассажира",
        "A06P A:4",
        "Общая ветвь"
      ]
    ]
  },
  "volvo-fh4-comfort-iu-f52": {
    "title": "F52 · цепь люка",
    "section": "Люк · IU",
    "lines": [
      [
        "FRC / F52",
        "K04",
        "Ветвь M51 от K04"
      ],
      [
        "FRC / F52",
        "K03",
        "Ветвь M51 от K03"
      ]
    ]
  },
  "volvo-fh4-comfort-iu-relays": {
    "title": "K04 и K03 · реле люка",
    "section": "Люк · IU",
    "lines": [
      [
        "F52",
        "K04",
        "Ветвь M51 от K04"
      ],
      [
        "F52",
        "K03",
        "Ветвь M51 от K03"
      ]
    ]
  },
  "volvo-fh4-comfort-iu-m51": {
    "title": "M51 · двигатель люка",
    "section": "Люк · IU",
    "lines": [
      [
        "K04 · K03",
        "M51 · 1 и 2",
        "Двигатель люка"
      ]
    ]
  },
  "volvo-fh4-comfort-iu-f22": {
    "title": "F22 · цепь переднего козырька",
    "section": "Передний козырёк · IU",
    "lines": [
      [
        "FRC / F22",
        "S238",
        "M43 козырька"
      ]
    ]
  },
  "volvo-fh4-comfort-iu-s238": {
    "title": "S238 · выключатель козырька",
    "section": "Передний козырёк · IU",
    "lines": [
      [
        "F22 · питание",
        "S238 · управление",
        "M43 · двигатель"
      ]
    ]
  },
  "volvo-fh4-comfort-iu-m43": {
    "title": "M43 · мотор переднего козырька",
    "section": "Передний козырёк · IU",
    "lines": [
      [
        "S238",
        "M43 · A1 и A2",
        "Передний козырёк"
      ]
    ]
  }
} as const;
export type VolvoFh4ComfortSketchKey=keyof typeof sketches;
export function isVolvoFh4ComfortSketch(key:unknown):key is VolvoFh4ComfortSketchKey{
 return typeof key==='string'&&Object.hasOwn(sketches,key);
}
export function VolvoFh4ComfortSketch({kind}:{kind:VolvoFh4ComfortSketchKey}){
 const c=sketches[kind],colour=c.section.includes('IT')?'#81bdd8':'#f7cb78';
 const node=(label:string,j:number,y:number)=>{const x=119+j*195;return <g key={label}>
  <rect x={x-76} y={y-20} width="152" height="40" rx="10" fill={j===2?'#494026':'#243b4f'} stroke={colour}/>
  <text x={x} y={y+4} textAnchor="middle" fill="#f0f7ff" fontSize="12">{label}</text>
 </g>;};
 return <svg viewBox="0 0 640 264" role="img" aria-label={c.title} data-volvo-fh4-comfort={kind}>
  <rect x="2" y="2" width="636" height="260" rx="18" fill="#122336"/>
  <text x="24" y="40" fill="#eaf4ff" fontWeight="700" fontSize="20">{c.title}</text>
  <text x="615" y="39" textAnchor="end" fill={colour} fontSize="13">TRAKSOS</text>
  <text x="24" y="71" fill={colour} fontSize="15">Volvo FH (4) · {c.section}</text>
  {c.lines.length===2?<g>
    {node(c.lines[0][0],0,145)}
    {kind.endsWith('-f13')?<>
      <path d="M197 145H235m-5-5 5 5-5 5" fill="none" stroke={colour} strokeWidth="2"/>
      {node(c.lines[0][1],1,145)}
      <path d="M392 145H411M411 117V174M411 117H430m-5-5 5 5-5 5M411 174H430m-5-5 5 5-5 5" fill="none" stroke={colour} strokeWidth="2"/>
    </>:<>
      <path d="M197 145H213M213 117V174M213 117H235m-5-5 5 5-5 5M213 174H235m-5-5 5 5-5 5" fill="none" stroke={colour} strokeWidth="2"/>
      {node(c.lines[0][1],1,117)}{node(c.lines[1][1],1,174)}
      <path d="M392 117H430m-5-5 5 5-5 5M392 174H430m-5-5 5 5-5 5" fill="none" stroke={colour} strokeWidth="2"/>
    </>}
    {node(c.lines[0][2],2,117)}{node(c.lines[1][2],2,174)}
   </g>:<g>
    <path d="M197 150H235m-5-5 5 5-5 5M392 150H430m-5-5 5 5-5 5" fill="none" stroke={colour} strokeWidth="2"/>
    {c.lines[0].map((label,j)=>node(label,j,150))}
   </g>}
  <text x="24" y="229" fill="#b9cede" fontSize="13">Схема связи · место монтажа не подтверждено</text>
 </svg>;
}
