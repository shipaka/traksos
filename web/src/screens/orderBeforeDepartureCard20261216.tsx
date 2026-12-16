import {readBeforeDeparture,type BeforeDepartureDetail} from './orderBeforeDeparture20261216.ts';

export function OrderBeforeDeparture({detail,orderId,accountId,current}:{
 detail:BeforeDepartureDetail;orderId:string;accountId:string;current:boolean;
}) {
 const view=readBeforeDeparture(detail,orderId,accountId,current);
 if(!view)return null;
 return <section className="card stack" aria-label="Перед выездом" style={{gap:6,minWidth:0,overflowWrap:'anywhere'}}>
   <strong>Перед выездом</strong>
   <div><b>Куда: </b>{view.destination}</div>
   <div><b>Когда: </b>{view.time}</div>
   <div><b>Машина: </b>{view.vehicle}</div>
   <div><b>Задача: </b>{view.task}</div>
 </section>;
}
