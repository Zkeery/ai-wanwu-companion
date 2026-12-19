import {readFileSync,readdirSync} from 'node:fs';
import {expect,it,vi,afterEach} from 'vitest';
import {callVoices,recordedVoices,tableCast,tableProfiles} from '@/lib/mahjong-cast';
import {clearToken,setToken} from '@/lib/auth';
import {publicCall,type Seat} from '@/lib/yard-mahjong';
import {HOME_MAHJONG_GAME_TILES} from '@/lib/living-home-mahjong-game';

afterEach(()=>{clearToken();vi.unstubAllGlobals();});

it('casts by identity, avoids collisions, and does not use unrelated voice settings',()=>{
  const seats:Seat[]=['me','xiaoq','tao',7];
  const expected=new Map([['xiaoq','Ethan'],['tao','Cherry'],['me','Kai']]);
  const result=tableCast(seats);
  for(const [id,style] of expected)expect(result.get(id as Seat)).toBe(style);
  expect(result.get(7)).toBe('Serena');
  for(const row of [seats, ['tao','xiaoq',-1,-2] as Seat[],[7,11,88,9]]){
    const profiles=[{id:7,voice:'Kai',style:''},{id:11,voice:'Moon',style:''}];
    const voices=tableCast(row,profiles);
    expect(voices).toEqual(tableCast([...row].reverse(),profiles));
    expect(new Set(voices.values()).size).toBe(4);
    if(row.includes(7))expect(voices.get(7)).toBe('Kai');
  }
});

it('reads only the local cast, without starting a call or sending a hand',async()=>{
  setToken('test');
  const voices=[{id:'xiaoq',voice:'Ethan',style:'温暖'},{id:7,voice:'Serena',style:'温柔'}];
  const fetch=vi.fn(async()=>Response.json({voices}));
  vi.stubGlobal('fetch',fetch);
  const {signal}=new AbortController();
  expect(await tableProfiles(['me','xiaoq',-1,7],signal)).toEqual(voices);
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/characters/xiaoq/yard-group-call/cast/voices',
    expect.objectContaining({method:'POST',body:'{"members":["xiaoq",7]}'}));
});

it('uses the exact group voice even if a saved voice displaced a fixed friend',()=>{
  for(const voice of recordedVoices){
    const cast=tableCast(['me',1,'xiaoq','tao'],[{id:1,voice,style:'unused'}]);
    expect(cast.get(1)).toBe(voice);
    expect(new Set(cast.values()).size).toBe(4);
  }
  const cast=tableCast(['me',1,'xiaoq','tao'],[
    {id:1,voice:'Ethan',style:'a'},{id:'xiaoq',voice:'Ryan',style:'b'},{id:'tao',voice:'Momo',style:'c'}
  ]);
  expect(cast.get(1)).toBe('Ethan');
  expect(cast.get('xiaoq')).toBe('Ryan');
  expect(cast.get('tao')).toBe('Momo');
  expect(new Set(cast.values()).size).toBe(4);
  expect(tableCast([1],[{id:1,voice:'../escape',style:'x'}]).get(1)).toBe('Serena');
});

it('looks up solo voices only for eligible contacts when watching four partners',async()=>{
  setToken('test');
  const fetch=vi.fn(async(url:string)=>{
    const id=Number(url.split('/')[4]);
    return Response.json({voices:[{id,voice:id===1?'Moon':'Katerina',style:'tone'}]});
  });
  vi.stubGlobal('fetch',fetch);
  const rows=await tableProfiles(['xiaoq',1,'tao',2],new AbortController().signal);
  expect(rows.map(r=>r.voice)).toEqual(['Moon','Katerina']);
  expect(fetch.mock.calls.map(c=>c[0])).toEqual([1,2].map(id=>'/api/v1/characters/'+id+'/yard-call/cast/voices'));
});

it('ships a distinct local recording per style for every playable public call',()=>{
  const root='public/mahjong-calls/qwen/';
  expect(new Set(callVoices).size).toBe(10);
  expect(recordedVoices).toEqual(callVoices);
  expect(readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name).sort())
    .toEqual([...recordedVoices].sort());
  const clips=HOME_MAHJONG_GAME_TILES.map(tile=>publicCall({kind:'discard',id:4,tile,actorId:1,text:tile}));
  const all=[...clips,'hu','self-draw','pung','kong','chow','rob-kong-win','kong-draw-win'];
  expect(new Set(all).size).toBe(41);
  expect(all).not.toContain(undefined);
  for(const voice of recordedVoices){
    expect(readdirSync(root+voice).filter(f=>f.endsWith('.wav')).sort()).toEqual(all.map(c=>'mahjong-'+c+'.wav').sort());
  }
  for(const clip of all){
    const recordings=recordedVoices.map(voice=>{
      const wav=readFileSync(root+voice+'/mahjong-'+clip+'.wav');
      expect(wav.toString('ascii',0,4)).toBe('RIFF');
      expect(wav.toString('ascii',8,12)).toBe('WAVE');
      expect(wav.readUInt16LE(20)).toBe(1);
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(24000);
      expect(wav.readUInt16LE(34)).toBe(16);
      expect(wav.readUInt32LE(40)).toBe(wav.length-44);
      expect(wav.length).toBeGreaterThan(8000);
      return wav.toString('base64');
    });
    expect(new Set(recordings).size).toBe(recordedVoices.length);
  }
});
