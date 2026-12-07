import {useLayoutEffect,useRef,useState} from 'react';
import {authedImage,getToken} from '../api.ts';
import {photoReadPath} from './customerSuppliedPartsPhotoView.ts';
import type {PartsView} from './customerSuppliedPartsView.ts';

type Props={orderId:string;view:PartsView;photoId:string;isCurrent:()=>boolean;onClose:()=>void};
/** Only the explicitly selected, currently attached image is fetched. */
export function CustomerSuppliedPartsPhotoViewer({orderId,view,photoId,isCurrent,onClose}:Props){
  const [url,setUrl]=useState<string|null>(null);
  const [failed,setFailed]=useState(false);
  const token=useRef(getToken());
  const img=useRef<HTMLImageElement>(null);
  const close=useRef(onClose);close.current=onClose;
  const current=useRef(isCurrent);current.current=isCurrent;
  useLayoutEffect(()=>{
    let live=true,owned:string|null=null;
    const controller=new AbortController();
    const valid=()=>live&&!controller.signal.aborted&&!!token.current&&getToken()===token.current&&current.current()&&!document.hidden;
    const release=()=>{
      live=false;controller.abort();
      if(img.current)img.current.removeAttribute('src');
      if(owned){URL.revokeObjectURL(owned);owned=null;}
    };
    const invalidate=()=>{release();setUrl(null);close.current();};
    const events=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired','offline'];
    events.forEach(e=>window.addEventListener(e,invalidate));
    document.addEventListener('visibilitychange',invalidate);
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')invalidate();};
    document.addEventListener('keydown',key);
    setUrl(null);setFailed(false);
    if(valid())void (async()=>{
      try{
        const next=await authedImage(photoReadPath(orderId,view,photoId),{signal:controller.signal,allowedMimeTypes:['image/jpeg']});
        if(!valid()){URL.revokeObjectURL(next);return;}
        owned=next;setUrl(next);
      }catch{if(valid())setFailed(true);}
    })();
    return ()=>{
      release();events.forEach(e=>window.removeEventListener(e,invalidate));
      document.removeEventListener('visibilitychange',invalidate);
      document.removeEventListener('keydown',key);
    };
  },[orderId,view,photoId]);
  return <section className="customer-parts-photo-viewer" aria-label="Просмотр фотографии детали">
    <div className="between"><b>Фото детали</b><button type="button" className="btn ghost small" onClick={onClose}>Закрыть</button></div>
    {failed?<div role="alert">Фото недоступно. Закройте просмотр и обновите перечень.</div>:
      url?<img ref={img} src={url} alt="Фотография детали клиента" onError={()=>setFailed(true)}/>:<div role="status">Загрузка фотографии…</div>}
  </section>;
}
