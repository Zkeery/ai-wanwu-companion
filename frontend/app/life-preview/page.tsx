'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import SharedLivingWorld3D from '@/components/shared-living-world-3d';
import { parseGathering } from '@/lib/gatherings';

function previewGathering(scene: 'home' | 'forest' | 'desert') {
  const items = scene === 'desert'
    ? [{ id: 'pond', kind: 'pond', x: .72, y: .62 }, { id: 'shade', kind: 'shade', x: .28, y: .4 }, { id: 'flower', kind: 'flower', x: .55, y: .7 }]
    : scene === 'forest'
      ? [{ id: 'tree', kind: 'tree', x: .3, y: .45 }, { id: 'campfire', kind: 'campfire', x: .62, y: .58 }, { id: 'mushroom', kind: 'mushroom', x: .48, y: .7 }]
      : [{ id: 'tree', kind: 'tree', x: .72, y: .42 }, { id: 'bench', kind: 'bench', x: .28, y: .62 }, { id: 'flower', kind: 'flower', x: .58, y: .55 }, { id: 'pond', kind: 'pond', x: .78, y: .72 }];
  return parseGathering({
    id: 'synthetic-life-preview', title: '画面预览', scene_type: scene, revision: 1, closed: false, is_manager: true, me: 'owner', invitation: null,
    members: [{ id: 'owner', name: '我', manager: true }],
    companions: [
      { id: 7, name: '小缺', owner_id: 'owner', area: 'outdoor', activity: 'observe', x: .48, y: .58, avatar3d: { version: 1, kind: 'cup', body: '#fff6ea', accent: '#f2b6c4', detail: '#6b4a3a', seed: 7, source: 'procedural_existing_features' } },
      { id: 8, name: '陶陶', owner_id: 'owner', area: 'outdoor', activity: 'walk', x: .7, y: .48, avatar3d: { version: 1, kind: 'plant', body: '#e7a15a', accent: '#7dae62', detail: '#6a4630', seed: 8, source: 'procedural_existing_features' } },
    ],
    items: items.map(item => ({ ...item, mine: true, contributor_name: '我', growth_status: null })),
    votes: [], events: [], stories: [], goal: null, story_enabled: false, season: { current_season: 'spring' },
  });
}

function Preview() {
  const params = useSearchParams();
  const requested = params.get('scene');
  const scene = requested === 'forest' || requested === 'desert' ? requested : 'home';
  const night = params.get('look') !== 'classic';
  return <SharedLivingWorld3D key={`${scene}:${night ? 'night' : 'classic'}`} gathering={previewGathering(scene)} focusedId={null} onSelect={() => undefined} animate visualStyle="realistic" roam={night} roamChat="local" roamFrame="page" roamQuality={night ? 'full' : 'auto'} localLeisurePreview localRoomTransitions localCompanionDoors localReferenceVilla={scene === 'home'} localNaturalWorld localNaturalLeisure />;
}

export default function LifePreviewPage() {
  return <Suspense fallback={null}><Preview /></Suspense>;
}
