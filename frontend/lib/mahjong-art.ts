// One drawing at 256 × 384 for buttons, moving discards and the table atlas.
const ranks='一二三四五六七八九';
const ink='#102747',jade='#006442',red='#c41b22',ivory='#fffbee';
type Mark=[number,number,string,number?];
const rows=(xs:number[],y:number,color:string):Mark[]=>xs.map(x=>[x,y,color]);
const pair=[68,188],trio=[48,128,208];
const dots:Record<number,Mark[]>={
  1:[[128,192,jade]],
  2:[[128,104,jade],[128,280,ink]],
  3:[[62,68,ink],[128,192,red],[194,316,jade]],
  4:[[68,94,jade],[188,94,ink],[68,290,ink],[188,290,jade]],
  5:[...rows(pair,73,ink),[128,192,red],...rows(pair,311,ink)],
  6:[...rows(pair,66,jade),...rows(pair,202,red),...rows(pair,318,red)],
  7:[[48,56,red],[128,108,red],[208,160,red],...rows(pair,229,jade),...rows(pair,327,jade)],
  8:[56,147,237,328].flatMap(y=>rows(pair,y,ink)),
  9:[...rows(trio,72,jade),...rows(trio,192,red),...rows(trio,312,ink)]
};
const sticks:Record<number,Mark[]>={
  2:[[128,103,jade],[128,281,jade]],
  3:[[128,100,jade],...rows(pair,284,jade)],
  4:[...rows(pair,103,jade),...rows(pair,281,jade)],
  5:[...rows([49,207],99,jade),[128,192,red],...rows([49,207],285,jade)],
  6:[...rows(trio,103,jade),...rows(trio,281,jade)],
  7:[[128,66,red],...rows(trio,192,jade),...rows(trio,318,jade)],
  8:[[42,105,jade,.17],[99,105,jade,-.17],[157,105,jade,.17],[214,105,jade,-.17],
    [42,279,jade,-.17],[99,279,jade,.17],[157,279,jade,-.17],[214,279,jade,.17]],
  9:[66,192,318].flatMap(y=>[[48,y,jade],[128,y,red],[208,y,jade]] as Mark[])
};
export function drawFace(ctx:CanvasRenderingContext2D,text:string){
  const rank=ranks.indexOf(text[0])+1;
  ctx.fillStyle=ivory;ctx.fillRect(0,0,256,384);
  ctx.textAlign='center';ctx.textBaseline='middle';
  function circle(x:number,y:number,r:number,color:string){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
  }
  function polygon(color:string,...points:number[]){
    ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(points[0],points[1]);
    for(let i=2;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
    ctx.closePath();ctx.fill();
  }
  if(text.endsWith('筒')){
    const r=[0,113,78,52,53,53,51,42,41,36][rank];
    for(const [x,y,color] of dots[rank]){
      circle(x,y,r,color);circle(x,y,r*.60,ivory);circle(x,y,r*.35,color);
      if(rank===1){
        circle(x,y,85,ivory);circle(x,y,77,ink);circle(x,y,49,ivory);circle(x,y,39,red);
        for(let i=0;i<12;i++)circle(x+63*Math.sin(i*Math.PI/6),y+63*Math.cos(i*Math.PI/6),8,ivory);
      }
    }
  }else if(text==='一条'){
    // Sparrow with a vermilion crest, folded wing and forked tail.
    polygon(jade,105,170,236,192,216,354,159,251,163,366,86,231);
    polygon(ink,103,182,219,211,195,285,153,234,123,295);
    circle(119,180,77,jade);circle(86,105,51,jade);
    polygon(red,67,65,101,13,99,42,147,29,114,69);
    polygon(red,5,119,48,93,48,124);circle(73,96,20,ivory);circle(74,96,12,ink);
    polygon(ivory,77,154,133,130,227,230,127,216);
    polygon(ink,89,157,133,142,203,215,132,204);
    polygon(red,85,239,109,245,82,302,24,300,68,281);
  }else if(text.endsWith('条')){
    const h=rank>=7?51:73,w=rank===8?16:rank===2?44:rank<=4?35:28;
    for(const [x,y,color,slant=0] of sticks[rank]){
      function band(a:number,b:number,d:number,c:string){
        const u=x-a*slant,v=x-b*slant;
        polygon(c,u-d,y+a,u+d,y+a,v+d,y+b,v-d,y+b);
      }
      band(-h,h,w*.65,color);
      for(const node of [-h*.83,0,h*.83])band(node-h*.17,node+h*.17,w,color);
      band(-h*.68,-h*.23,w*.16,ivory);band(h*.23,h*.68,w*.16,ivory);
    }
  }else if(text==='白板'){
    ctx.strokeStyle=ink;ctx.lineWidth=16;ctx.strokeRect(43,58,170,268);
  }else{
    const font='"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif CJK SC", serif';
    if(text.endsWith('万')){
      ctx.fillStyle=ink;ctx.font='900 170px '+font;ctx.fillText(text[0],128,100);
      ctx.fillStyle=red;ctx.font='900 198px '+font;ctx.fillText('萬',128,265);
    }else{
      ctx.fillStyle=text==='红中'?red:text==='发财'?jade:ink;ctx.font='900 201px '+font;
      ctx.fillText(text==='红中'?'中':text==='发财'?'發':text[0],128,193);
    }
  }
}
