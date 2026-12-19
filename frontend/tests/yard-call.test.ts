import {playStream} from '@/lib/yard-audio';
import {expect,it,vi,afterEach} from 'vitest';
import {yardCall,utterances,readVoices} from '@/lib/yard-call';
import {setToken,clearToken} from '@/lib/auth';

afterEach(()=>{vi.unstubAllGlobals();clearToken();vi.restoreAllMocks();});
it.each(['group','normal','continuation','skipped','mute','last','draft','discard'])('listens during the wait and interrupts playback: %s',async mode=>{
  const track={enabled:true,stop:vi.fn(),addEventListener:vi.fn()};
  const source={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const previous=Object.getOwnPropertyDescriptor(navigator,'mediaDevices');
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:vi.fn(async()=>source)}});
  const node={connect:vi.fn(),disconnect:vi.fn(),onaudioprocess:null as ((e:unknown)=>void)|null};
  const speaker=mockOutput();
  vi.stubGlobal('AudioContext',class extends speaker.Context{
    sampleRate=16000;
    async resume(){}
    async close(){}
    createScriptProcessor(){return node;}
    createMediaStreamSource(){return {connect:vi.fn()};}
  });
  const requests:string[]=[];
  const drafts:Blob[]=[];
  let freeListener:(()=>void)|undefined;
  const continued:string[]=[];
  const interrupts:string[]=[];
  let release:(()=>void)|undefined;
  const waits=vi.fn(),assigned=vi.fn();
  const voices=[{id:5,voice:'Serena',style:'温柔细腻'}];
  const cast=mode==='group'?[...voices,{id:'tao',voice:'Cherry',style:'明快亲切'}]:voices;
  vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
    if(url.endsWith('/listen')){
      drafts.push((init.body as FormData).get('recording') as Blob);
      if((mode==='draft'||mode==='discard') && drafts.length===1){
        await new Promise<void>(resolve=>{freeListener=resolve;});
      }
      return Response.json({received:true});
    }
    if(url.includes('/interrupt/')){
      interrupts.push(url.split('/').at(-1)!);
      release?.();
      return Response.json({interrupted:true});
    }
    requests.push(url);
    if(mode==='group' && url.endsWith('start'))expect(JSON.parse(String(init.body))).toEqual({members:[5,'tao']});
    if(url.endsWith('start'))return Response.json({call:'a'.repeat(32),voices:cast});
    if(url.endsWith('/turn'))continued.push(String((init.body as FormData).get('continuation')));
    if(url.endsWith('/turn')){
      expect((init.body as FormData).get('sequence')).toBe(String(continued.length));
      if(mode==='skipped' && continued.length===1){
        await new Promise<void>(resolve=>{release=resolve;});
        return new Response('{"done":true,"skipped":true}\n');
      }
    }
    if(mode==='group')return new Response('{"pcm":"ZAU=","speaker":"tao"}\n{"done":true}\n');
    return audioResponse(false,mode==='last');
  }));
  setToken('mock-call');
  const ended=vi.fn(),face=vi.fn();
  const call=yardCall(5,{place:'pond',done:false,invited:false,rain:false},
    vi.fn(),face,ended,waits,undefined,mode==='group'?{members:[5,'tao'],onSpeaker:vi.fn()}:undefined,assigned);
  try{
    await call.start();
    expect(assigned).toHaveBeenCalledExactlyOnceWith(cast);
    expect(requests[0]).toContain('/cast/start');
    function feed(count:number,v:number){
      for(let i=0;i<count;i++)node.onaudioprocess?.({inputBuffer:{getChannelData:()=>new Float32Array(160).fill(v)}});
    }
    feed(30,.15);feed(32,0);
    expect(requests).toHaveLength(1);
    expect(drafts).toHaveLength(1);
    if(mode==='draft'||mode==='discard'){
      feed(25,.15);feed(20,0);
      expect(drafts).toHaveLength(1);
      if(mode==='discard')call.mute(true);
      freeListener?.();
      await new Promise(resolve=>setTimeout(resolve,0));
      expect(drafts).toHaveLength(mode==='draft'?2:1);
      if(mode==='draft')expect(drafts[1].size).toBeGreaterThan(drafts[0].size);
      expect(requests).toHaveLength(1);
      return;
    }
    feed(18,0);
    expect(requests).toHaveLength(2);
    const extra=mode==='continuation' || mode==='skipped';
    if(extra || mode==='mute'){
      feed(30,.15);feed(100,0);
      expect(requests).toHaveLength(2);
      if(mode==='mute')call.mute(true);
      await vi.waitFor(()=>expect(continued).toHaveLength(1));
      await new Promise(resolve=>setTimeout(resolve,0));
      expect(interrupts).toEqual(['1']);
      expect(waits).not.toHaveBeenCalled();
      if(extra){
        expect(speaker.start).not.toHaveBeenCalled();
        feed(2,0);
        expect(continued).toEqual(['null',mode==='skipped'?'null':'true']);
      }else{
        call.mute(false);
        expect(speaker.start).not.toHaveBeenCalled();
        expect(continued).toHaveLength(1);
        return;
      }
    }
    await vi.waitFor(()=>expect(speaker.start).toHaveBeenCalledOnce());
    expect(waits).toHaveBeenCalledOnce();
    expect(waits.mock.calls[0][0]).toBeGreaterThanOrEqual(30);
    feed(7,.15);feed(10,0);
    expect(speaker.stop).not.toHaveBeenCalled();
    feed(17,.15);expect(speaker.stop).toHaveBeenCalledOnce();
    expect(interrupts).toEqual(extra?['1','2']:['1']);
    expect(face).toHaveBeenLastCalledWith(0,0);
    if(mode==='last'){
      await vi.waitFor(()=>expect(node.onaudioprocess).toBeNull());
      expect(ended).toHaveBeenCalledOnce();
      expect(continued).toHaveLength(1);
      return;
    }
    call.mute(true);expect(track.enabled).toBe(false);
    feed(20,.12);feed(80,0);
    expect(requests).toHaveLength(extra?3:2);
    call.mute(false);call.finish();call.finish();
    expect(node.onaudioprocess).toBeNull();
    expect(ended).toHaveBeenCalledOnce();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(requests.map(s=>s.split('/').at(-1))).toEqual(extra?
      ['start','turn','turn','end']:['start','turn','end']);
    expect(requests.every(url=>url.includes(mode==='group'?'/yard-group-call/':'/yard-call/'))).toBe(true);
  }finally{
    call.finish();
    if(previous)Object.defineProperty(navigator,'mediaDevices',previous);
    else Reflect.deleteProperty(navigator,'mediaDevices');
  }
});

