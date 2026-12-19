// Estimate visible articulation from the audible PCM, never the microphone.
// 32 ms of 24 kHz mono, low-pass and decimate to 8 kHz for a speech envelope.
const N=256, order=10;
const windowWeights=Float64Array.from({length:N},(_,i)=>.54-.46*Math.cos(2*Math.PI*i/(N-1)));
const bins=Array.from({length:66},(_,i)=>{
  const w=2*Math.PI*i*50/8000;
  return Array.from({length:order+1},(_,j)=>[Math.cos(w*j),Math.sin(w*j)]);
});
const unit=(value:number)=>Math.min(1,Math.max(0,value));

export function articulationReader(){
  const signal=new Float64Array(N),correlation=new Float64Array(order+1);
  const a=new Float64Array(order+1),last=a.slice(),spectrum=new Float64Array(bins.length);
  // A rounded glide can retain lip rounding even as the strongest upper
  // resonance moves up. Track that transition in seconds, not render frames.
  let roundedAt=-Infinity,glideUntil=-Infinity;
  return (pcm:Float32Array,time=Infinity):[number,number]=>{
    function release(){
      roundedAt=glideUntil=-Infinity;
    }
    let energy=0,previous=0,crossings=0;
    for(let i=0;i<N;i++){
      const j=i*3,x=((pcm[j]??0)+2*(pcm[j+1]??0)+(pcm[j+2]??0))*.25;
      energy+=x*x;
      if(x*previous<0)crossings++;
      signal[i]=(x-.96*previous)*windowWeights[i];
      previous=x;
    }
    const rms=Math.sqrt(energy/N);
    if(rms<.003){release();return [0,1];}
    // Fricatives are narrow, even at high volume.
    if(crossings>N*.35){release();return [.14,1.06];}
    for(let lag=0;lag<=order;lag++){
      let r=0;
      for(let i=lag;i<N;i++)r+=signal[i]*signal[i-lag];
      correlation[lag]=r;
    }
    // Levinson-Durbin recursion. Estimate the first two resonances, not pitch.
    a.fill(0);a[0]=1;
    let error=correlation[0]*1.001+1e-10;
    for(let i=1;i<=order;i++){
      let r=correlation[i];
      for(let j=1;j<i;j++)r+=a[j]*correlation[i-j];
      const k=Math.max(-.999,Math.min(.999,-r/error));
      last.set(a);a[i]=k;
      for(let j=1;j<i;j++)a[j]=last[j]+k*last[i-j];
      error*=1-k*k;
    }
    for(let i=0;i<bins.length;i++){
      let real=0,imag=0;
      for(let j=0;j<=order;j++){
        real+=a[j]*bins[i][j][0];imag+=a[j]*bins[i][j][1];
      }
      spectrum[i]=1/(real*real+imag*imag+1e-8);
    }
    function peak(lo:number,hi:number){
      let best=lo;
      for(let i=lo+1;i<=hi;i++)if(spectrum[i]>spectrum[best])best=i;
      return best;
    }
    let first=peak(4,20);
    for(let i=4;i<first;i++){
      if(spectrum[i]>=spectrum[i-1] && spectrum[i]>spectrum[i+1] && spectrum[i]>.08*spectrum[first]){
        first=i;break;
      }
    }
    const second=peak(Math.max(14,first+6),62);
    // A strong low nasal resonance with little oral energy indicates closure.
    const ratio=spectrum[second]/spectrum[first];
    if(first<=7 && second<32 && ratio<.035 && !(time-roundedAt<.08 && second<=16)){
      release();return [0,.96];
    }
    const jaw=unit((first-6)/11);
    const spread=unit((second-18)/28);
    const power=unit((rms-.003)*60);
    let width=.54+.64*spread+.12*jaw;
    if(first>10 || crossings>36)release();
    else if(second<=22 && ratio>.035)roundedAt=time;
    else if(second>42 && ratio<.08 && time-roundedAt<.07)glideUntil=time+.19;
    if(time<glideUntil && second>42 && crossings<24)width=.71;
    return [(.21+.77*jaw)*Math.sqrt(power),width];
  };
}
