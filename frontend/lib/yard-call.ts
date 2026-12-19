import {playStream,type GroupPlayback} from './yard-audio';
import { ApiError, checkResponse, request } from './api';
import { AUTH_CHANGED, authHeaders, getToken } from './auth';
import { appFetch } from './base-path';
import { object } from './contracts';
import type { GardenMoment } from './stream';

// Keep a short lead-in so the onset used to interrupt speech isn't clipped.
export function utterances(rate:number, onset:()=>void, complete:(clip:Blob,lastSound:number)=>void,
  playing=()=>false, waiting=()=>false, prepare?:(clip:Blob)=>void) {
  let lead:Float32Array[]=[], frames:Float32Array[]=[];
  let voiced=0, silence=0, samples=0, lastSound=0;
  let draft:Blob|undefined;
  function reset(){lead=[];frames=[];voiced=silence=samples=0;draft=undefined;}
  function push(part:Float32Array){
    const rms=Math.sqrt(part.reduce((n,v)=>n+v*v,0)/part.length);
    const sound=rms>.021;
    if(!frames.length){
      lead.push(part);
      if(lead.length>Math.ceil(rate*.24/part.length))lead.shift();
      voiced=sound?voiced+part.length:0;
      // Don't cut off a response on a click or a short speaker transient.
      if(voiced<rate*(playing() || waiting() ? .16 : .07))return;
      frames=lead;lead=[];
      onset();
    }else{
      // While a request is in flight keep one local continuation, not a queue
      // of requests or seconds of trailing silence.
      if(waiting() && (samples>=rate*18 || (!sound && silence>=rate*.48)))return;
      frames.push(part);
      if(sound)voiced+=part.length;
    }
    samples+=part.length;
    if(sound){draft=undefined;lastSound=performance.now();}
    silence=sound?0:silence+part.length;
    // Start local recognition during the pause, but keep the full decision
    // window. A resumed sentence invalidates the candidate immediately.
    if(prepare && !draft && voiced>=rate*.16 && silence>=rate*.12 && silence<rate*.48){
      draft=wav(frames,rate);
      prepare(draft);
    }
    if(waiting() || (silence<rate*.48 && samples<rate*18))return;
    const clip=voiced>=rate*.16?(draft??wav(frames,rate)):null;
    reset();
    if(clip)complete(clip,lastSound);
  }
  return {push,reset,pendingDraft:()=>draft,hasSpeech:()=>frames.length>0 && voiced>=rate*.16};
}

