import type {Outing,Phase} from './garden-activity';
import type {Activity} from './garden-activity-labels';
import type {CallMoment,CallTarget} from './yard-call';
import type {TablePhase,YardTable} from './yard-mahjong';

export type GroupMoment=CallMoment & {
  activity:Activity;stage:'walking'|'active'|'paused';cue:number;
};
type Contact={id:CallTarget;name:string};
export type CallParty={key:string;people:Contact[];moment:GroupMoment};

export function activityCall(people:Contact[],scene:CallMoment,plan:Outing|undefined,phase:Phase,
  table:YardTable|undefined,tablePhase:TablePhase):CallParty|undefined{
  const ids=people.map(p=>p.id);
  if(ids.length<2 || ids.length>3 || ids.includes('coffee') || new Set(ids).size!==ids.length ||
    ids.some(id=>typeof id==='number' && (!Number.isSafeInteger(id) || id<=0)))return;
  const base={season:scene.season,rain:scene.rain,done:false,invited:false};
  if(plan){
    const members=[plan.id,...plan.others??[]];
    if(plan.leaving || !['active','walking'].includes(phase) || members.length!==ids.length ||
      members.some((id,i)=>ids[i]!==id))return;
    const {kind,run}=plan;
    const mod={tea:4,television:3,rest:2,sleep:2,observe:2,bench:2,talk:1,walk:1}[kind];
    const stage=phase==='walking'?'walking':plan.paused && kind==='walk'?'paused':'active';
    return {key:[kind,run,...ids].join('/'),people,moment:{...base,activity:kind,stage,
      place:scene.place,cue:stage==='walking'?0:plan.cue%mod}};
  }
  if(!table || !scene.mahjong || (tablePhase!=='walking' && tablePhase!=='seated'))return;
  // Local stand-ins and the human never join. A shared relay has no local table.
  const seats=table.seats.filter(id=>id!=='me' && (typeof id!=='number' || id>0));
  if(seats.length!==ids.length || !ids.every(id=>seats.some(seat=>seat===id)))return;
  return {key:'mahjong/'+table.seats.join('/'),people,moment:{...base,place:'yard',activity:'mahjong',
    stage:tablePhase==='walking'?'walking':table.paused?'paused':'active',cue:0,mahjong:scene.mahjong}};
}
