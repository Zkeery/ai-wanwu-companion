// Work on a bounded copy of the authenticated illustration. Never change the source.
export type Silhouette = {
  left:number; top:number; width:number; height:number;
  supports:number[]; gait:'stride'|'rock'|'glide';
};

type Pixels = Pick<ImageData,'width'|'height'|'data'>;

// A studio backdrop often changes colour from sky to floor. Flood from all
// four edges across gradual changes only. Never key out a whole colour (eyes,
// highlights and white fur may be the same colour as the background).
function foreground({width:w,height:h,data}:Pixels,queue:Int32Array) {
  const n=w*h, mask=new Uint8Array(n);
  let clear=0;
  for(let i=0;i<n;i++) if(data[i*4+3]<32) clear++;
  if(clear>n*.06) {
    for(let i=0;i<n;i++) mask[i]=Number(data[i*4+3]>48);
    return mask;
  }
  function difference(i:number,j:number) {
    i*=4;j*=4;
    return Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
  }
  // Measure across an edge to tolerate antialiasing. Estimate background noise
  // along the margins, away from the centre of the character.
  const edges=new Uint8Array(n);
  let noise=0,count=0;
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++) {
    const i=y*w+x;
    edges[i]=Math.max(difference(i-1,i+1),difference(i-w,i+w));
    if(x<4 || x>=w-4 || y<4 || y>=h-4) {noise+=edges[i];count++;}
  }
  const studio=noise/count<4;
  // Downweight glitter and fine background texture. Compare colour across
  // a wider baseline after smoothing, so the main silhouette still closes.
  if(!studio) {
    const smooth=new Uint8Array(n*3);
    for(let i=w+1;i<n-w-1;i++) for(let c=0;c<3;c++) {
      let sum=0;
      for(let dy=-w;dy<=w;dy+=w) {
        const p=(i+dy)*4+c;
        sum+=data[p-4]+data[p]+data[p+4];
      }
      smooth[i*3+c]=sum/9;
    }
    for(let y=3;y<h-3;y++) for(let x=3;x<w-3;x++) {
      const i=y*w+x;
      let value=0;
      for(let c=0;c<3;c++) {
        const k=i*3+c;
        value=Math.max(value,Math.abs(smooth[k-6]-smooth[k+6]),Math.abs(smooth[k-6*w]-smooth[k+6*w]));
      }
      edges[i]=value;
    }
  }
  function backdropError(i:number) {
    const x=i%w,row=i-x;
    let error=0;
    for(let c=0;c<3;c++) {
      const a=data[row*4+c],b=data[(row+w-1)*4+c];
      error=Math.max(error,Math.abs(data[i*4+c]-a-(b-a)*x/w));
    }
    return error;
  }
  const barrier=new Uint8Array(n);
  for(let i=w+1;i<n-w-1;i++) {
    const limit=studio?10:23+Math.max(0,i/n-.68)*25;
    // Long, horizontal edges near the floor are typically a shadow. Leave
    // a channel through them so light between two feet reaches the outside.
    if(!studio && i>n*.85 && i%w>8 && i%w<w-9 && difference(i-4,i+4)<27 &&
      difference(i-8,i+8)<38 && edges[i]<95) continue;
    if(edges[i]<limit) continue;
    barrier[i]=barrier[i-1]=barrier[i+1]=barrier[i-w]=barrier[i+w]=1;
    if(!studio) {
      barrier[i-w-1]=barrier[i-w+1]=barrier[i+w-1]=barrier[i+w+1]=1;
    }
  }
  let end=0;
  mask.fill(1);
  function visit(i:number) {
    if(!mask[i] || barrier[i]) return;
    // Fine fur can have a gap in its outline. A path through that gap must
    // not erase the whole face just because neighbouring pixels are similar.
    if(studio && i>=w && i<n*.82 && backdropError(i)>29) return;
    mask[i]=0;queue[end++]=i;
  }
  for(let x=0;x<w;x++) {visit(x);visit(n-w+x);}
  for(let y=0;y<h;y++) {visit(y*w);visit(y*w+w-1);}
  function spread(start:number) {
    for(let p=start;p<end;p++) {
      const i=queue[p];
      if(i>=w) visit(i-w);
      if(i<n-w) visit(i+w);
      if(i%w) visit(i-1);
      if(i%w!==w-1) visit(i+1);
    }
  }
  spread(0);
  // A loop (handle, bent elbow, chair frame) can enclose a piece of the
  // backdrop. Test the entire pocket, not a single highlight inside it.
  if(studio) {
    for(let i=0;i<n;i++) {
      if(!mask[i] || barrier[i] || backdropError(i)>6) continue;
      const start=end;
      visit(i);
      spread(start);
      let matches=0;
      for(let k=start;k<end;k++) if(backdropError(queue[k])<14) matches++;
      if(matches<(end-start)*.92) {
        for(let k=start;k<end;k++) mask[queue[k]]=barrier[queue[k]]=1;
      }
    }
  }
  // Undo the edge expansion and prune thin lines cast by floor shadows.
  for(let i=0;i<n;i++) {
    if(!mask[i]) continue;
    const x=i%w;
    if(x<2 || x>=w-2 || i<2*w || i>=n-2*w || !mask[i-2] || !mask[i+2] ||
       !mask[i-2*w] || !mask[i+2*w]) barrier[i]=2;
  }
  for(let i=0;i<n;i++) if(barrier[i]===2) mask[i]=0;
  // Recover the interior of soft, low-contrast subjects where a contour
  // fades into the backdrop. Require spans on both axes, away from the
  // floor. Keep the open space between limbs and handles transparent.
  if(studio) {
    const top=new Int32Array(w).fill(h),bottom=new Int32Array(w);
    const left=new Int32Array(h).fill(w),right=new Int32Array(h);
    for(let i=0;i<n;i++) if(mask[i]) {
      const x=i%w,y=Math.floor(i/w);
      top[x]=Math.min(top[x],y);bottom[x]=y;
      left[y]=Math.min(left[y],x);right[y]=x;
    }
    for(let y=1;y<h-1;y++) for(let x=left[y]+1;x<right[y];x++) {
      const i=y*w+x;
      if(y>top[x] && y<bottom[x] && y<h*.82 && backdropError(i)>18) mask[i]=1;
    }
    // A cast shadow fades away from the contact edge. Trim only short,
    // smooth runs beneath a stronger edge, preserving textured supports.
    for(let x=1;x<w-1;x++) {
      const end=bottom[x];
      if(end<h*.63) continue;
      let y=end;
      while(y>end-h*.09 && mask[y*w+x] && edges[y*w+x]<32) y--;
      if(y<=end-h*.09 || !mask[y*w+x]) continue;
      for(let row=y+1;row<=end;row++) mask[row*w+x]=0;
    }
  }
  if(!studio) {
    // Remove thin bridges between a foot and the illustrated ground.
    for(let i=2*w;i<n-2*w;i++) {
      if(mask[i] && (!mask[i-2] || !mask[i+2] || !mask[i-2*w] || !mask[i+2*w])) barrier[i]=3;
    }
    for(let i=0;i<n;i++) if(barrier[i]===3) mask[i]=0;
  }
  return mask;
}

