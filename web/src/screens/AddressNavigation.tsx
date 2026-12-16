import {useState} from 'react';
import {useDestinationActionGuard} from './useDestinationActionGuard.ts';
import {addressMapLinks,externalNavigationProps} from './destinationPoint.ts';

export function AddressNavigation({address,className='btn ghost'}:{address:string|null|undefined;className?:string}){
  const [notice,setNotice]=useState('');
  const links=addressMapLinks(address);
  const begin=useDestinationActionGuard(links?.address??null,setNotice);
  if(!links)return null;
  const navigation=externalNavigationProps(document.documentElement.classList.contains('traksos-native'));
  const copy=async()=>{
    const current=begin();
    if(!current())return;
    setNotice('');
    try{
      if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');
      await navigator.clipboard.writeText(links.address);
      if(current())setNotice('Адрес скопирован.');
    }catch{
      if(!current())return;
      window.prompt('Скопируйте адрес:',links.address);
      if(current())setNotice('Адрес можно скопировать вручную.');
    }
  };
  return <div className="stack">
    <a className={className} href={links.routeUrl} {...navigation} aria-label="Открыть навигацию к получателю">Построить маршрут</a>
    <a className="btn ghost small" href={links.searchUrl} {...navigation}>Показать адрес</a>
    <button className="btn ghost small" type="button" onClick={()=>void copy()}>Скопировать адрес</button>
    <span className="note">Проверьте точку по адресу в навигаторе. Координаты доставки не подтверждены.</span>
    {notice&&<span className="note" role="status">{notice}</span>}
  </div>;
}
