'use client';

import { useEffect, useRef, useState } from 'react';
import { BookHeart, Pencil, Trash2 } from 'lucide-react';
import { api, errorText } from '@/lib/api';
import { AUTH_CHANGED, getToken } from '@/lib/auth';
import type { ObjectStory } from '@/lib/contracts';
import { inspectText } from '@/lib/input-limits';
import { notifyStoryChange } from '@/lib/story-change';
import { Loading, Modal, Notice } from './common';

type Props = { id: number; name: string; close: () => void };
type Mode = 'read' | 'edit' | 'confirm';

export default function ObjectStoryDialog({ id, name, close }: Props) {
  const [story, setStory] = useState<ObjectStory | null>(null);
  const [mode, setMode] = useState<Mode>('read');
  const [draft, setDraft] = useState('');
  const [unsaved, setUnsaved] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState(0);
  const token = useRef(getToken());
  const request = useRef<AbortController | null>(null);
  const composing = useRef(false);
  const input = inspectText(draft, 'memory');
  const dismiss = useRef(close);
  useEffect(() => { dismiss.current = close; }, [close]);
  useEffect(() => {
    const c = new AbortController();
    const changed = () => {
      if (getToken() !== token.current) {
        c.abort(); request.current?.abort(); dismiss.current();
      }
    };
    window.addEventListener(AUTH_CHANGED, changed);
    window.addEventListener('storage', changed);
    api.objectStory(id, c.signal).then(current => {
      if (c.signal.aborted || token.current !== getToken()) return;
      setStory(current); setMode(current.content === null ? 'edit' : 'read');
      setUnsaved(value => value.trim() === current.content ? '' : value);
    }).catch(e => { if (!c.signal.aborted) setError(errorText(e)); });
    return () => {
      c.abort(); request.current?.abort();
      window.removeEventListener(AUTH_CHANGED, changed);
      window.removeEventListener('storage', changed);
    };
  }, [id, check]);

  function reload() {
    if (request.current) return;
    setError(''); setStory(null); setDraft(''); setNotice(''); setCheck(v => v + 1);
  }
  function edit(text: string) {
    setDraft(text); setMode('edit'); setNotice(''); setUnsaved('');
  }
  async function save(deleting: boolean) {
    if (!story || request.current || error || token.current !== getToken()) return;
    if (deleting ? mode !== 'confirm' : mode !== 'edit' || composing.current || !input.valid || input.text === story.content) return;
    const c = new AbortController();
    request.current = c; setBusy(true); setNotice('');
    try {
      const result = deleting
        ? await api.deleteObjectStory(id, story.revision, c.signal)
        : await api.saveObjectStory(id, input.text, story.revision, c.signal);
      if (c.signal.aborted || token.current !== getToken()) return;
      setStory(result); setDraft(''); setUnsaved('');
      notifyStoryChange(id);
      setMode(deleting ? 'edit' : 'read');
      setNotice(deleting ? '故事已删除。' : '故事已保存。');
    } catch (e) {
      if (c.signal.aborted) return;
      if (!deleting) setUnsaved(draft);
      setStory(null);
      setError(`${errorText(e)} 请重新加载核对结果，再决定是否修改。`);
    } finally {
      request.current = null;
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return <Modal title="我和它的故事" close={() => { if (!request.current) close(); }}>
    <div className="object-story">
      <p className="story-scope"><BookHeart size={20} />给{name}的私人故事</p>
      <p className="muted">只在你和这位伙伴聊到相关话题时提起，不会公开。修改或删除后不再引用旧故事，过去的聊天和收藏仍可回看。</p>
      {error ? <Notice retry={reload}>{error}</Notice> : !story ? <Loading /> : <>
        {notice && <p role="status">{notice}</p>}
        {mode === 'edit' ? <form onSubmit={e => { e.preventDefault(); void save(false); }}>
          <label htmlFor="story-text">它是怎么来到你身边的？</label>
          <textarea id="story-text" rows={5} value={draft} disabled={busy}
            placeholder="可以写它的来历，也可以留下一段你们的回忆。"
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            onChange={e => { setDraft(e.target.value); setNotice(''); }}
            aria-describedby="story-limit" aria-invalid={!!input.issue} />
          <div id="story-limit" className={`field-hint ${input.issue ? 'error-text' : ''}`}>
            <span>{input.issue?.replace('记忆', '故事') || '选填，保存后仍可修改或删除'}</span><span>{input.count}/{input.limit}</span>
          </div>
          <div className="row end">
            <button type="button" disabled={busy} onClick={() => story.content === null ? close() : setMode('read')}>
              {story.content === null ? '以后再写' : '取消修改'}</button>
            <button className="primary" disabled={busy || !input.valid || input.text === story.content}>{busy ? '保存中…' : '保存故事'}</button>
          </div>
        </form> : <>
          <p className="story-content">{story.content}</p>
          {mode === 'confirm' ? <>
            <p role="alert">确定删除这个故事？删除后无法恢复，普通记忆和聊天记录会保留。</p>
            <div className="row end">
              <button disabled={busy} onClick={() => setMode('read')}>保留故事</button>
              <button className="danger-button" disabled={busy} onClick={() => void save(true)}>确认删除</button>
            </div>
          </> : <div className="row end">
            <button className="text-button danger" onClick={() => { setMode('confirm'); setNotice(''); }}><Trash2 size={15} />删除故事</button>
            <button onClick={() => edit(story.content ?? '')}><Pencil size={15} />修改故事</button>
            <button className="primary" onClick={close}>完成</button>
          </div>}
        </>}
        {unsaved && mode !== 'confirm' && <div className="story-unsaved">
          <p>上次的输入还未保存。请先核对当前故事。</p>
          <button disabled={busy} onClick={() => edit(unsaved)}>取回上次输入</button>
        </div>}
      </>}
    </div>
  </Modal>;
}
