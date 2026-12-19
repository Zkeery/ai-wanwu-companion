import { expect, it } from 'vitest';
import { residentWalks, residentsHere } from '@/lib/garden-residents';
import { accessible, barriers, clear, distance, entrance } from '@/lib/garden-view';
import { areaAt, roomIds, rooms } from '@/lib/garden-floor';

const lamp = { id: 6, name: '小灯', image_path: null, persona: '', opening_line: '', status: 'ready' as const, created_at: '' };
const cup = { ...lamp, id: 9, name: '杯子' };

it('keeps distinct ready identities even with the same name and no image', () => {
  const same = { ...cup, name: lamp.name };
  expect(residentsHere([lamp, lamp, same, { ...lamp, id: -1 }, { ...cup, id: 5, status: 'failed' }])).toEqual([lamp, same]);
});

it.each([0, .4, .8])('walks around the yard and through all four rooms and back without crossing walls, furniture or placed items (%s)', random => {
  const bounds = [...barriers, { left: -.1, right: 1, back: -.2, front: .8 }];
  const walks = residentWalks(() => random);
  walks.sync([lamp, cup], bounds);
  const routes = [...walks.routes.values()];
  expect(routes).toHaveLength(2);
  for (const eye of [entrance(), ...roomIds.map(id => rooms[id].seat), entrance()]) {
    const movedInRoom = new Set<number>();
    let safe = true;
    for (let i=0; i<500; i++) {
      const before = routes.map(r => ({ ...r.pos }));
      walks.update(eye, .05, false, []);
      routes.forEach(({pos, moving}, index) => {
        if (!accessible(pos, bounds) || !clear(before[index], pos, bounds) || distance(before[index], pos) > .122) safe = false;
        if (moving && areaAt(pos) === areaAt(eye)) movedInRoom.add(index);
      });
    }
    expect(safe, areaAt(eye)).toBe(true);
    expect(movedInRoom.size, JSON.stringify(routes)).toBe(2);
    expect(routes.map(r=>areaAt(r.pos))).toEqual([areaAt(eye), areaAt(eye)]);
  }
});

it('pauses, rechecks routes after moving a prop, and removes residents without resetting the remaining walkers', () => {
  const walks = residentWalks(() => .5);
  walks.sync([lamp,cup]);
  for(let i=0;i<45;i++) walks.update(entrance(),.05,false,[]);
  const route = walks.routes.get(6)!;
  const stopped = {...route.pos};
  expect(route.moving).toBe(true);
  walks.update(rooms.bath.seat,.05,true,[]);
  expect(route.pos).toEqual(stopped);
  expect(route.moving).toBe(false);
  const goal = route.path.at(-1)!;
  const bounds = [...barriers,{left:goal.x-.1,right:goal.x+.1,back:goal.z-.1,front:goal.z+.1}];
  walks.sync([lamp],bounds);
  expect(walks.routes.has(9)).toBe(false);
  expect(walks.routes.get(6)).toBe(route);
  expect(route.path).toHaveLength(0);
  const heading=route.yaw;
  walks.update(entrance(),.05,false,[]);
  expect(route.yaw!==heading || route.moving).toBe(true);
  // Even a full reversal has to finish and release the first step in .45s.
  for(let i=0;i<8 && !route.moving;i++) walks.update(entrance(),.05,false,[]);
  expect(route.pos).not.toEqual(stopped);
  expect(route.path.at(-1)).not.toEqual(goal);
});
