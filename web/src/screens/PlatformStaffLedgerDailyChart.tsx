import {useId} from 'react';
import {ledgerRub} from './platformStaffLedgerView.ts';
import type {DailyLedgerRow} from './platformStaffLedgerDailyView.ts';
import {staffLedgerDailyBars} from './platformStaffLedgerChart.ts';

export function PlatformStaffLedgerDailyChart({rows}:{rows:readonly DailyLedgerRow[]}){
  const titleId=useId(),descId=useId();
  const scale=staffLedgerDailyBars(rows);
  const base=90,step=22,left=10,width=Math.max(160,rows.length*step+20);
  return <figure style={{margin:0}} className="stack">
    <figcaption><b>Дневная сумма по счёту платформы</b></figcaption>
    <div style={{overflowX:'auto'}}>
      <svg role="img" aria-labelledby={titleId+' '+descId} viewBox={'0 0 '+width+' 202'} style={{display:'block',width:'100%',minWidth:Math.min(width,rows.length*18+20),height:'auto',maxHeight:260}}>
        <title id={titleId}>Проводки по счёту платформы за выбранный период</title>
        <desc id={descId}>Положительные суммы выше нулевой линии, отрицательные ниже. Точные значения в таблице под графиком.</desc>
        <line x1={0} x2={width} y1={base} y2={base} stroke="currentColor" opacity={0.45}/>
        {scale.bars.map((bar,i)=>{
          const x=left+i*step;
          return <g key={bar.day}>
            <title>{bar.day}: {ledgerRub(bar.value)}</title>
            {bar.direction==='zero'?<circle cx={x+6} cy={base} r={2} fill="currentColor" opacity={0.5}/>:
              <rect x={x} y={bar.direction==='positive'?base-bar.height:base} width={12} height={bar.height} rx={2} fill={bar.direction==='positive'?'#3678c7':'#b96c27'}/>}
            {(i===0||i===scale.bars.length-1||i%5===0)&&<text x={x+6} y={188} textAnchor="middle" fontSize={10} fill="currentColor">{bar.day.slice(8)}</text>}
          </g>;
        })}
      </svg>
    </div>
    <small>Нулевая линия посередине. Максимальный модуль: {ledgerRub(scale.max)}. Метки дня — число месяца; точные даты и суммы ниже. Минимальный видимый столбец может быть увеличен до одного пикселя.</small>
  </figure>;
}
