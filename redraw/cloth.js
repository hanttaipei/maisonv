// Rectified shirt photograph -> straight RGBA. No canvas or external runtime needed.
export async function extractPrint(input, opt = {}, progress = () => {}) {
  const {w, h, buf} = input, n = w*h;
  const src = new Uint8ClampedArray(buf);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w<1 || h<1 ||
      w>2048 || h>2048 || src.length!==4*n) throw new Error('Ảnh cắt không hợp lệ.');
  const unit = v => Math.min(1, Math.max(0,v));
  const tol=unit(opt.tolerance ?? .42), clean=unit(opt.clean ?? .65), light=unit(opt.light ?? .6);
  const lum=(r,g,b)=>(r*77+g*150+b*29)/256;
  const ramp=v=>{v=unit(v);return v*v*(3-2*v)};
  progress(0);

  // Sample four inset rings. Prefer a dense colour cluster over a channel median
  // across unrelated colours: a corner or part of a sleeve can cross the crop.
  function estimate() {
    const samples=[];
    function sample(x,y) {
      const k=4*(Math.min(h-1,Math.max(0,y))*w+Math.min(w-1,Math.max(0,x)));
      if (src[k+3]>=160) samples.push([src[k],src[k+1],src[k+2]]);
    }
    for(const f of [.003,.015,.032,.055]) {
      const sx=Math.floor(f*w),sy=Math.floor(f*h);
      for(let t=0;t<48;t++) {
        const x=Math.floor((t+.5)*w/48),y=Math.floor((t+.5)*h/48);
        sample(x,sy);sample(x,h-1-sy);sample(sx,y);sample(w-1-sx,y);
      }
    }
    if(!samples.length) return [0,0,0];
    let best=0, center=samples[0];
    for(let j=0;j<samples.length;j+=5) {
      const [r,g,b]=samples[j], q=14+.126*lum(r,g,b);
      let sum=0;
      for(const c of samples) {
        const d=(c[0]-r)**2+(c[1]-g)**2+(c[2]-b)**2;
        sum+=Math.max(0,1-d/(3*q*q));
      }
      if(sum>best){best=sum;center=samples[j]}
    }
    const [r,g,b]=center, limit=3*(17+.22*lum(r,g,b))**2;
    const near=samples.filter(c=>(c[0]-r)**2+(c[1]-g)**2+(c[2]-b)**2<=limit);
    return center.map((_,j)=>near.map(c=>c[j]).sort((a,b)=>a-b)[near.length>>1]);
  }
  const [R,G,B]=opt.color || estimate(), L=lum(R,G,B);
  const ar=(R-L)/(L+14),ag=(G-L)/(L+14),ab=(B-L)/(L+14);
  progress(.05);

  // Separable bilateral filtering keeps narrow strokes while suppressing weave.
  function smooth(a,b,vertical) {
    const step=vertical?4*w:4, len=vertical?h:w;
    const k=1/(3*(9+23*clean)**2), radius=clean>.25?2:1;
    for(let i=0;i<n;i++) {
      const p=i*4, x=vertical?Math.floor(i/w):i%w;
      const r=a[p],g=a[p+1],z=a[p+2];
      let sr=0,sg=0,sb=0,sw=1;
      for(let j=-radius;j<=radius;j++) {
        if(!j || x+j<0 || x+j>=len)continue;
        const t=p+step*j,dr=a[t]-r,dg=a[t+1]-g,db=a[t+2]-z;
        const q=(dr*dr+dg*dg+db*db)*k;
        const weight=(Math.abs(j)===1 ? .83 : .39)*a[t+3]/(255*(1+q*q));
        sw+=weight;sr+=dr*weight;sg+=dg*weight;sb+=db*weight;
      }
      const strength=Math.min(1,clean*1.3)/sw;
      b[p]=r+sr*strength;b[p+1]=g+sg*strength;b[p+2]=z+sb*strength;b[p+3]=a[p+3];
    }
  }
  const out=new Uint8ClampedArray(4*n), rgb=clean?new Uint8ClampedArray(4*n):src;
  if(clean){smooth(src,out,false);progress(.16);smooth(out,rgb,true)}
  progress(.27);

  // Recover illumination from likely cloth. Model hue as cloth reflectance
  // plus a neutral pedestal. Fill occluded cells from coarser neighbourhoods.
  const cell=Math.max(3,Math.ceil(Math.max(w,h)/232));
  const nx=Math.ceil(w/cell), ny=Math.ceil(h/cell), stride=nx+1, m=(ny+1)*stride;
  const wt=new Float64Array(m),sum=new Float64Array(m),sqsum=new Float64Array(m);
  const chroma=7+20*tol, lowSpan=(.24+.47*tol)*L+9+10*tol;
  const highSpan=(.21+.38*tol)*L+11+15*tol;
  for(let y=0;y<h;y++) {
    const row=(1+Math.floor(y/cell))*stride+1;
    for(let x=0;x<w;x++) {
      const k=4*(y*w+x),r=rgb[k],g=rgb[k+1],b=rgb[k+2],v=lum(r,g,b);
      const t=v+14,dc=Math.max(Math.abs(r-v-ar*t),Math.abs(g-v-ag*t),Math.abs(b-v-ab*t));
      const dy=(v-L)/(v<L?lowSpan:highSpan);
      const s=unit(1-dy*dy)*unit(1-(dc/chroma)**2)*rgb[k+3]/255;
      const j=row+Math.floor(x/cell);
      wt[j]+=s;sum[j]+=s*v;sqsum[j]+=s*v*v;
    }
  }
  // Do not learn an isolated grey print as a new illumination level. Accept
  // shaded cloth through gradual changes, stopping at sharp tonal boundaries.
  const trusted=new Uint8Array(m), queue=new Int32Array(m);
  const jump=6+tol*11+.022*L;
  let used=0;
  for(let y=1;y<=ny;y++)for(let x=1;x<=nx;x++) {
    const i=y*stride+x,q=wt[i];
    if(q<.07*cell*cell){wt[i]=sum[i]=0;continue}
    const v=sum[i]/q,variance=sqsum[i]/q-v*v;
    if(variance>jump*jump*.56){wt[i]=sum[i]=0;continue}
    if(x===1||y===1||x===nx||y===ny||Math.abs(v-L)<jump){
      trusted[i]=1;queue[used++]=i;
    }
  }
  function accept(i,v){
    if(wt[i]>0&&!trusted[i]&&Math.abs(sum[i]/wt[i]-v)<jump){
      trusted[i]=1;queue[used++]=i;
    }
  }
  for(let j=0;j<used;j++) {
    const i=queue[j],v=sum[i]/wt[i];
    accept(i-1,v);accept(i+1,v);accept(i-stride,v);accept(i+stride,v);
  }
  for(let y=1;y<=ny;y++)for(let x=1;x<=nx;x++) {
    const i=y*stride+x;
    if(!trusted[i])wt[i]=sum[i]=0;
    wt[i]+=wt[i-1]+wt[i-stride]-wt[i-stride-1];
    sum[i]+=sum[i-1]+sum[i-stride]-sum[i-stride-1];
  }
  const grid=new Float32Array(nx*ny);
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++) {
    let v=L;
    for(const radius of [81,27,9,3,1]) {
      const x0=Math.max(0,x-radius),x1=Math.min(nx,x+radius+1);
      const y0=Math.max(0,y-radius),y1=Math.min(ny,y+radius+1);
      const a=y0*stride+x0,b=y0*stride+x1,c=y1*stride+x0,d=y1*stride+x1;
      const q=wt[d]-wt[b]-wt[c]+wt[a];
      if(q<1)continue;
      const mean=(sum[d]-sum[b]-sum[c]+sum[a])/q;
      const trust=ramp(q/((x1-x0)*(y1-y0)*cell*cell*.35));
      v+=trust*(mean-v);
    }
    grid[y*nx+x]=v;
  }
  progress(.39);

  const level=new Float32Array(n), matte=new Uint8Array(n);
  const cutoff=2.2+tol*(20+L*.057)+clean*2.5, feather=4+tol*13;
  for(let y=0;y<h;y++) {
    const py=Math.max(0,(y+.5)/cell-.5),a=Math.floor(py),b=Math.min(a+1,ny-1),fy=py-a;
    for(let x=0;x<w;x++) {
      const px=Math.max(0,(x+.5)/cell-.5),c=Math.floor(px),d=Math.min(c+1,nx-1),fx=px-c;
      const v0=grid[a*nx+c]*(1-fx)+grid[a*nx+d]*fx;
      const v1=grid[b*nx+c]*(1-fx)+grid[b*nx+d]*fx;
      const base=v0*(1-fy)+v1*fy, i=y*w+x,p=i*4;
      level[i]=base;
      const r=rgb[p],g=rgb[p+1],z=rgb[p+2],v=lum(r,g,z),delta=v-base;
      const q=base+14+Math.min(highSpan,Math.max(-lowSpan,delta));
      const dc=Math.max(Math.abs(r-v-ar*q),Math.abs(g-v-ag*q),Math.abs(z-v-ab*q));
      const dist=Math.max(Math.abs(delta)*.91,dc*1.22);
      matte[i]=rgb[p+3]?Math.round(255*ramp((dist-cutoff)/feather)):0;
    }
  }
  progress(.51);

  // Optionally limit removal to connected cloth, rescuing holes inside artwork.
  if(opt.keepInside) {
    const seen=new Uint8Array(n),q=new Int32Array(n);
    let end=0;
    function push(i){if(!seen[i]&&matte[i]<213){seen[i]=1;q[end++]=i}}
    for(let j=0;j<w;j++){push(j);push(n-w+j)}
    for(let j=0;j<n;j+=w){push(j);push(j+w-1)}
    for(let j=0;j<end;j++) {
      const i=q[j],x=i%w;
      if(x)push(i-1);if(x<w-1)push(i+1);if(i>=w)push(i-w);if(i<n-w)push(i+w);
    }
    for(let j=0;j<n;j++)if(!seen[j]&&rgb[4*j+3])matte[j]=255;
  }
  progress(.58);
  // Save unfiltered confidence for edge reconstruction. Remove tiny fabric
  // outliers only if there is little support in the 8 surrounding pixels.
  const confidence=matte.slice();
  for(let y=1;y+1<h;y++)for(let x=1;x+1<w;x++) {
    const i=y*w+x;
    if(!matte[i])continue;
    const count=matte[i-w-1]+matte[i-w]+matte[i-w+1]+matte[i-1]+matte[i+1]+matte[i+w-1]+matte[i+w]+matte[i+w+1];
    if(count<430)confidence[i]=Math.round(matte[i]*ramp((count+115*(1-clean))/375));
  }
  progress(.65);

  // Estimate partially covered edge pixels from a nearby solid ink sample.
  // Project along the cloth-to-ink direction, then undo the cloth contribution.
  for(let y=0;y<h;y++) {
    if((y&127)===0)progress(.65+.34*y/h);
    for(let x=0;x<w;x++) {
      const i=y*w+x,p=i*4,t=confidence[i];
      if(!t){out[p]=out[p+1]=out[p+2]=out[p+3]=0;continue}
      const v=level[i],r=rgb[p],g=rgb[p+1],b=rgb[p+2];
      const br=v+ar*(v+14),bg=v+ag*(v+14),bb=v+ab*(v+14);
      const dr=r-br,dg=g-bg,db=b-bb;
      let alpha=t/255,rr=r,gg=g,zz=b;
      const boundary=t<255 || (x>0 && confidence[i-1]<200) ||
        (x+1<w && confidence[i+1]<200) || (y>0 && confidence[i-w]<200) ||
        (y+1<h && confidence[i+w]<200) || (x>1 && confidence[i-2]<120) ||
        (x+2<w && confidence[i+2]<120) || (y>1 && confidence[i-2*w]<120) ||
        (y+2<h && confidence[i+2*w]<120);
      if(boundary) {
        const sq=dr*dr+dg*dg+db*db,dy=lum(dr,dg,db);
        let cost=0,frac=1,fr=dr,fg=dg,fb=db,fringe=0;
        for(let a=-2;a<=2;a++)for(let j=-2;j<=2;j++){
          if(x+j<0||x+j>=w||y+a<0||y+a>=h)continue;
          const m=i+a*w+j;
          if(confidence[m]!==255)continue;
          const k=4*m,u=rgb[k]-br,s=rgb[k+1]-bg,z=rgb[k+2]-bb;
          const len=u*u+s*s+z*z;
          if(len<sq*1.14 || len<400)continue;
          // JPEG chroma can spill outside the true edge even where the luma
          // is unchanged. Require a matching, stronger chroma just inside.
          const ly=lum(u,s,z);
          if(clean>0 && Math.abs(dy)<cutoff*1.25 && Math.abs(ly)>44) {
            const c0=(dr-dy)**2+(dg-dy)**2+(db-dy)**2;
            const c1=(u-ly)**2+(s-ly)**2+(z-ly)**2;
            const xy=(dr-dy)*(u-ly)+(dg-dy)*(s-ly)+(db-dy)*(z-ly);
            if(c1>4*c0 && xy>0 && xy*xy>.79*c1*c0){
              fringe=Math.max(fringe,ramp(1-Math.abs(dy)/(cutoff*1.25))*Math.min(1,clean*1.5));
            }
          }
          const dot=dr*u+dg*s+db*z;
          if(dot<=0)continue;
          const score=dot*dot/(sq*len);
          if(score<.73)continue;
          const rank=(score-.7)*Math.sqrt(len)/(1+.095*(a*a+j*j));
          if(rank>cost){
            cost=rank;fr=u;fg=s;fb=z;
            frac=unit((dot+2*ly*dy)/(len+2*ly*ly));
          }
        }
        if(cost) {
          alpha=Math.min(alpha,frac);
          const blend=unit((1-frac)*1.5);
          const factor=1/Math.max(.08,frac);
          rr=br+fr*blend+dr*factor*(1-blend);
          gg=bg+fg*blend+dg*factor*(1-blend);
          zz=bb+fb*blend+db*factor*(1-blend);
        }
        alpha*=1-fringe;
      }
      // Bound the correction in dark fabric where the inferred gain is noisy.
      const gain=1+light*Math.max(-.28,Math.min(.40,(L-v)/(v+21)));
      out[p]=rr*gain;out[p+1]=gg*gain;out[p+2]=zz*gain;
      out[p+3]=alpha*src[p+3];
    }
  }
  progress(1);
  return {w,h,buf:out.buffer};
}