// Keep the subject and its adjacent disconnected details, discard stray
// borders, floor lines and small isolated background fragments.
function subject(mask:Uint8Array,w:number,h:number,queue:Int32Array) {
  const n=w*h,ids=new Int32Array(n);
  const parts=[];
  let largest=0;
  for(let start=0;start<n;start++) {
    if(!mask[start] || ids[start]) continue;
    const id=parts.length+1;
    let size=0,left=w,right=0,top=h,bottom=0;
    function add(i:number) {
      if(mask[i] && !ids[i]) {ids[i]=id;queue[size++]=i;}
    }
    add(start);
    for(let p=0;p<size;p++) {
      const i=queue[p], x=i%w, y=Math.floor(i/w);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(x>0) add(i-1);
      if(x<w-1) add(i+1);
      if(y>0) add(i-w);
      if(y<h-1) add(i+w);
    }
    parts.push({size,left,right,top,bottom});
    if(size>parts[largest].size) largest=parts.length-1;
  }
  const main=parts[largest];
  if(!main || main.size<n*.055 || main.size>n*.92) return;
  let {left,right,top,bottom}=main;
  const keep=parts.map(part=>{
    if(part!==main && (part.size<main.size*.025 || (part.top>main.top+(main.bottom-main.top)*.77 && part.right-part.left>2*(part.bottom-part.top)) || part.left>main.right+w*.1 ||
      part.right<main.left-w*.1 || part.top>main.bottom+h*.08 || part.bottom<main.top-h*.1)) return false;
    left=Math.min(part.left,left);right=Math.max(part.right,right);
    top=Math.min(part.top,top);bottom=Math.max(part.bottom,bottom);
    return true;
  });
  for(let i=0;i<n;i++) mask[i]=Number(!!keep[ids[i]-1]);
  return {left,top,width:right-left+1,height:bottom-top+1};
}

