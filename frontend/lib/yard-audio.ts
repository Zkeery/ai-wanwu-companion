import {articulationReader} from './yard-viseme';
import {object} from './contracts';
import type {CallTarget} from './yard-call';

export type GroupPlayback={members:CallTarget[];onSpeaker:(id?:CallTarget)=>void};
const RATE=24000;

// The rendering clock may be ahead of the sound leaving the device. Reject
// uninitialised/stale timestamps and never block audio waiting for a frame.
export function audibleTime(context:AudioContext){
  const now=context.currentTime;
  const stamp=context.getOutputTimestamp?.();
  if(stamp?.contextTime && stamp.performanceTime){
    const age=(performance.now()-stamp.performanceTime)/1000;
    const heard=stamp.contextTime+age;
    if(age>=0 && age<.25 && heard<=now && now-heard<.5)return heard;
  }
  const latency=context.outputLatency;
  return latency>0 && latency<.5?Math.max(0,now-latency):now;
}

async function* frames(response:Response){
  if(!response.body)throw Error('missing audio stream');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let text='';
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      text+=decoder.decode(value,{stream:true});
      const lines=text.split('\n');
      text=lines.pop()!;
      if(text.length>1100000)throw Error('oversize frame');
      for(const line of lines)if(line.trim())yield object(JSON.parse(line));
    }
    if(text.trim())throw Error('truncated frame');
  }finally{
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

// Use the audio clock, not timers, to join a burst of PCM chunks without gaps.
// On interruption stop every scheduled source, and discard late frames until
// the server releases the turn. Hanging up aborts the underlying fetch too.
export async function playStream(context:AudioContext,response:Response,cut:AbortSignal,
  face?:(open:number,width:number)=>void,onStart?:(delayMs:number)=>void,group?:GroupPlayback){
  const pending=new Set<AudioBufferSourceNode>();
  // Source.onended can run before the device plays the last samples. Retain
  // the analysis tail independently until the output cursor passes it.
  const packets:{at:number;samples:Float32Array;speaker?:CallTarget}[]=[];
  let next=0,animation=0,started=false,complete=false,skipped=false,final=false,total=0;
  let audible:CallTarget|undefined,scheduled:CallTarget|undefined;
  const heard=new Set<CallTarget>();
  // A stable, subtle stereo position per companion; never pitch-shift Serena.
  const positions=new Map<CallTarget,StereoPannerNode>();
  function output(speaker?:CallTarget){
    if(!group || speaker===undefined || !context.createStereoPanner)return context.destination;
    let channel=positions.get(speaker);
    if(!channel){
      channel=context.createStereoPanner();
      channel.pan.value=(group.members.indexOf(speaker)/(group.members.length-1)-.5)*.54;
      channel.connect(context.destination);
      positions.set(speaker,channel);
    }
    return channel;
  }
  function highlight(id?:CallTarget){
    if(id===audible)return;
    audible=id;
    group?.onSpeaker(id);
  }
  let drain:(()=>void)|undefined;
  function stop(){
    cancelAnimationFrame(animation);
    for(const source of pending.keys()){
      source.onended=null;
      source.stop();
      source.disconnect();
    }
    pending.clear();
    for(const channel of positions.values())channel.disconnect();
    positions.clear();
    packets.length=0;
    highlight();
    face?.(0,0);
    drain?.();
  }
  const readMouth=articulationReader(),speechWindow=new Float32Array(768);
  let cursor=0;
  function draw(){
    if(cut.aborted || !face)return;
    // Read across packet boundaries on the same clock as source.start().
    // A short look-ahead lets the lips begin shaping the next sound.
    speechWindow.fill(0);
    cursor=Math.max(cursor,audibleTime(context));
    const anchor=cursor-0.010;
    while(packets.length && packets[0].at+packets[0].samples.length/RATE<=anchor)packets.shift();
    if(group){
      const packet=packets[0];
      highlight(packet && cursor>=packet.at?packet.speaker:undefined);
    }
    for(const {at,samples} of packets){
      const start=Math.round((at-anchor)*RATE);
      if(start>=speechWindow.length)break;
      if(start+samples.length<=0)continue;
      speechWindow.set(samples.subarray(Math.max(0,-start),speechWindow.length-start),Math.max(0,start));
    }
    face(...readMouth(speechWindow,cursor));
    animation=requestAnimationFrame(draw);
  }
  cut.addEventListener('abort',stop,{once:true});
  try{
    for await(const part of frames(response)){
      if(part.done===true){complete=true;skipped=part.skipped===true;final=part.final===true;break;}
      if(typeof part.pcm!=='string' || !part.pcm)throw Error('stream failed');
      if(cut.aborted)continue;
      const speaker=group?.members.find(id=>id===part.speaker);
      if(group && (speaker===undefined || (scheduled!==speaker && heard.has(speaker))))throw Error('unexpected speaker');
      const raw=atob(part.pcm);
      total+=raw.length;
      if(raw.length%2 || total>RATE*60 || context.state!=='running')throw Error('invalid audio');
      const buffer=context.createBuffer(1,raw.length/2,RATE);
      const samples=buffer.getChannelData(0);
      for(let i=0;i<samples.length;i++){
        const value=raw.charCodeAt(i*2) | raw.charCodeAt(i*2+1)<<8;
        samples[i]=(value>=32768?value-65536:value)/32768;
      }
      const first=started?0:samples.findIndex(x=>Math.abs(x)>.003);
      if(first<0)continue;
      const source=context.createBufferSource();
      source.buffer=buffer;
      source.connect(output(speaker));
      // Skip only the first packet's near-silent lead. Keep a 16 ms margin
      // before even very quiet consonants and preserve every subsequent pause.
      const onset=started?0:samples.findIndex(x=>Math.abs(x)>.0005);
      const skip=Math.max(0,onset-Math.round(.016*RATE));
      if(speaker!==undefined && scheduled!==speaker){
        if(started)next+=.18;
        scheduled=speaker;
        heard.add(speaker);
      }
      const at=Math.max(context.currentTime+(started?0:.030),next);
      next=at+buffer.duration-skip/RATE;
      pending.add(source);
      if(face)packets.push({at,speaker,samples:samples.subarray(skip)});
      source.onended=()=>{
        pending.delete(source);source.disconnect();
        if(!pending.size)drain?.();
      };
      source.start(at,skip/RATE);
      if(!started){
        started=true;
        onStart?.(1000*(Math.max(0,at-context.currentTime)+(first-skip)/RATE));
        draw();
      }
    }
    if(!complete || (!started && !cut.aborted && !skipped))throw Error('empty audio');
    if(pending.size)await new Promise<void>((resolve,reject)=>{
      const timer=window.setTimeout(()=>reject(Error('audio stalled')),Math.max(0,next-context.currentTime)*1000+2000);
      drain=()=>{clearTimeout(timer);resolve();};
    });
    if(face && started && !cut.aborted){
      const tail=Math.min(.5,next-audibleTime(context));
      if(tail>.005)await new Promise<void>(resolve=>{
        const timer=window.setTimeout(resolve,tail*1000);
        drain=()=>{clearTimeout(timer);resolve();};
      });
    }
    return {final,started,skipped};
  }finally{
    cut.removeEventListener('abort',stop);
    stop();
  }
}