it('does not claim the call if microphone access is denied',async()=>{
  const previous=Object.getOwnPropertyDescriptor(navigator,'mediaDevices');
  const fetch=vi.fn(),closed=vi.fn(),ended=vi.fn();
  vi.stubGlobal('fetch',fetch);
  vi.stubGlobal('AudioContext',class{state='running';async resume(){} async close(){closed();}});
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:vi.fn().mockRejectedValue(Error())}});
  try{
    setToken('fixture');
    const call=yardCall(1,{place:'pond',done:false,invited:false,rain:false},
      vi.fn(),vi.fn(),ended);
    await call.start();
    expect(ended).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  }finally{
    if(previous)Object.defineProperty(navigator,'mediaDevices',previous);
    else Reflect.deleteProperty(navigator,'mediaDevices');
  }
});

function audioResponse(silent=false,final=false){
  return new Response(JSON.stringify({pcm:silent?'AAA=':'ZAU='})+'\n'+JSON.stringify({done:true,final})+'\n');
}

function mockOutput(){
  const start=vi.fn(),stop=vi.fn(),close=vi.fn(),connect=vi.fn();
  const source={start,stop,connect,disconnect:vi.fn(),onended:null as null|(()=>void)};
  class Context{
    state='running';
    currentTime=0;
    destination={};
    async close(){close();}
    async resume(){}
    createBuffer(_:number,n:number,rate:number){
      return {duration:n/rate,getChannelData:()=>new Float32Array(n)};
    }
    createBufferSource(){return {...source};}
  }
  return {Context,start,stop,source,close};
}

it('ignores silent samples and never reports them as first sound',async()=>{
  const speaker=mockOutput(),wait=vi.fn();
  await expect(playStream(new speaker.Context() as unknown as AudioContext,audioResponse(true),
    new AbortController().signal,undefined,wait)).rejects.toThrow();
  expect(wait).not.toHaveBeenCalled();
  expect(speaker.start).not.toHaveBeenCalled();
});

it('plays a split frame before EOF, cancels scheduled audio and ignores late frames',async()=>{
  const speaker=mockOutput();
  const cut=new AbortController();
  const stream=new TransformStream<string,Uint8Array>({
    transform(text,c){c.enqueue(new TextEncoder().encode(text));}
  });
  const writer=stream.writable.getWriter();
  const result=playStream(new speaker.Context() as unknown as AudioContext,new Response(stream.readable),cut.signal);
  await writer.write('{"pc');
  await writer.write('m":"ZAU="}\n{"pcm":"ZAU="}\n');
  await vi.waitFor(()=>expect(speaker.start).toHaveBeenCalledTimes(2));
  expect(speaker.start.mock.calls[1][0]).toBeGreaterThan(speaker.start.mock.calls[0][0]);
  cut.abort();
  expect(speaker.stop).toHaveBeenCalledTimes(2);
  await writer.write('{"pcm":"ZAU="}\n{"done":true}\n');
  expect((await result).started).toBe(true);
  expect(speaker.start).toHaveBeenCalledTimes(2);
});

