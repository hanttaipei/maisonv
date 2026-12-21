/* Restore missing opacity; use only existing local ink for colour. */
export async function repair(input,amount,progress=()=>{}){
  const {w,h,buf}=input;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>2048||h>2048||
     !buf||buf.byteLength!==w*h*4)throw Error('Ảnh cần vá phải có cạnh dài tối đa 2048 px.');
  const src=new Uint8ClampedArray(buf),out=src.slice();
  const strength=Math.max(0,Math.min(1,Number(amount)||0));
  const done=()=>{progress(1);return {w,h,buf:out.buffer};};
  progress(0);
  if(!strength)return done();
  let lo=255,hi=0;
  for(let q=3;q<src.length;q+=4){lo=Math.min(lo,src[q]);hi=Math.max(hi,src[q]);}
  if(lo===255||hi-lo<16)return done();
  const net=await self.loadNet('repair.onnx');
  const T=192,P=7,S=T-2*P,tiles=Math.ceil(w/S)*Math.ceil(h/S);
  const plane=new Float32Array(T*T);
  let count=0;
  progress(.05);
  function gap(i,d){
    return plane[i-d]<.09&&plane[i+d]<.09&&plane[i-d*2]<.12&&plane[i+d*2]<.12;
  }
  for(let ty=0;ty<h;ty+=S)for(let tx=0;tx<w;tx+=S){
    const cw=Math.min(w-tx,S),ch=Math.min(h-ty,S);
    let rangeLo=255,rangeHi=0;
    for(let j=0;j<T;j++){
      const row=w*Math.min(h-1,Math.max(0,ty+j-P));
      for(let i=0;i<T;i++){
        const a=src[4*(row+Math.min(w-1,Math.max(0,tx+i-P)))+3];
        rangeLo=Math.min(a,rangeLo);rangeHi=Math.max(a,rangeHi);
        plane[j*T+i]=a/255;
      }
    }
    if(rangeHi>rangeLo){
      const feed=new self.ort.Tensor('float32',plane,[1,1,T,T]);
      const res=await net.run({alpha:feed});
      const add=res.missing.data;
      for(let j=0;j<ch;j++)for(let i=0;i<cw;i++){
        const x=tx+i,y=ty+j,d=4*(y*w+x),old=src[d+3],k=(P+j)*T+P+i;
        if(old===255||add[k]<.012)continue;
        if(old<20&&(gap(k,1)||gap(k,T)||gap(k,T+1)||gap(k,T-1)))continue;
        let best=0,r=0,g=0,b=0,sum=0;
        for(let radius=1;radius<=4;radius++){
          for(let v=-radius;v<=radius;v++)for(let u=-radius;u<=radius;u++){
            if(Math.max(Math.abs(u),Math.abs(v))!==radius||x+u<0||x+u>=w||y+v<0||y+v>=h)continue;
            const q=d+4*(u+w*v),a=src[q+3];
            if(a<24)continue;
            best=Math.max(a,best);
            const weight=a*a*a/(u*u+v*v);
            r+=weight*src[q];g+=weight*src[q+1];b+=weight*src[q+2];sum+=weight;
          }
          if(best>=169||best>old+72)break;
        }
        if(!sum||best<72)continue;
        const cap=Math.min(255,best*1.11),a=Math.min(cap,old+255*add[k]);
        if(a<=old)continue;
        const fixed=old+(a-old)*strength;
        out[d+3]=fixed;
        // Premultiplied interpolation keeps the surviving ink intact.
        if(old<196){
          const t=(fixed-old)/fixed;
          out[d]=src[d]+(r/sum-src[d])*t;
          out[d+1]=src[d+1]+(g/sum-src[d+1])*t;
          out[d+2]=src[d+2]+(b/sum-src[d+2])*t;
        }
      }
      if(feed.dispose)feed.dispose();
      if(res.missing.dispose)res.missing.dispose();
    }
    count++;
    if(count<tiles)progress(.05+.95*count/tiles);
  }
  return done();
}
