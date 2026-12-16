const sketches={
  "volvo-fh4-body-lights-ne-nf-k31": {
    "title": "K31 · допфара спереди EL6",
    "page": 102,
    "lines": [
      [
        "BBEC1",
        "K31 · реле",
        "EL6 · допфара"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-k32": {
    "title": "K32 · боковой рабочий свет EL2",
    "page": 102,
    "lines": [
      [
        "BBEC1 / K32",
        "EL2 · спереди",
        "EL2LF / EL2RF"
      ],
      [
        "BBEC1 / K32",
        "EL2 · сзади",
        "EL2LR / EL2RR"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-k33": {
    "title": "K33 · рабочий свет EL3",
    "page": 102,
    "lines": [
      [
        "BBEC1",
        "K33 · реле",
        "EL3 · рабочий свет"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-el6": {
    "title": "EL6 · передняя дополнительная фара",
    "page": 102,
    "lines": [
      [
        "BBEC1 · NE",
        "K31 · реле",
        "Передняя EL6"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-el2": {
    "title": "EL2 · боковые рабочие фонари",
    "page": 102,
    "lines": [
      [
        "K32 · EL2",
        "Слева и справа",
        "EL2LF / EL2RF"
      ],
      [
        "K32 · EL2",
        "Слева и справа",
        "EL2LR / EL2RR"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-el3": {
    "title": "EL3 · рабочие фонари кабины и крыши",
    "page": 102,
    "lines": [
      [
        "K33 · NE",
        "Рабочие фонари",
        "EL3L / EL3R"
      ],
      [
        "K33 · NE",
        "Крышный вариант",
        "EL3AL / EL3AR"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-f11": {
    "title": "F11 · допфары крыши EL1",
    "page": 103,
    "lines": [
      [
        "K10 · реле",
        "F11 · 15 А",
        "EL1 · крыша спереди"
      ],
      [
        "K10 · реле",
        "F11 · 15 А",
        "EL1 · центр крыши"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-f12": {
    "title": "F12 · предупреждающие маяки EL4",
    "page": 103,
    "lines": [
      [
        "K13 · реле",
        "F12 · 15 А",
        "EL4 · маяки"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-f15": {
    "title": "F15 · световой знак на крыше EL5",
    "page": 103,
    "lines": [
      [
        "K12 · реле",
        "F15 · 10 А",
        "EL5L / EL5R"
      ]
    ]
  },
  "volvo-fh4-body-lights-ne-nf-f16": {
    "title": "F16 · световая ветвь EL0",
    "page": 103,
    "lines": [
      [
        "K15 · реле",
        "F16 · 10 А",
        "EL0L / EL0R"
      ]
    ]
  }
} as const;
export type VolvoFh4BodyLightsSketchKey=keyof typeof sketches;
export function isVolvoFh4BodyLightsSketch(x:unknown):x is VolvoFh4BodyLightsSketchKey{return typeof x==='string'&&Object.hasOwn(sketches,x);}
function mark(label:string){
 if(/FRC|^F[0-9]{2}/.test(label))return <path d="M-14 0h5m18 0h5m-23-6h18v12H-9zM-6 0H6"/>;
 if(/BBEC|^K[0-9]/.test(label))return <><rect x="-12" y="-8" width="24" height="16" rx="4"/><path d="M-6 8v4m6-4v4m6-4v4M-6-2h12"/></>;
 if(/маяки/i.test(label))return <path d="M-11 5h22m-18 0v-5q0-9 7-9t7 9v5M-10-8l-3-3m23 3 3-3M0-12v-4"/>;
 if(/EL[0-9]|свет|фонар|крыши/i.test(label))return <><path d="M-14-6h14a6 6 0 0 1 0 12h-14zM4-3h10M4 3h10"/><path d="M-10-3v6"/></>;
 return <path d="M-12 0l6-5 5 10 5-10 5 5h4"/>;
}
export function VolvoFh4BodyLightsSketch({kind}:{kind:VolvoFh4BodyLightsSketchKey}){
 const c=sketches[kind],color=c.page===102?'#83d6ea':'#ffc477';
 return <svg viewBox="0 0 640 268" role="img" aria-label={c.title} data-volvo-fh4-body-lights={kind}>
  <rect x="2" y="2" width="636" height="264" rx="21" fill="#122336"/>
  <text x="24" y="40" fill="#f3f8ff" fontWeight="700" fontSize="19">{c.title}</text>
  <text x="616" y="32" fill={color} fontSize="12" textAnchor="end">TRAKSOS</text>
  <text x="24" y="65" fill={color} fontSize="13">Volvo FH (4) · {c.page===102?'NE · рабочий свет':'NF · дополнительный свет'}</text>
  {c.lines.map((l,i)=>{const y=c.lines.length===1?150:118+i*72;return <g key={i}>
    <path d={`M198 ${y}h38m-7-5 7 5-7 5m163 0h38m-7-5 7 5-7 5`} fill="none" stroke={color} strokeWidth="2"/>
    {l.map((label,j)=>{const x=120+j*196;return <g key={label}>
      <rect x={x-76} y={y-25} width="152" height="52" rx="10" fill={j===2?'#314855':'#24394d'} stroke={color}/>
      <g transform={`translate(${x},${y-8})`} stroke={color} fill="none" strokeWidth="1.7">{mark(label)}</g>
      <text x={x} y={y+18} textAnchor="middle" fill="#f3f8ff" fontSize="11.5">{label}</text>
    </g>;})}
  </g>;})}
  <text x="24" y="245" fill="#b9cede" fontSize="13">Функциональная карта · размещение не подтверждено</text>
 </svg>;
}
