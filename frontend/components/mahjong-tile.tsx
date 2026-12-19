'use client';
import {useLayoutEffect,useRef} from 'react';
import {drawFace} from '@/lib/mahjong-art';

export default function MahjongTile({face}:{face:string}){
  const surface=useRef<HTMLCanvasElement>(null);
  const fallback=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    const canvas=surface.current!;
    const label=fallback.current!;
    if(typeof CanvasRenderingContext2D==='undefined')return;
    try{
      const ctx=canvas.getContext('2d');
      if(!ctx)throw Error();
      drawFace(ctx,face);
      canvas.hidden=false;label.hidden=true;
    }catch{
      canvas.hidden=true;label.hidden=false;
    }
  },[face]);
  return <span role="img" aria-label={face} title={face} style={{display:'block',lineHeight:1.15}}>
    <canvas aria-hidden="true" ref={surface} width="256" height="384" hidden style={{width:'100%',verticalAlign:'middle',borderRadius:3}}/>
    <span ref={fallback}>{face}</span>
  </span>;
}
