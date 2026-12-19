import {withBasePath} from './base-path';
import type {TableVoice} from './mahjong-cast';
import type {Seat} from './yard-mahjong';

export type TableLine={speaker?:Seat;label:string;text:string;audio?:HTMLAudioElement};
export type Cue=Omit<TableLine,'audio'> & {clip:string;voice?:TableVoice;summary?:boolean};

const results={
  'three-winners':'三家都胡了，本局结束。',
  'wall-exhausted':'牌摸完了，本局流局。',
  won:'本局结束。',
};
export function settlementCue(reason:keyof typeof results):Cue{
  return {label:'结算',summary:true,clip:reason,text:results[reason]};
}

// One uninterrupted public call at a time. Never replay missed events on resume.
export function mahjongVoice(display:(line?:TableLine)=>void,failed:(cue:Cue)=>void){
  const queue:Cue[]=[];
  let playing=false;
  let cleanup=()=>{};
  function stop(){
    queue.length=0;
    playing=false;
    cleanup();cleanup=()=>{};
    display();
  }
  function play(){
    if(playing || !queue.length)return;
    if(document.hidden){stop();return;}
    const cue=queue.shift()!;
    playing=true;
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    let release=()=>{};
    const clear=()=>{
      live=false;clearTimeout(timer);release();
    };
    cleanup=clear;
    function finish(error=false){
      if(!live)return;
      clear();cleanup=()=>{};playing=false;display();
      // A missing final tile call must not discard a queued settlement.
      if(error && !queue.some(next=>next.summary)){queue.length=0;failed(cue);return;}
      play();
    }
    function clip(voice:TableVoice|null|undefined=cue.voice){
      if(!live)return;
      clearTimeout(timer);
      try{
        const base=voice?'/mahjong-calls/qwen/'+voice+'/':'/local-voices/';
        const audio=new Audio(withBasePath(base+'mahjong-'+cue.clip+'.wav'));
        audio.onplaying=()=>{if(live)display({...cue,audio});};
        audio.onended=()=>finish();
        const unavailable=()=>{
          if(!live)return;
          if(!voice){finish(true);return;}
          release();
          clip(null);
        };
        audio.onerror=unavailable;
        release=()=>{
          audio.onplaying=audio.onended=audio.onerror=null;
          if(!audio.ended)audio.pause();
        };
        timer=setTimeout(()=>finish(true),4500);
        void audio.play().catch(err=>{
          if(!live || !audio.onerror)return;
          if(err?.name==='NotSupportedError')unavailable();
          else finish(true);
        });
      }catch{finish(true);}
    }
    clip();
  }
  return {stop,say(cue:Cue){
    if(document.hidden)return;
    // Only a short burst of simultaneous claims can arrive before the voice ends.
    if(queue.length>=4)queue.shift();
    queue.push(cue);play();
  }};
}