// Look for separate load-bearing columns over several rows. A tiny notch in
// a continuous base should not produce knees; don't animate a stray tail.
function supports(mask:Uint8Array,w:number,box:Omit<Silhouette,'supports'|'gait'>) {
  const {left,top,width,height}=box;
  const depths=new Int32Array(width);
  for(let x=0;x<width;x++) for(let y=height-1;y>=0;y--) {
    if(mask[(top+y)*w+x+left]) {depths[x]=y+1;break;}
  }
  const feet:number[]=[];
  let start=-1,last=-1;
  for(let x=0;x<=width;x++) {
    if(depths[x]>=height*.875) {
      if(start<0) start=x;
      last=x;
    } else if(start>=0 && (x===width || x-last>width*.035)) {
      if(last-start+1>=width*.05) feet.push((start+last+1)/(2*width));
      start=-1;
    }
  }
  return feet.length>=2 && feet.length<=4 && feet[0]<.48 && feet.at(-1)!>.52 ? feet : [];
}

export function isolateFigure(image:Pixels):Silhouette|undefined {
  const {width:w,height:h,data}=image;
  if(w<12 || h<12) return;
  const queue=new Int32Array(w*h);
  const mask=foreground(image,queue);
  // Trim very shallow, wide shadow tails on either side before measuring
  // proportions. A thin vertical tip still contributes its full height.
  const box=subject(mask,w,h,queue);
  if(!box || box.width<w*.12 || box.height<h*.18) return;
  const columns=new Uint16Array(w);
  for(let i=0;i<w*h;i++) if(mask[i]) columns[i%w]++;
  const min=box.height*.085;
  while(box.width>0 && columns[box.left]<min) {box.left++;box.width--;}
  while(box.width>0 && columns[box.left+box.width-1]<min) box.width--;
  if(box.width<w*.12) return;
  // A retained rectangular background is not a usable character.
  let area=0;
  for(let x=box.left;x<box.left+box.width;x++) area+=columns[x];
  if(area>box.width*box.height*.975) return;
  // Restore narrow breaks in soft outlines on broad, solid shapes. Leave
  // open frames and the gaps under multi-legged poses alone.
  if(box.width>box.height*1.5 && area>box.width*box.height*.67) {
    for(let x=box.left;x<box.left+box.width;x++) {
      let last=-1;
      for(let y=box.top;y<box.top+box.height;y++) if(mask[y*w+x]) {
        if(last>=0 && y-last<box.height*.28) {
          for(let row=last+1;row<y;row++) mask[row*w+x]=1;
        }
        last=y;
      }
    }
  }
  const feet=supports(mask,w,box);
  for(let i=0;i<mask.length;i++) {
    if(!mask[i]) data[i*4+3]=0;
    else if(!mask[i-1] || !mask[i+1] || !mask[i-w] || !mask[i+w]) data[i*4+3]*=.56;
  }
  return {...box,supports:feet,gait:feet.length?'stride':box.width>box.height*1.5?'glide':'rock'};
}
