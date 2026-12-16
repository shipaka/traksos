import {useLayoutEffect,useRef} from 'react';
import {getSessionEpoch} from '../api.ts';
import {createDestinationActionGuard} from './destinationPoint.ts';

// Clear the old status before painting a different destination, and stop late
// clipboard/share failures from opening a prompt after unmount or auth change.
export function useDestinationActionGuard(scope:string|null,setNotice:(value:string)=>void) {
  const guard=useRef(createDestinationActionGuard(getSessionEpoch)).current;
  useLayoutEffect(()=>{
    setNotice('');
    if(scope!==null)guard.activate();
    const onSession=()=>{guard.invalidate();setNotice('');};
    window.addEventListener('traksos-auth-session-change',onSession);
    return ()=>{guard.invalidate();window.removeEventListener('traksos-auth-session-change',onSession);};
  },[scope,guard,setNotice]);
  return guard.begin;
}
