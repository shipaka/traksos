import {useState} from 'react';
import {addressMapLinks,externalNavigationProps} from './destinationPoint.ts';

export function AddressNavigation({address,className='btn ghost'}:{address:string|null|undefined;className?:string}){
  const [notice,setNotice]=useState('');
  const links=addressMapLinks(address);
  if(!links)return null;
  const navigation=externalNavigationProps(document.documentElement.classList.contains('traksos-native'));
  const copy=async()=>{
    try{
      if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');
      await navigator.clipboard.writeText(links.address);setNotice('Адрес скопирован.');
    }catch{window.prompt('Скопируйте адрес:',links.address);setNotice('Адрес можно скопировать вручную.');}
  };
  return <div className="stack">
    <a className={className} href={links.routeUrl} {...navigation} aria-label="Открыть навигацию к получателю">Построить маршрут</a>
    <a className="btn ghost small" href={links.searchUrl} {...navigation}>Показать адрес</a>
    <button className="btn ghost small" type="button" onClick={()=>void copy()}>Скопировать адрес</button>
    <span className="note">Проверьте точку по адресу в навигаторе. Координаты доставки не подтверждены.</span>
    {notice&&<span className="note" role="status">{notice}</span>}
  </div>;
}
