const sketches={
  "volvo-fh4-door-l-feed": {
    "title": "F61 · питание двери",
    "side": "левая",
    "chain": [
      [
        "FRC · F61",
        "20 А"
      ],
      [
        "Кабина",
        "A01.CB12:19"
      ],
      [
        "Граница двери",
        "XC104_1:18"
      ],
      [
        "Потребители",
        "A165L X3:1 / M44L X1:4"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-l-heat": {
    "title": "F30 · обогрев зеркал",
    "side": "левая",
    "chain": [
      [
        "Обогрев",
        "K21"
      ],
      [
        "FRC · F30",
        "10 А / CB12:17"
      ],
      [
        "Граница двери",
        "XC104_1:7"
      ],
      [
        "Нагрев зеркала",
        "R02L A:8"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-l-panel": {
    "title": "S36L · панель кнопок",
    "side": "левая",
    "chain": [
      [
        "Панель S36L",
        "A:1 / A:3 / A:2"
      ],
      [
        "Три линии",
        "Питание / LIN / общий"
      ],
      [
        "Модуль A165L",
        "X2:10 / X2:4 / X2:3"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-l-with-antipinch": {
    "title": "M44L · подъёмник с защитой",
    "side": "левая",
    "chain": null,
    "lines": [
      {
        "source": "FRC · F61",
        "link": "Отдельное питание",
        "target": "M44L · X1:4"
      },
      {
        "source": "A165L X3:6 / X3:3",
        "link": "Питание / LIN",
        "target": "M44L · X1:5 / X1:6"
      },
      {
        "source": "Общая ветвь",
        "link": "Возврат",
        "target": "M44L · X1:1"
      }
    ]
  },
  "volvo-fh4-door-l-without-antipinch": {
    "title": "M45L · подъёмник без защиты",
    "side": "левая",
    "chain": [
      [
        "Модуль A165L",
        "X3:4 / X3:5"
      ],
      [
        "Выход на мотор",
        "HB1 / HB2"
      ],
      [
        "Мотор M45L",
        "Контакты 1 / 2"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-l-door-lamp": {
    "title": "E129L · лампа двери",
    "side": "левая",
    "chain": [
      [
        "Модуль A165L",
        "X2:1"
      ],
      [
        "Лампа двери",
        "E129L:3"
      ],
      [
        "Обратная ветвь",
        "E129L:2"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-r-feed": {
    "title": "F20 · питание двери",
    "side": "правая",
    "chain": [
      [
        "FRC · F20",
        "20 А"
      ],
      [
        "Кабина",
        "A01.CB12:20"
      ],
      [
        "Граница двери",
        "XC104_2:18"
      ],
      [
        "Потребители",
        "A165R X3:1 / M44R X1:4"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-r-heat": {
    "title": "F29 · обогрев зеркал",
    "side": "правая",
    "chain": [
      [
        "Обогрев",
        "K21"
      ],
      [
        "FRC · F29",
        "10 А / CB12:16"
      ],
      [
        "Граница двери",
        "XC104_2:7"
      ],
      [
        "Нагрев зеркала",
        "R02R A:8"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-r-panel": {
    "title": "S36R · панель кнопок",
    "side": "правая",
    "chain": [
      [
        "Панель S36R",
        "A:1 / A:3 / A:2"
      ],
      [
        "Три линии",
        "Питание / LIN / общий"
      ],
      [
        "Модуль A165R",
        "X2:10 / X2:4 / X2:3"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-r-with-antipinch": {
    "title": "M44R · подъёмник с защитой",
    "side": "правая",
    "chain": null,
    "lines": [
      {
        "source": "FRC · F20",
        "link": "Отдельное питание",
        "target": "M44R · X1:4"
      },
      {
        "source": "A165R X3:6 / X3:3",
        "link": "Питание / LIN",
        "target": "M44R · X1:5 / X1:6"
      },
      {
        "source": "Общая ветвь",
        "link": "Возврат",
        "target": "M44R · X1:1"
      }
    ]
  },
  "volvo-fh4-door-r-without-antipinch": {
    "title": "M45R · подъёмник без защиты",
    "side": "правая",
    "chain": [
      [
        "Модуль A165R",
        "X3:4 / X3:5"
      ],
      [
        "Выход на мотор",
        "HB1 / HB2"
      ],
      [
        "Мотор M45R",
        "Контакты 1 / 2"
      ]
    ],
    "lines": null
  },
  "volvo-fh4-door-r-door-lamp": {
    "title": "E129R · лампа двери",
    "side": "правая",
    "chain": [
      [
        "Модуль A165R",
        "X2:1"
      ],
      [
        "Лампа двери",
        "E129R:3"
      ],
      [
        "Обратная ветвь",
        "E129R:2"
      ]
    ],
    "lines": null
  }
} as const;
export type VolvoFh4DoorSketchKey=keyof typeof sketches;
export function isVolvoFh4DoorSketch(key:unknown):key is VolvoFh4DoorSketchKey{
 return typeof key==='string'&&Object.hasOwn(sketches,key);
}
export function VolvoFh4DoorSketch({kind}:{kind:VolvoFh4DoorSketchKey}){
 const c=sketches[kind],colour=c.side==='левая'?'#78abc8':'#f7c972';
 return <svg viewBox="0 0 640 271" role="img" aria-label={c.title} data-volvo-fh4-door={kind}>
 <rect x="2" y="2" width="636" height="267" rx="18" fill="#122336"/>
 <text x="24" y="41" fill="#eaf4ff" fontSize="22" fontWeight="700">{c.title}</text>
 <text x="615" y="38" textAnchor="end" fill={colour} fontSize="13">TRAKSOS</text>
 <text x="24" y="72" fill={colour} fontSize="14">Volvo FH (4) · {c.side} дверь</text>
 <g textAnchor="middle">
 {c.chain&&c.chain.map(([title,ref],i)=>{
    const x=320-((c.chain!.length-1)*137)/2+i*137;
    const values=ref.length>19&&ref.includes(' / ')?ref.split(' / '):[ref];
    return <g key={title}>
      {i>0&&<path d={`M${x-77} 162h14m-5-5 5 5-5 5`} fill="none" stroke={colour} strokeWidth="2"/>}
      <rect x={x-59} y="119" width="118" height="90" rx="13" fill={i===c.chain!.length-1?'#494026':'#223b50'} stroke={colour}/>
      <text x={x} y="144" fill="#fff" fontSize="12">{title}</text>
      {values.map((v,j)=><text key={v} x={x} y={168+16*j} fill="#f3f5ff" fontSize="11">{v}</text>)}
    </g>;
 })}
 {c.lines&&c.lines.map(({source,link,target},i)=>{
    const y=114+i*44;
    return <g key={source}>
     <rect x="34" y={y-13} width="170" height="28" rx="8" fill="#223b50" stroke={colour}/>
     <text x="119" y={y+4} fill="#fff" fontSize="12">{source}</text>
     <text x="299" y={y-3} fill="#b9cede" fontSize="11">{link}</text>
     <path d={link==="Возврат"?`M382 ${y+7}h-167m5-5-5 5 5 5`:`M215 ${y+7}h167m-5-5 5 5-5 5`} fill="none" stroke={colour} strokeWidth="2"/>
     <rect x="393" y={y-13} width="206" height="28" rx="8" fill="#494026" stroke={colour}/>
     <text x="496" y={y+4} fill="#fff" fontSize="12">{target}</text>
    </g>;
 })}
 </g>
 <text x="24" y="245" fill="#b9cede" fontSize="13">Функциональная карта · место монтажа не подтверждено</text>
 </svg>;
}
