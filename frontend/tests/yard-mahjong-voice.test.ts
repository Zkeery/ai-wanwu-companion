import {afterEach,expect,it,vi} from 'vitest';
import {mahjongVoice,settlementCue,type Cue} from '@/lib/mahjong-voice';
import {callVoices,tableCast} from '@/lib/mahjong-cast';

const pung:Cue={label:'小缺',speaker:'xiaoq',text:'碰',clip:'pung'};
const win:Cue={label:'陶陶',speaker:'tao',text:'胡',clip:'hu'};
const end=settlementCue('three-winners');
class Sample {
  static all:Sample[]=[];
  ended=false;
  onplaying?:(()=>void);
  onended?:(()=>void);
  onerror?:(()=>void);
  pause=vi.fn();
  play=vi.fn(async()=>{});
  constructor(readonly src:string){Sample.all.push(this);}
  done(){this.ended=true;this.onended?.();}
}
function setup(){
  Sample.all=[];
  vi.stubGlobal('Audio',Sample);
  const display=vi.fn(),fail=vi.fn();
  return {display,fail,...mahjongVoice(display,fail)};
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it.each(callVoices)('plays the exact %s call voice for the same partner after reseating',voice=>{
  const s=setup();
  const profile=[{id:8,voice,style:'test'}];
  const first=tableCast(['me',8,'xiaoq','tao'],profile);
  const next=tableCast(['tao',9,8,'xiaoq'],profile);
  for(const cast of [first,next]){
    s.say({...pung,label:'同桌',speaker:8,voice:cast.get(8)});
    const audio=Sample.all.at(-1)!;
    expect(audio.src).toBe('/mahjong-calls/qwen/'+voice+'/mahjong-pung.wav');
    audio.onplaying?.();
    expect(s.display).toHaveBeenLastCalledWith(expect.objectContaining({speaker:8,voice,audio}));
    audio.done();
  }
  expect(s.fail).not.toHaveBeenCalled();
});
it('starts a speaker on playing, finishes a claim before the next call and drops stopped callbacks',()=>{
  const s=setup();
  s.say(pung);s.say(win);
  expect(Sample.all).toHaveLength(1);
  const first=Sample.all[0];
  expect(s.display).not.toHaveBeenCalled();
  first.onplaying?.();
  expect(s.display).toHaveBeenLastCalledWith({...pung,audio:first});
  first.done();
  expect(first.pause).not.toHaveBeenCalled();
  const second=Sample.all[1];
  expect(second.src).toContain('mahjong-hu.wav');
  const late=second.onplaying;
  s.say(pung);s.stop();late?.();second.done();
  expect(second.pause).toHaveBeenCalledTimes(1);
  expect(s.display).toHaveBeenLastCalledWith();
  expect(Sample.all).toHaveLength(2);
});
it('reports failure and allows replay, never announces events in the background',()=>{
  const s=setup();
  s.say(pung);Sample.all[0].onerror?.();
  expect(s.fail).toHaveBeenCalledWith(pung);
  s.say(pung);Sample.all[1].done();
  vi.spyOn(document,'hidden','get').mockReturnValue(true);
  s.say(win);
  expect(Sample.all).toHaveLength(2);
});
it('queues the local result after the win without relying on browser speech and stops on exit',()=>{
  const s=setup();
  vi.stubGlobal('speechSynthesis',undefined);
  s.say(win);s.say(end);
  expect(Sample.all).toHaveLength(1);
  Sample.all[0].done();
  expect(Sample.all[1].src).toBe('/local-voices/mahjong-three-winners.wav');
  Sample.all[1].onplaying?.();
  expect(s.display).toHaveBeenLastCalledWith({...end,audio:Sample.all[1]});
  s.stop();
  expect(Sample.all[1].pause).toHaveBeenCalledOnce();
});
it('still plays the settlement when the last call fails and can retry a blocked result',()=>{
  const s=setup();
  s.say(win);s.say(end);
  Sample.all[0].onerror?.();
  expect(Sample.all[1].src).toContain('mahjong-three-winners.wav');
  Sample.all[1].onerror?.();
  expect(s.fail).toHaveBeenCalledExactlyOnceWith(end);
  s.say(end);
  expect(Sample.all[2].src).toBe(Sample.all[1].src);
  Sample.all[2].done();
  expect(Sample.all).toHaveLength(3);
});

it('queues the same face in distinct voices and falls back just once for a missing sample',()=>{
  const s=setup();
  s.say({...pung,voice:'Ethan'});
  s.say({...pung,speaker:'tao',voice:'Cherry'});
  const first=Sample.all[0];
  expect(first.src).toContain('/mahjong-calls/qwen/Ethan/mahjong-pung.wav');
  first.done();
  const second=Sample.all[1];
  expect(second.src).toContain('/mahjong-calls/qwen/Cherry/mahjong-pung.wav');
  second.onerror?.();
  const fallback=Sample.all[2];
  expect(fallback.src).toContain('/local-voices/mahjong-pung.wav');
  fallback.onplaying?.();
  expect(s.display).toHaveBeenCalledWith(expect.objectContaining({speaker:'tao',audio:fallback}));
  fallback.onerror?.();
  expect(s.fail).toHaveBeenCalledOnce();
  expect(Sample.all).toHaveLength(3);
});
