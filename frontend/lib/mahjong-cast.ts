import {request} from './api';
import {getToken} from './auth';
import {object} from './contracts';
import {callPath,readVoices,type CallTarget,type CallVoice} from './yard-call';
import type {Seat} from './yard-mahjong';

// Only these exact, locally recorded Qwen speaker IDs may become asset paths.
export const callVoices=['Serena','Ethan','Cherry','Kai','Moon','Momo','Seren','Ryan','Katerina','Vivian'] as const;
export type TableVoice=typeof callVoices[number];
// Every call voice ships with a complete local pack, checked in yard-mahjong-cast.test.ts.
export const recordedVoices:readonly TableVoice[]=callVoices;

export function tableCast(seats:readonly Seat[],profiles:CallVoice[]=[]){
  const result=new Map<Seat,TableVoice>();
  const free=new Set<TableVoice>(recordedVoices);
  function assign(id:Seat,voice:TableVoice){
    if(!seats.includes(id) || result.has(id) || !free.delete(voice))return;
    result.set(id,voice);
  }
  // The actual call lineup takes priority, including any collision alternate
  // for a built-in companion. Never map a returned ID to a similar timbre.
  for(const row of profiles){
    const voice=recordedVoices.find(v=>v===row.voice);
    if(voice && row.id!=='coffee')assign(row.id,voice);
  }
  assign('xiaoq','Ethan');
  assign('tao','Cherry');
  // No call profile exists for the human seat or offline stand-ins.
  assign('me','Kai');
  assign(-1,'Moon');
  assign(-2,'Ryan');
  const ids=seats.filter((id):id is number=>typeof id==='number').sort((a,b)=>a-b);
  for(const id of [...ids,'xiaoq','tao','me'] as const){
    const next=free.values().next().value;
    if(next)assign(id,next);
  }
  return result;
}

// Read only the existing local casting route. No microphone, speech
// generation or provider lookup when the table is in use.
export async function tableProfiles(seats:Seat[],signal:AbortSignal,individual=false){
  const account=getToken();
  const ids=seats.filter((id):id is Exclude<CallTarget,'coffee'>=>id!=='me' && (typeof id!=='number'||id>0));
  if(!account || !ids.some(id=>typeof id==='number') ||
    (process.env.NODE_ENV==='production' && process.env.NEXT_PUBLIC_YARD_TRIAL!=='true'))return [];
  async function lookup(members:typeof ids){
    const group=members.length>1;
    const result=object(await request(callPath(members[0],group)+'/voices',{
      signal,method:'POST',body:group?JSON.stringify({members}):undefined
    }));
    return signal.aborted || account!==getToken()?[]:readVoices(result.voices,members);
  }
  // A four-partner gallery has no group call. The same is true for a
  // shared relay. Resolve only the owner's eligible solo contacts there.
  if(individual || ids.length>3){
    const own=ids.filter((id):id is number=>typeof id==='number').sort((a,b)=>a-b);
    return (await Promise.all(own.map(id=>lookup([id]).catch(()=>[])))).flat();
  }
  return lookup(ids);
}
