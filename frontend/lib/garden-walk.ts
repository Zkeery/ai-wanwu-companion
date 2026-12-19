// Foot positions on the two 1536 × 1024 plates. Both views share the same paths.
// A turn at the pots keeps the walkers on the near side of the herb bed.
const stops = [
  // path x, y, overhead x, y, neighbours
  [654, 674, 663, 706, [1, 2]],
  [749, 738, 714, 745, [0, 2, 4]],
  [640, 787, 624, 749, [0, 1, 3, 4]],
  [680, 904, 598, 807, [2, 4, 5, 12]],
  [774, 828, 669, 789, [1, 2, 3, 5]],
  [887, 899, 733, 839, [3, 4, 6]],
  [985, 792, 821, 827, [5, 7]],
  [1082, 688, 905, 809, [6, 8, 9]],
  [1177, 713, 949, 771, [7, 9, 10]],
  [1235, 756, 981, 834, [7, 8, 10]],
  [1329, 728, 1075, 848, [8, 9, 11]],
  [1423, 696, 1130, 833, [10]],
  [626, 981, 585, 835, [3]], // waiting spot just inside the gate
] as const;

// Reserve every possible segment, including the path back from the gate.
export const walkingLanes = stops.flatMap(([x,y,,,neighbours],i)=>
  neighbours.filter(j=>j>i).map(j=>[
    {x:(x-616)/145,z:(y-818)/60},
    {x:(stops[j][0]-616)/145,z:(stops[j][1]-818)/60},
  ] as const));

export type Walker = 'xiaoq' | 'tao';
export const destinations = [
  { name: '池边小路', at: 0 },
  { name: '院门口', at: 3 },
  { name: '草坪', at: 8 },
] as const;
export type Destination = typeof destinations[number];
export function landmark(place: Destination) {
  return { left: stops[place.at][0] / 15.36 + '%', top: stops[place.at][1] / 10.24 + '%' };
}
export const walkers: Walker[] = ['xiaoq', 'tao'];
function animal(at: number, wait: number) {
  return { at, to: at, previous: -1, progress: 0, wait, distance: 0, facing: -1 };
}
export const newWalk = () => ({ xiaoq: animal(3, 0.6), tao: animal(7, 1.6) });
type Animal = ReturnType<typeof animal>;

export function pose(a: Animal, overhead = false, progress = a.progress) {
  const from = stops[a.at], to = stops[a.to];
  const mix = (axis: 0 | 1 | 2 | 3) => from[axis] + (to[axis] - from[axis]) * progress;
  const y = mix(1);
  const size = 139 + (y - 674) * .52;
  return { x: overhead ? mix(2) : mix(0), y: overhead ? mix(3) : y,
    size: overhead ? 96 : size, facing: a.facing,
    frame: a.at === a.to ? 0 : 1 + Math.floor(a.distance * 8) % 8 };
}

// Reserve a clear corridor for each short leg, including the other animal's
// remaining route. Never advance merely because the other animal has paused.
function clear(a: Animal, next: number, other: Animal) {
  const end = { ...a, to: next };
  const there = pose(other);
  const dest = pose(other, false, 1);
  for (let i = 0; i <= 5; i++) {
    const p = pose(end, false, i / 5);
    for (let j = 0; j <= 5; j++) {
      const u = j / 5;
      const dx = p.x - (there.x + u * (dest.x - there.x));
      const dy = p.y - (there.y + u * (dest.y - there.y));
      if (Math.hypot(dx, dy * 1.2) < .436 * (p.size + there.size + u * (dest.size - there.size))) return false;
    }
  }
  return true;
}

function startLeg(a: Animal, next: number) {
  a.to = next;
  a.facing = Math.sign(stops[a.to][0] - stops[a.at][0]);
  a.distance = 0;
}

function step(a: Animal, id: Walker, seconds: number) {
  const start = stops[a.at], end = stops[a.to];
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const size = pose(a).size;
  const delta = Math.min(1 - a.progress, seconds * size * (id === 'xiaoq' ? .55 : .43) / length);
  a.distance += delta * length / (size * .54);
  a.progress += delta;
  if (a.progress >= 1) {
    a.previous = a.at;
    a.at = a.to;
    a.progress = 0;
    a.wait = 0;
  }
}

type Pair = ReturnType<typeof newWalk>;
type Leg = { id: Walker; next: number };

// Search joint positions so the second walker can yield at a passing place.
// The two already reserved legs finish before the first planned leg starts.
export function planCall(pair: Pair, who: Walker, place: Destination): Leg[] | null {
  const order: Walker[] = who === 'xiaoq' ? ['xiaoq', 'tao'] : ['tao', 'xiaoq'];
  const queue = [{ xiaoq: pair.xiaoq.to, tao: pair.tao.to, route: [] as Leg[] }];
  const seen = new Set<string>();
  for (const state of queue) {
    if (state[who] === place.at) return state.route;
    const key = state.xiaoq + ':' + state.tao;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const id of order) {
      const here = animal(state[id], 0);
      const other = animal(state[id === 'xiaoq' ? 'tao' : 'xiaoq'], 0);
      for (const next of stops[here.at][4]) {
        if (clear(here, next, other)) {
          queue.push({ ...state, [id]: next, route: [...state.route, { id, next }] });
        }
      }
    }
  }
  return null;
}

export function advanceCall(pair: Pair, route: Leg[], seconds: number) {
  // Overlap adjacent legs only when their full remaining corridors are clear.
  while (route.length) {
    const { id, next } = route[0];
    const a = pair[id], other = pair[id === 'xiaoq' ? 'tao' : 'xiaoq'];
    if (a.at !== a.to || (other.at !== other.to && !clear(a, next, other))) break;
    startLeg(a, next);
    route.shift();
  }
  for (const id of walkers) {
    if (pair[id].at !== pair[id].to) step(pair[id], id, seconds * 1.85);
  }
  return route.length === 0 && walkers.every(id => pair[id].at === pair[id].to);
}

export function advanceWalk(pair: Pair, seconds: number,
  selected: Walker | null, random = Math.random,
  travel?:(id:Walker,goal:ReturnType<typeof pose>)=>number) {
  for (const id of walkers) {
    if (id === selected) continue;
    const a = pair[id], other = pair[id === 'xiaoq' ? 'tao' : 'xiaoq'];
    if (a.wait > 0) { a.wait -= seconds; continue; }
    if (a.to === a.at) {
      const choices = stops[a.at][4].filter(n => clear(a, n, other));
      if (!choices.length) { a.wait = .5; continue; }
      const onward = choices.filter(n => n !== a.previous);
      const available = onward.length && random() > .16 ? onward : choices;
      startLeg(a, available[Math.floor(random() * available.length)]);
    }
    step(a, id, seconds*(travel?.(id,pose(a,false,1))??1));
    if (a.at === a.to) {
      a.wait = random() < .46 ? .85 + random() * 2.15 : .08;
    }
  }
}
