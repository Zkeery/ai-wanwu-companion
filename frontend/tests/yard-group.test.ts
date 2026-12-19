import {it,expect} from 'vitest';
import {activityCall} from '@/lib/yard-group';
import type {YardTable} from '@/lib/yard-mahjong';
import type {Outing} from '@/lib/garden-activity';

const friends=[{id:1,name:'甲'},{id:'tao' as const,name:'陶陶'}];
const scene={place:'yard',done:true,invited:true,extra:true,rain:true,team:'mine'} as const;
const trip:Outing={kind:'tea',id:1,others:['tao'],run:1,cue:2};
it('binds only the current participants, without sending personal history or unrelated cues',()=>{
  const walking=activityCall(friends,scene,trip,'walking',undefined,'walking');
  expect(walking?.moment).toEqual({place:'yard',activity:'tea',stage:'walking',cue:0,rain:true,invited:false,done:false});
  const arrived=activityCall(friends,scene,trip,'active',undefined,'walking');
  expect(arrived?.key).toBe(walking?.key);
  expect(arrived?.moment.cue).toBe(2);
  expect(activityCall(friends,scene,trip,'blocked',undefined,'walking')).toBeUndefined();
  expect(activityCall(friends.slice(1),scene,trip,'active',undefined,'walking')).toBeUndefined();
  expect(activityCall(friends,scene,{...trip,leaving:true},'active',undefined,'walking')).toBeUndefined();
});
it('allows local table friends only, never sending hidden cards or inviting stand-ins',()=>{
  const table={seats:['me',1,'tao',-1],snapshot:{private:'secret'}} as unknown as YardTable;
  const play={...scene,mahjong:'playing'} as const;
  const party=activityCall(friends,play,undefined,'walking',table,'seated');
  expect(party?.moment).toMatchObject({mahjong:'playing',stage:'active'});
  expect(JSON.stringify(party?.moment)).not.toContain('secret');
  expect(activityCall([...friends,{id:-1,name:'本地'}],play,undefined,'walking',table,'seated')).toBeUndefined();
  expect(activityCall(friends,play,undefined,'walking',undefined,'seated')).toBeUndefined();
});
