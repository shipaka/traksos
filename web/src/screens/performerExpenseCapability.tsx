import { useEffect, useState } from 'react';
import { get, getToken } from '../api.ts';
import { PerformerExpensePanel } from './performerExpensePanel.tsx';
import { validExpensePeriod, type ExpensePeriod } from './performerExpenseView.ts';

type Props=ExpensePeriod&{sessionKey:string};
export function PerformerExpenseCapability(props:Props){
  if(!props.sessionKey||!getToken()||!validExpensePeriod(props))return null;
  return <CapabilityForSession key={props.sessionKey} {...props}/>;
}
function CapabilityForSession({sessionKey,fromDate,untilDate}:Props){
  const [token]=useState(getToken);
  const [allowed,setAllowed]=useState(false);
  useEffect(()=>{
    let active=true,epoch=0;
    const current=()=>active&&token!==null&&getToken()===token;
    const check=()=>{
      const generation=++epoch;
      setAllowed(false);
      if(!current()||document.visibilityState==='hidden')return;
      get<unknown>('/api/performer/expenses/capability').then(value=>{
        if(!current()||generation!==epoch)return;
        setAllowed(!!value&&typeof value==='object'&&
          (value as Record<string,unknown>).enabled===true&&
          (value as Record<string,unknown>).version===1);
      }).catch(()=>{if(current()&&generation===epoch)setAllowed(false);});
    };
    check();
    document.addEventListener('visibilitychange',check);
    window.addEventListener('traksos-auth-external-change',check);
    window.addEventListener('traksos-auth-expired',check);
    return ()=>{active=false;epoch++;
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('traksos-auth-external-change',check);
      window.removeEventListener('traksos-auth-expired',check);
    };
  },[token,sessionKey]);
  if(!allowed||!token||getToken()!==token)return null;
  return <PerformerExpensePanel enabled sessionKey={sessionKey} fromDate={fromDate} untilDate={untilDate}/>;
}
