import {createContext,useContext,useLayoutEffect,useRef,type ReactNode} from 'react';
import {usePrivateRead} from './privateRead20261124.ts';

// A scheduled read is not a new identity. Keep component-local draft and
// pagination state, but revalidate every protected endpoint. The discovery
// caller alone retains its same-key snapshot and MUST hide its whole subtree
// until the fresh access response arrives. Error/denial removes the subtree.
// Authentication, live revocation, offline and visibility still hard-reset
// the parent session, independently of this periodic pulse.
export function StaffOfflineNotice({title}:{title:string}){
  return <div className="tr-staff-workspace stack">
    <StaffWorkspaceHeader title={title}/>
    <p role="status">Рабочие данные скрыты без подключения.</p>
    <p className="note">После восстановления сети кабинет заново проверит ваш рабочий доступ и загрузит актуальные данные.</p>
  </div>;
}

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

/** Retry only the failed protected read. Session and assignment checks remain
 * owned by the parent boundary and the server, not by this presentation. */
export function StaffReadError({error,reload}:{error:string;reload:()=>Promise<void>}){
  return <div className="tr-staff-read-error stack">
    <p role="alert">{error}</p>
    <button className="btn ghost" type="button" onClick={()=>void reload()}>Повторить загрузку</button>
  </div>;
}

export function StaffWorkspaceHeader({title,reload,checking=false}:{title:string;reload?:()=>Promise<void>;checking?:boolean}){
  return <header className="tr-staff-compact">
    <a className="btn ghost" href="#/menu">‹ Личное меню</a>
    {reload&&<button className="btn ghost" type="button" disabled={checking} onClick={()=>void reload()}>Обновить доступ</button>}
    <h1>{title}</h1>
  </header>;
}
