// The same inverse map drives the preview grid and resampling in the worker.
// Corners in clockwise order. Five quadratic offsets control bends in the cloth.
export const handles=[[0,0],[1,0],[1,1],[0,1],[.5,0],[1,.5],[.5,1],[0,.5],[.5,.5]];
export function makeGrid(points){
  const [[x,y],[bx,by],[cx,cy],[dx,dy]]=points;
  const a=bx-cx,b=dx-cx,c=x-bx+cx-dx,d=by-cy,e=dy-cy,f=y-by+cy-dy;
  const det=a*e-d*b,g=(c*e-f*b)/det,h=(a*f-d*c)/det;
  const ax=bx-x+bx*g,ay=by-y+by*g,ex=dx-x+dx*h,ey=dy-y+dy*h;
  const delta=points.slice(4);
  const [top,right,bottom,left,mid]=delta;
  return function map(u,v,xy=[0,0]){
    const z=1/(1+g*u+h*v),U=4*u*(1-u),V=4*v*(1-v);
    xy[0]=(x+ax*u+ex*v)*z;
    xy[1]=(y+ay*u+ey*v)*z;
    for(let k=0;k<2;k++)xy[k]+=U*((1-v)*top[k]+v*bottom[k])+V*((1-u)*left[k]+u*right[k])+U*V*mid[k];
    return xy;
  };
}
export function valid(map){
  for(let i=0;i<=12;i++)for(let j=0;j<=12;j++){
    const u=i/12,v=j/12,[x,y]=map(u,v),[a,b]=map(u+.001,v),[c,d]=map(u,v+.001);
    if(!((a-x)*(d-y)-(b-y)*(c-x)>1e-9&&x>=-.00001&&x<=1.00001&&y>=-.00001&&y<=1.00001))return false;
  }
  return true;
}
export function size(w,h,mode,points){
  let W=w,H=h;
  if(mode==='shirt'){
    function dist(i,j){return Math.hypot((points[i][0]-points[j][0])*w,(points[i][1]-points[j][1])*h)}
    W=(dist(0,1)+dist(2,3))/2;H=(dist(0,3)+dist(1,2))/2;
  }
  const cap=mode==='art'?1536:2048,k=Math.min(1,cap/Math.max(W,H));
  return [Math.max(1,Math.round(W*k)),Math.max(1,Math.round(H*k))];
}
export function rectify(src,points){
  const {w:W,h:H}=src,[w,h]=size(W,H,'shirt',points),map=makeGrid(points);
  if(!valid(map)||Math.min(w,h)<8)throw Error('Chọn vùng in rộng hơn và giữ các góc theo đúng thứ tự.');
  const pixels=new Uint8ClampedArray(src.buf),out=new Uint8ClampedArray(w*h*4),xy=[0,0];
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    map((i+.5)/w,(j+.5)/h,xy);
    const x=Math.max(0,Math.min(W-1,xy[0]*W-.5)),y=Math.max(0,Math.min(H-1,xy[1]*H-.5));
    const a=x|0,b=y|0,dx=x-a,dy=y-b;
    const l=4*(a+b*W),r=l+(a<W-1?4:0),t=b<H-1?4*W:0,m=4*(j*w+i);
    const p=(1-dx)*(1-dy)*pixels[l+3],q=dx*(1-dy)*pixels[r+3],s=(1-dx)*dy*pixels[l+t+3],z=dx*dy*pixels[r+t+3],alpha=p+q+s+z;
    if(alpha>0)for(let k=0;k<3;k++)out[m+k]=(p*pixels[l+k]+q*pixels[r+k]+s*pixels[l+t+k]+z*pixels[r+t+k])/alpha;
    out[m+3]=alpha;
  }
  return {w,h,buf:out.buffer};
}
