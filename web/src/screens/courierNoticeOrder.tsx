import { get } from '../api.ts';
import { Loading } from '../ui.tsx';
import { usePrivateRead } from './privateRead20261124.ts';
import { CourierDelivery } from './courier.tsx';

export function CourierNoticeOrder({shopOrderId}:{shopOrderId:string}){
  const target=usePrivateRead<{id:string}>(()=>get('/api/courier/shop-order/'+encodeURIComponent(shopOrderId)),
    'courier-notice:'+shopOrderId,e=>e.type==='shop');
  if(target.data?.id)return <CourierDelivery id={target.data.id}/>;
  return <main className="stack">
    <h1>Доставка из уведомления</h1>
    <Loading error={target.error}/>
    {target.error&&<button className="btn ghost" onClick={()=>void target.reload()}>Повторить проверку</button>}
    <a className="btn ghost" href="#/courier/jobs">Мои доставки</a>
  </main>;
}
