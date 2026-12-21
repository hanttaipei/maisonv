/* MaisonV Redraw B. The three neural output heads share one convolutional backbone.
   Draw grain and light direction belong to the input, so every tile stays aligned. */
export async function redrawCreative(input,opt={},progress=()=>{}){
  const {w,h,buf}=input;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||Math.max(w,h)>1536||
      !buf||buf.byteLength!==4*w*h)throw Error('Ảnh đầu vào cho chế độ vẽ lại không hợp lệ.');
  const strength=Number.isFinite(opt.strength)?Math.min(1,Math.max(0,opt.strength)):1;
  const style=opt.style===2?2:opt.style===1?1:0;
  const src=new Uint8ClampedArray(buf),out=src.slice();
  progress(0);
  if(!strength){progress(1);return {w,h,buf:out.buffer};}
  const net=await loadNet('b.onnx');
  progress(.04);
  const T=192,P=9,S=T-2*P,N=T*T,M=Math.ceil(w/S)*Math.ceil(h/S);
  const x=new Float32Array(6*N);
  let state=(opt.seed>>>0)||1;
  function random(){
    state=(state+0x6d2b79f5)>>>0;
    let z=Math.imul(state^(state>>>15),state|1);
    z^=z+Math.imul(z^(z>>>7),z|61);
    return ((z^(z>>>14))>>>0)/4294967296;
  }
  const tau=2*Math.PI,theta=.34+.73*random(),c=Math.cos(theta),s=Math.sin(theta);
  const k=tau/(5+4*random()),kk=k*(.76+.50*random()),u0=random()*tau,v0=random()*tau;
  let done=0;
  for(let ty=0;ty<h;ty+=S)for(let tx=0;tx<w;tx+=S){
    const cw=Math.min(S,w-tx),ch=Math.min(S,h-ty);
    let visible=false;
    for(let j=0;j<T;j++){
      const gy=ty+j-P,row=Math.max(0,Math.min(h-1,gy))*w;
      for(let i=0;i<T;i++){
        const gx=tx+i-P,q=4*(row+Math.max(0,Math.min(w-1,gx))),n=j*T+i,a=src[q+3];
        if(a)visible=true;
        x[n]=a?src[q]/255:0;
        x[N+n]=a?src[q+1]/255:0;
        x[2*N+n]=a?src[q+2]/255:0;
        x[3*N+n]=a/255;
        const u=(gx*c+gy*s)*k+u0,v=(gy*c-gx*s)*kk+v0;
        x[4*N+n]=.5+.5*Math.sin(u+.21*Math.sin(.5*v));
        x[5*N+n]=.5+.5*Math.cos(v+.21*Math.cos(.5*u));
      }
    }
    if(visible){
      const feed=new self.ort.Tensor('float32',x,[1,6,T,T]);
      const outputs=await net.run({art:feed});
      const y=outputs.styles.data;
      for(let j=0;j<ch;j++){
        let d=4*((ty+j)*w+tx),n=style*3*N+(j+P)*T+P;
        for(let i=0;i<cw;i++,d+=4,n++){
          if(!src[d+3])continue;
          for(let ch=0;ch<3;ch++){
            const base=src[d+ch],paint=255*Math.max(0,Math.min(1,y[n+N*ch]));
            out[d+ch]=base+(paint-base)*strength;
          }
        }
      }
      if(outputs.styles.dispose)outputs.styles.dispose();
      if(feed.dispose)feed.dispose();
    }
    progress(.04+.96*(++done/M));
  }
  return {w,h,buf:out.buffer};
}