function wav(frames:Float32Array[],rate:number){
  const length=frames.reduce((n,frame)=>n+frame.length,0)*2;
  const view=new DataView(new ArrayBuffer(length+44));
  function label(at:number,key:string){for(let i=0;i<key.length;i++)view.setUint8(at+i,key.charCodeAt(i));}
  label(0,'RIFF');view.setUint32(4,length+36,true);label(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,2*rate,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  label(36,'data');view.setUint32(40,length,true);
  let offset=44;
  for(const part of frames)for(const v of part){
    view.setInt16(offset,Math.round(Math.max(-1,Math.min(1,v))*32767),true);offset+=2;
  }
  return new Blob([view.buffer],{type:'audio/wav'});
}

// Approximate mouth shape, gated by the actual speech waveform.
export function articulation(char:string,phase:number){
  if(!char || /[，。！？、…\s,.!?]/.test(char))return [0,.82];
  if(phase<.22 && /[不把没吗慢别陪爸妈朋每明]/.test(char))return [0,1];
  const round=/[我说雨鱼湖不水过坐多风书哦屋]/.test(char);
  const wide=/[你一的里去一起池边听见是]/.test(char);
  return [Math.sin(Math.PI*phase)*(wide?.54:1),round?.6:wide?1.12:.92];
}

export type SceneFriend=import('./garden-walk').Walker|'coffee';
export type CallTarget=number|SceneFriend;
export type CallMoment=GardenMoment & {
  mahjong?:'walking'|'playing'|'watching'|'ended';
  focus?:'desk'|'overview';
  desk?:0|1|2;
  team?:'waiting'|'mine'|'theirs'|'together'|'other';
};
export function callPath(id:CallTarget,group=false){
  return '/characters/'+id+(group?'/yard-group-call':'/yard-call')+'/cast';
}

export type CallVoice={id:CallTarget;voice:string;style:string};
export function readVoices(data:unknown,ids:CallTarget[]):CallVoice[]{
  if(!Array.isArray(data) || data.length!==ids.length)throw Error('missing voices');
  const rows=data.map((item,i)=>{
    const {id,voice,style}=object(item);
    if(id!==ids[i] || typeof voice!=='string' || !voice || typeof style!=='string' || !style)
      throw Error('invalid voice');
    return {id:ids[i],voice,style};
  });
  if(new Set(rows.map(r=>r.voice)).size!==ids.length)throw Error('duplicate voice');
  return rows;
}

export type CallPhase='listening'|'thinking'|'speaking';
type Face=(open:number,width:number)=>void;

export function yardCall(id:CallTarget,moment:CallMoment|(()=>CallMoment),
  status:(text:string)=>void,face:Face,ended:(reason:string)=>void,onWait?:(ms:number)=>void,phase?:(value:CallPhase)=>void,
  group?:GroupPlayback,assigned?:(voices:CallVoice[])=>void){
  const endpoint=callPath(id,!!group);
  const auth=getToken(),controller=new AbortController();
  let stream:MediaStream|undefined,context:AudioContext|undefined,node:ScriptProcessorNode|undefined;
  let timer=0,call='',busy=false,muted=false,closed=false,final=false;
  let continuation=false,cutShort=false,answered=0,sequence=0,interrupted=0;
  let playback:AbortController|undefined;
  let detector:ReturnType<typeof utterances>|undefined;
  function finish(reason='通话已结束'){
    if(closed)return;
    closed=true;
    clearTimeout(timer);controller.abort();
    window.removeEventListener(AUTH_CHANGED,leave);
    window.removeEventListener('pagehide',leave);
    window.removeEventListener('storage',account);
    document.removeEventListener('visibilitychange',visibility);
    playback?.abort();
    detector?.reset();
    if(node){node.onaudioprocess=null;node.disconnect();}
    stream?.getTracks().forEach(t=>t.stop());
    void context?.close().catch(()=>{});
    if(call)void appFetch('/api/v1'+endpoint+'/'+call+'/end',{
      method:'POST',headers:authHeaders(auth),keepalive:true,redirect:'error',
    }).catch(()=>{});
    ended(reason);
  }
  function leave(){finish();}
  function account(){if(auth!==getToken())leave();}
  function visibility(){if(document.hidden)leave();}
  let preparing=false;
  async function prepare(clip:Blob){
    if(closed || preparing || muted || final || auth!==getToken())return;
    preparing=true;
    try{
      const body=new FormData();
      body.append('recording',clip,'speech.wav');
      await appFetch('/api/v1'+endpoint+'/'+call+'/listen',{method:'POST',body,
        headers:authHeaders(auth),cache:'no-store',signal:controller.signal,redirect:'error'});
    }catch{/* The confirmed turn can always recognize its own clip. */}
    finally{
      preparing=false;
      // A mid-sentence pause can keep the local recognizer busy. Only the
      // still-current draft can catch up; reset/send/mute clear it immediately.
      const latest=detector?.pendingDraft();
      if(latest && latest!==clip)void prepare(latest);
    }
  }
  async function send(clip:Blob,lastSound:number){
    if(!context || closed || busy || muted || final || auth!==getToken())return;
    busy=true;phase?.('thinking');status(answered>=2?'正在等最后一轮回复':'伙伴正在想，可以接着说');
    try{
      const body=new FormData();
      body.append('recording',clip,'speech.wav');
      body.append('sequence',String(++sequence));
      body.append('moment',JSON.stringify(typeof moment==='function'?moment():moment));
      if(group && cutShort)body.append('cut_short','true');
      if(continuation)body.append('continuation','true');
      const response=await appFetch('/api/v1'+endpoint+'/'+call+'/turn',{method:'POST',body,
        headers:authHeaders(),cache:'no-store',signal:controller.signal,redirect:'error'});
      await checkResponse(response,auth);
      if(closed || auth!==getToken())return;
      answered++;
      final=answered>=3;
      const current=new AbortController();
      playback=current;
      if(interrupted===sequence || (!final && detector?.hasSpeech()))current.abort();
      const result=await playStream(context,response,current.signal,face,delay=>{
        // Local numeric timings only. No speech, transcript or user identity.
        const duration=Math.max(0,performance.now()-lastSound+delay);
        try{
          onWait?.(duration);
          performance.measure('yard.voice.firstSound',{start:lastSound,duration});
        }catch{/* Timing support must not affect playback. */}
        phase?.('speaking');status(final?'最后一轮，插话会结束试跑':'正在说话，可以插话');
      },group);
      if(closed)return;
      cutShort=current.signal.aborted && result.started;
      playback=undefined;busy=false;phase?.('listening');
      if(result.skipped){
        answered--;final=false;continuation=false;
        if(!detector?.hasSpeech())status('在听');
        return;
      }
      final=final || result.final;
      continuation=current.signal.aborted && !result.started;
      if(final){finish('三轮试跑已结束');return;}
      if(!detector?.hasSpeech())status('在听');
    }catch(error){
      if(closed)return;
      const code=error instanceof ApiError?error.code:'';
      if(code==='no_speech'){
        busy=false;phase?.('listening');status('没听清，请再说一次');
      }else if(playback){
        finish('伙伴语音中断，已挂断。可以改用文字。');
      }else finish('这轮没有完成，已挂断。可以改用文字。');
    }
  }
  async function start(){
    try{
      if(!auth || !navigator.mediaDevices?.getUserMedia)throw Error();
      window.addEventListener(AUTH_CHANGED,leave);
      window.addEventListener('pagehide',leave);
      window.addEventListener('storage',account);
      document.addEventListener('visibilitychange',visibility);
      context=new AudioContext();
      await context.resume();
      if(closed)return;
      if(context.state!=='running')throw Error();
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
      if(closed){stream.getTracks().forEach(t=>t.stop());return;}
      stream.getTracks().forEach(t=>{t.enabled=!muted;t.addEventListener('ended',leave);});
      if(!stream.getAudioTracks().some(t=>t.readyState!=='ended'))throw Error();
      node=context.createScriptProcessor(1024,1,1);
      context.createMediaStreamSource(stream).connect(node);
      node.connect(context.destination);
      const starting=performance.now();
      const result=object(await request(endpoint+'/start',{method:'POST',signal:controller.signal,
        body:group?JSON.stringify({members:group.members}):undefined}));
      if(closed)return;
      if(typeof result.call!=='string' || !/^[a-f0-9]{32}$/.test(result.call))throw Error();
      call=result.call;
      if(assigned)assigned(readVoices(result.voices,group?.members??[id]));
      timer=window.setTimeout(()=>finish('已到 90 秒，通话结束'),90000-(performance.now()-starting));
      detector=utterances(context.sampleRate,()=>{
        if(playback){
          playback.abort();
        }
        if(final){finish('三轮试跑已结束');return;}
        // Interrupt even before the first chunk. A late signal must never
        // stop the next reply. If delivery fails we still discard old audio.
        if(busy && interrupted!==sequence){
          interrupted=sequence;
          void appFetch('/api/v1'+endpoint+'/'+call+'/interrupt/'+sequence,{
            method:'POST',headers:authHeaders(auth),signal:controller.signal,
            cache:'no-store',redirect:'error',
          }).catch(()=>{});
        }
        phase?.('listening');status('在听你说');
      },(clip,lastSound)=>void send(clip,lastSound),()=>!!playback,()=>busy,clip=>void prepare(clip));
      node.onaudioprocess=e=>{
        if(!closed && !muted && !(busy && !playback && answered>=2))detector?.push(e.inputBuffer.getChannelData(0).slice());
      };
      phase?.('listening');status('在听');
    }catch{finish('未能接通，请检查麦克风权限和试跑额度。');}
  }
  return {start,finish,mute(value:boolean){
    muted=value;detector?.reset();
    stream?.getAudioTracks().forEach(t=>{t.enabled=!value;});
  }};
}