it.each(['{"pcm":"ZAU="}\n','{"pcm":"YQ=="}\n','{"error":"failed"}\n'])('cleans up an invalid stream %s',async text=>{
  const speaker=mockOutput();
  await expect(playStream(new speaker.Context() as unknown as AudioContext,new Response(text),
    new AbortController().signal)).rejects.toThrow();
  expect(speaker.stop.mock.calls.length).toBe(speaker.start.mock.calls.length);
});

it('overlaps local recognition with the pause without sending a partial sentence',()=>{
  const drafts:Blob[]=[],confirmed:Blob[]=[];
  const v=utterances(16000,vi.fn(),b=>confirmed.push(b),()=>false,()=>false,b=>drafts.push(b));
  const feed=(ms:number,x=0)=>{for(let i=0;i<ms;i+=10)v.push(new Float32Array(160).fill(x));};
  feed(500,.12);feed(160);
  expect(drafts).toHaveLength(1);
  feed(200);feed(300,.15);feed(470);
  expect(confirmed).toHaveLength(0);
  expect(drafts).toHaveLength(2);
  feed(10);
  expect(confirmed).toEqual([drafts[1]]);
  expect(confirmed[0].size).toBeGreaterThan(drafts[0].size);
  feed(500,.1);feed(200);v.reset();feed(800);
  expect(confirmed).toHaveLength(1);
});

it('recognizes an interruption locally while the previous turn drains, without an overlapping send',()=>{
  let draining=true;
  const prepare=vi.fn(),send=vi.fn();
  const v=utterances(16000,vi.fn(),send,()=>false,()=>draining,prepare);
  const feed=(ms:number,x=0)=>{for(let i=0;i<ms;i+=10)v.push(new Float32Array(160).fill(x));};
  feed(410,.1);feed(770);
  expect(prepare).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  draining=false;feed(10);
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0]).toBe(prepare.mock.calls[0][0]);
});

it('shortens leading silence only, keeping soft onset, the audio clock and the next pause',async()=>{
  const speaker=mockOutput(),cut=new AbortController(),wait=vi.fn();
  const samples=new Int16Array(4800);
  samples[2400]=32; // A soft onset at 100 ms, below the first-sound threshold.
  samples[2640]=220;
  const pcm=btoa(String.fromCharCode(...new Uint8Array(samples.buffer)));
  const response=new Response([JSON.stringify({pcm}),JSON.stringify({pcm}),'{"done":true}',''].join('\n'));
  const result=playStream(new speaker.Context() as unknown as AudioContext,response,cut.signal,undefined,wait);
  await vi.waitFor(()=>expect(speaker.start).toHaveBeenCalledTimes(2));
  expect(speaker.start.mock.calls[0][1]).toBeCloseTo(.084);
  expect(speaker.start.mock.calls[1][1]).toBe(0);
  expect(speaker.start.mock.calls[1][0]).toBeCloseTo(.03+.2-.084);
  expect(wait).toHaveBeenCalledOnce();
  expect(wait.mock.calls[0][0]).toBeCloseTo(56);
  cut.abort();
  await result;
});

it('distinguishes silent, rounded, wide and open acoustic envelopes at matched level',async()=>{
  const {articulationReader}=await import('@/lib/yard-viseme');
  const read=articulationReader();
  const vowel=(f1:number,f2:number)=>read(Float32Array.from({length:768},(_,i)=>
    .11*Math.sin(i*f1*Math.PI/12000)+.05*Math.sin(i*f2*Math.PI/12000)));
  const u=vowel(350,850),i=vowel(350,2450),a=vowel(850,1450);
  expect(read(new Float32Array(768))[0]).toBe(0);
  expect(u[1]).toBeLessThan(i[1]-.2);
  expect(a[0]).toBeGreaterThan(i[0]+.15);
});

it('tracks the audible device clock and rejects stale or implausible output times',async()=>{
  const {audibleTime}=await import('@/lib/yard-audio');
  const now=vi.spyOn(performance,'now').mockReturnValue(5000);
  try{
    const ctx={currentTime:3,outputLatency:.08,getOutputTimestamp:()=>({contextTime:2.88,performanceTime:4990})};
    expect(audibleTime(ctx as AudioContext)).toBeCloseTo(2.89);
    ctx.getOutputTimestamp=()=>({contextTime:1,performanceTime:4000});
    expect(audibleTime(ctx as AudioContext)).toBeCloseTo(2.92);
    ctx.outputLatency=Infinity;
    expect(audibleTime(ctx as AudioContext)).toBe(3);
  }finally{now.mockRestore();}
});

