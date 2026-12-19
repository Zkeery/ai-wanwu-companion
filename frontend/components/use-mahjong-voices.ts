import {useCallback,useContext,useEffect,useRef} from 'react';
import {tableCast,tableProfiles} from '@/lib/mahjong-cast';
import type {Seat} from '@/lib/yard-mahjong';
import {OfflineYard} from './yard-trial-status';

export function useMahjongVoices(seats?:Seat[],owned?:string){
  const offline=useContext(OfflineYard);
  const cast=useRef(tableCast([]));
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    if(!seats)return;
    cast.current=tableCast(seats);
    if(offline)return;
    const eligible=owned===undefined?seats:seats.filter(id=>owned.split(',').includes(String(id)));
    const controller=new AbortController();
    pending.current=controller;
    const timeout=setTimeout(()=>controller.abort(),4000);
    void tableProfiles(eligible,controller.signal,owned!==undefined).then(rows=>{
      if(!controller.signal.aborted && rows.length)cast.current=tableCast(seats,rows);
    }).catch(()=>{/* The local recordings remain available without the trial API. */});
    return ()=>{clearTimeout(timeout);controller.abort();};
  },[seats,offline,owned]);
  return useCallback((id:Seat)=>{
    // Freeze the lineup on the first announcement, even on a slow connection.
    pending.current?.abort();
    return cast.current.get(id);
  },[]);
}
