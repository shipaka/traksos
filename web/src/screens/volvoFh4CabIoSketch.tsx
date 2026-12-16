const sketches={
  "volvo-fh4-cab-io-ip-f53": {
    "title": "F53 · питание видеокоммутатора",
    "page": 87,
    "lines": [
      [
        "FRC",
        "F53 · 5 А",
        "A169 · VS"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-f21": {
    "title": "F21 · питание дисплея SID",
    "page": 87,
    "lines": [
      [
        "FRC / F21 · 3 А",
        "Вариант SID Low",
        "A155"
      ],
      [
        "FRC / F21 · 3 А",
        "Вариант SID High",
        "A156"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-a169": {
    "title": "A169 · видеокоммутатор VS",
    "page": 87,
    "lines": [
      [
        "Камеры 1–4",
        "A169 · VS",
        "SID High A156"
      ],
      [
        "FRC",
        "F53 · 5 А",
        "A169 · VS"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-a155": {
    "title": "A155 · дисплей SID Low",
    "page": 87,
    "lines": [
      [
        "FRC / F21",
        "Вариант SID Low",
        "A155 · дисплей"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-a156": {
    "title": "A156 · дисплей SID High",
    "page": 87,
    "lines": [
      [
        "A169 · VS",
        "Видеолиния LVDS",
        "A156 · SID High"
      ],
      [
        "FRC",
        "F21 · 3 А",
        "A156 · питание"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-b67": {
    "title": "B67 · камера Vision 1",
    "page": 87,
    "lines": [
      [
        "B67 · камера",
        "Ветка Vision 1",
        "A169 · VS"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-b245a": {
    "title": "B245A · камера Vision 2",
    "page": 87,
    "lines": [
      [
        "B245A · камера",
        "Ветка Vision 2",
        "A169 · VS"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-b245b": {
    "title": "B245B · камера Vision 3",
    "page": 87,
    "lines": [
      [
        "B245B · камера",
        "Ветка Vision 3",
        "A169 · VS"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-b245c": {
    "title": "B245C · камера Vision 4",
    "page": 87,
    "lines": [
      [
        "B245C · камера",
        "Ветка Vision 4",
        "A169 · VS"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-h01": {
    "title": "H01 · пневматический сигнал",
    "page": 88,
    "lines": [
      [
        "A162 · FCIOM",
        "Вспомогательный",
        "H01 · пневмосигнал"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-h02": {
    "title": "H02 · городской электрический сигнал",
    "page": 88,
    "lines": [
      [
        "A162 · FCIOM",
        "Городской сигнал",
        "H02 · электросигнал"
      ]
    ]
  },
  "volvo-fh4-cab-io-ip-a162": {
    "title": "A162 · раздельные ветви сигнала",
    "page": 88,
    "lines": [
      [
        "A162 · FCIOM",
        "Вспомогательный",
        "H01 или вариант Y72"
      ],
      [
        "A162 · FCIOM",
        "Городской сигнал",
        "H02 · электросигнал"
      ]
    ]
  }
} as const;
export type VolvoFh4CabIoSketchKey=keyof typeof sketches;
export function isVolvoFh4CabIoSketch(x:unknown):x is VolvoFh4CabIoSketchKey{return typeof x==='string'&&Object.hasOwn(sketches,x);}
function mark(label:string){
 if(/FRC|F[0-9]{2}/.test(label))return <path d="M-14 0h5m18 0h5m-23-6h18v12H-9zM-6 0H6"/>;
 if(/камера|^B(67|245)/i.test(label))return <><rect x="-11" y="-7" width="17" height="14" rx="3"/><path d="M6-4l8-5v18L6 4"/></>;
 if(/SID|дисплей/i.test(label))return <><rect x="-13" y="-8" width="26" height="15" rx="3"/><path d="M0 7v5m-7 0H7"/></>;
 if(/H01|H02|Y72/.test(label))return <path d="M-14-4h5l11-6v20l-11-6h-5zM7-5q6 5 0 10m5-13q10 8 0 16"/>;
 if(/A16[29]/.test(label))return <><rect x="-12" y="-8" width="24" height="16" rx="4"/><path d="M-6 8v4m6-4v4m6-4v4M-6-2h12"/></>;
 return <path d="M-12 0l6-5 5 10 5-10 5 5h4"/>;
}
export function VolvoFh4CabIoSketch({kind}:{kind:VolvoFh4CabIoSketchKey}){
 const c=sketches[kind],color=c.page===87?'#83d6ea':'#ffc477';
 return <svg viewBox="0 0 640 268" role="img" aria-label={c.title} data-volvo-fh4-cab-io={kind}>
  <rect x="2" y="2" width="636" height="264" rx="21" fill="#122336"/>
  <text x="24" y="40" fill="#f3f8ff" fontWeight="700" fontSize="19">{c.title}</text>
  <text x="616" y="32" fill={color} fontSize="12" textAnchor="end">TRAKSOS</text>
  <text x="24" y="65" fill={color} fontSize="13">Volvo FH (4) · {c.page===87?'IO · видео':'IP · звуковой сигнал'}</text>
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
