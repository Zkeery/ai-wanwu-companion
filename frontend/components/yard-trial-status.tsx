'use client';

import { createContext, useEffect, useState } from 'react';
import { appFetch } from '@/lib/base-path';

type Status = {live:boolean; authorized:boolean; paused:boolean; requests:number; requests_max:number;
  reserved_cny:number; budget_cny:number};

export const OfflineYard = createContext(false);

export default function YardTrialStatus({children}: {children?: React.ReactNode}) {
  const [info, setInfo] = useState<Status|null>(null);
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await appFetch('/api/v1/yard-trial', {cache:'no-store', signal:AbortSignal.timeout(5000)});
        const data = response.ok ? await response.json() : null;
        if (!closed) setInfo(typeof data?.live === 'boolean' ? data : null);
      } catch { if (!closed) setInfo(null); }
      if (!closed) timer = setTimeout(refresh, 6000);
    }
    void refresh();
    return () => { closed = true; clearTimeout(timer); };
  }, []);
  return <OfflineYard.Provider value={info?.live === false}><div className="offline-preview" role="note">{!info ? '请先核对模型状态，暂勿提交照片或消息。' :
    !info.live ? '离线联测 · 识别、头像和聊天为预设结果，不产生模型费用。' :
    <>真实 AI 体验 · 手动上传、生成和发送消息会将相关内容交给模型服务商，可能扣费。
      已预留 {info.reserved_cny} / {info.budget_cny} 元，模型请求 {info.requests} / {info.requests_max} 次。预留不等于账单。
      {(!info.authorized || info.paused) && '调用中或结果待核对，暂不接受新的付费请求。'}</>
  }</div>{children}</OfflineYard.Provider>;
}
