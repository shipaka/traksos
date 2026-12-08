import {createContext,useContext,useLayoutEffect,useRef,type ReactNode} from 'react';
import {usePrivateRead} from './privateRead20261124.ts';

// A scheduled read is not a new identity. Keep component-local draft and
// pagination state, but revalidate every protected endpoint. The discovery
// caller alone retains its same-key snapshot and MUST hide its whole subtree
// until the fresh access response arrives. Error/denial removes the subtree.
// Authentication, live revocation, offline and visibility still hard-reset
// the parent session, independently of this periodic pulse.
const Refresh=createContext(0);
export function StaffRefreshBoundary({pulse,children}:{pulse:number;children:ReactNode}){
  return <Refresh.Provider value={pulse}>{children}</Refresh.Provider>;
}
export function useStaffRead<T>(fetchCurrent:()=>Promise<T>,key:string,discovery=false){
  const pulse=useContext(Refresh);
  const seen=useRef(pulse);
  const read=usePrivateRead(fetchCurrent,key,undefined,discovery);
  useLayoutEffect(()=>{
    if(seen.current===pulse)return;
    seen.current=pulse;
    void read.reload();
  },[pulse,read.reload]);
  return read;
}

export function StaffWorkspaceHeader({title,reload,checking=false}:{title:string;reload?:()=>Promise<void>;checking?:boolean}){
  return <header className="tr-staff-compact">
    <a className="btn ghost" href="#/menu">‹ Личное меню</a>
    {reload&&<button className="btn ghost" type="button" disabled={checking} onClick={()=>void reload()}>Обновить доступ</button>}
    <h1>{title}</h1>
  </header>;
}
export function StaffReadError({message,reload}:{message:string;reload:()=>Promise<void>}){
  return <div className="tr-staff-read-error">
    <p role="alert">{message}</p>
    <button className="btn ghost" type="button" onClick={()=>void reload()}>Повторить загрузку</button>
  </div>;
}
