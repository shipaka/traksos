import type {DailyLedgerRow} from './platformStaffLedgerDailyView.ts';
export type DailyBar={day:string;value:string;direction:'positive'|'negative'|'zero';height:number};
/** One symmetric scale, exact BigInt until bounded pixel conversion.
 * A nonzero value smaller than one pixel receives a minimal visible mark. */
export function staffLedgerDailyBars(rows:readonly DailyLedgerRow[],halfHeight=70){
  if(!Number.isInteger(halfHeight)||halfHeight<1||halfHeight>200)throw Error('invalid chart scale');
  const values=rows.map(r=>BigInt(r.platformNet));
  const abs=(n:bigint)=>n<0n?-n:n;
  const max=values.reduce((m,v)=>abs(v)>m?abs(v):m,0n);
  const bars:DailyBar[]=rows.map((r,i)=>{
    const n=values[i];
    const height=n===0n?0:Math.max(1,Number(abs(n)*BigInt(halfHeight)/max));
    return {day:r.day,value:r.platformNet,direction:n>0n?'positive':n<0n?'negative':'zero',height};
  });
  return {max:max.toString(),halfHeight,bars};
}