it('reads across ended packets at device time and clears the face on interruption',async()=>{
  const output=mockOutput(),ctx=Object.assign(new output.Context(),{outputLatency:.08});
  const cut=new AbortController(),face=vi.fn();
  const source=ctx.createBufferSource();
  const sources:(typeof source)[]=[];
  ctx.createBufferSource=()=>{const s={...source};sources.push(s);return s;};
  let draw=()=>{};
  vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{draw=fn;return 1;});
  const pcm=btoa(String.fromCharCode(...new Uint8Array(Int16Array.from({length:480},(_,i)=>4000*Math.sin(i*Math.PI/16)).buffer)));
  const stream=new Response((JSON.stringify({pcm})+'\n').repeat(2)+'{"done":true}\n');
  const result=playStream(ctx as unknown as AudioContext,stream,cut.signal,face);
  await vi.waitFor(()=>expect(sources).toHaveLength(2));
  expect(face.mock.lastCall?.[0]).toBe(0);
  ctx.currentTime=.13;
  sources.forEach(s=>s.onended?.());
  draw();
  expect(face.mock.lastCall?.[0]).toBeGreaterThan(0);
  cut.abort();await result;
  expect(face).toHaveBeenLastCalledWith(0,0);
});

it('switches faces on the device clock, leaves a pause and drops every queued speaker when interrupted',async()=>{
  const output=mockOutput(),ctx=Object.assign(new output.Context(),{outputLatency:.08});
  const channels:{pan:{value:number};connect:()=>void;disconnect:()=>void}[]=[];
  Object.assign(ctx,{createStereoPanner:()=>{
    const channel={pan:{value:0},connect:vi.fn(),disconnect:vi.fn()};
    channels.push(channel);
    return channel;
  }});
  const cut=new AbortController(),face=vi.fn(),onSpeaker=vi.fn();
  let draw=()=>{};
  vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{draw=fn;return 1;});
  const pcm=btoa('ZA'.repeat(2400));
  const stream=new Response([7,'xiaoq','tao'].map(speaker=>JSON.stringify({pcm,speaker})+'\n').join('')+'{"done":true}\n');
  const result=playStream(ctx as unknown as AudioContext,stream,cut.signal,face,undefined,
    {members:['xiaoq',7,'tao'],onSpeaker});
  await vi.waitFor(()=>expect(output.start).toHaveBeenCalledTimes(3));
  expect(onSpeaker).not.toHaveBeenCalled();
  ctx.currentTime=.13;draw();
  expect(onSpeaker).toHaveBeenLastCalledWith(7);
  ctx.currentTime=.26;draw();
  expect(onSpeaker).toHaveBeenLastCalledWith(undefined);
  ctx.currentTime=.42;draw();
  expect(onSpeaker).toHaveBeenLastCalledWith('xiaoq');
  cut.abort();await result;
  expect(output.stop).toHaveBeenCalledTimes(3);
  expect(channels.map(c=>c.pan.value)).toEqual([0,-.27,.27]);
  for(const channel of channels)expect(channel.disconnect).toHaveBeenCalledOnce();
  expect(onSpeaker).toHaveBeenLastCalledWith(undefined);
  expect(onSpeaker).not.toHaveBeenCalledWith('tao');
  expect(face).toHaveBeenLastCalledWith(0,0);
});

it('rejects an unknown group speaker before any playback',async()=>{
  const output=mockOutput();
  const stream=new Response('{"pcm":"ZAU=","speaker":4}\n{"done":true}\n');
  await expect(playStream(new output.Context() as unknown as AudioContext,stream,new AbortController().signal,
    vi.fn(),undefined,{members:[1,2],onSpeaker:vi.fn()})).rejects.toThrow('unexpected speaker');
  expect(output.start).not.toHaveBeenCalled();
});

it('rejects missing, duplicated or out-of-order voice assignments',()=>{
  const first={id:5,voice:'Serena',style:'温柔细腻'};
  const second={id:'tao',voice:'Cherry',style:'明快亲切'};
  expect(()=>readVoices([first],[5,'tao'])).toThrow();
  expect(()=>readVoices([first,{...second,voice:first.voice}],[5,'tao'])).toThrow();
  expect(()=>readVoices([second,first],[5,'tao'])).toThrow();
});
