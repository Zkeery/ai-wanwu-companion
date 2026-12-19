'use client';

import { useEffect, useRef, useState } from 'react';
import { Trees } from 'lucide-react';
import { api, ApiError, errorText } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { withBasePath } from '@/lib/base-path';
import type { SpaceSummary } from '@/lib/contracts';

export async function yardDestination(id: number, active: () => boolean) {
  const ownYard = (s: SpaceSummary) => s.scene_type === 'home' && s.mode === 'private' && s.companion_id === String(id);
  const [spaces, location] = await Promise.all([api.living.spaces(), api.living.location(id)]);
  if (!active()) return;
  if (location) {
    const selected = spaces.find(s => s.id === location);
    if (!selected || (selected.mode === 'private' && selected.companion_id !== String(id)) ||
        (selected.mode === 'shared' && selected.members && !selected.members.some(m => m.companion_id === String(id)))) {
      throw new Error('伙伴已经住在别处。请到「选择生活场景」确认住处。');
    }
    return withBasePath(`/companions/${id}/scenes/${selected.scene_type}/${encodeURIComponent(selected.id)}`);
  }
  let home = spaces.find(ownYard);
  if (!home) {
    try {
      home = await api.living.create('home', 'private', id);
    } catch (error) {
      if (!active()) return;
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      home = (await api.living.spaces()).find(ownYard);
      if (!home) throw error;
    }
  }
  if (!active()) return;
  if (!ownYard(home)) throw new Error('没有找到这位伙伴的小院。');
  await api.living.setLocation(id, home.id);
  if (active()) return withBasePath(`/companions/${id}/scenes/home/${encodeURIComponent(home.id)}`);
}

export default function EnterYard({id, disabled = false, returning = false}: {id:number; disabled?:boolean; returning?:boolean}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const action = useRef<symbol | null>(null);
  useEffect(() => () => { action.current = null; }, [id]);
  async function enter() {
    if (action.current || disabled) return;
    const token = getToken();
    if (!token) { setError('请先登录'); return; }
    const key = action.current = Symbol();
    const active = () => action.current === key && getToken() === token;
    setBusy(true); setError('');
    try {
      const url = await yardDestination(id, active);
      if (url && active()) { window.location.assign(url); return; }
    } catch (e) {
      if (active()) setError(errorText(e) + ' 已生成的伙伴还在，无需重新上传。');
    }
    if (action.current === key) { action.current = null; setBusy(false); }
  }
  return <>
    <button type="button" className="button primary" onClick={enter} disabled={busy || disabled}>
      <Trees size={17}/>{busy ? '正在进入…' : returning ? '回到生活场景' : '一起进小院'}
    </button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </>;
}
