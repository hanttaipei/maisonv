// Save only untouched tiles under each stroke. A large print never needs a
// second full-size undo canvas, and the original photo remains unchanged.
export function touchup(frame,$){
  let image,reference,tool='',stroke=null,history=[],bytes=0;
  const side=128,limit=24*1024*1024;
  function select(name){
    tool=name;
    for(const id of ['Erase','Bring'])$(id).setAttribute('aria-pressed',String(tool===id));
    frame.classList.toggle('painting',!!tool);
    $('Radius').hidden=!tool;
    $('Undo').disabled=!history.length;
  }
  $('Erase').onclick=()=>select(tool==='Erase'?'':'Erase');
  $('Bring').onclick=()=>select(tool==='Bring'?'':'Bring');
  function undo(){
    if(!history.length||stroke)return;
    const ctx=image.getContext('2d');
    for(const {x,y,data} of history.pop().values()){
      ctx.putImageData(data,x,y);bytes-=data.data.byteLength;
    }
    select(tool);
  }
  $('Undo').onclick=undo;
  function paint(e){
    const box=frame.getBoundingClientRect(),w=image.width,h=image.height,ctx=image.getContext('2d');
    const x=w*(e.clientX-box.left)/box.width,y=h*(e.clientY-box.top)/box.height;
    const r=+$('Radius').value*w/box.width/2;
    const a=stroke.x??x,b=stroke.y??y;
    const x0=Math.max(0,Math.floor((Math.min(a,x)-r-1)/side)),y0=Math.max(0,Math.floor((Math.min(b,y)-r-1)/side));
    const x1=Math.min(w-1,Math.max(a,x)+r+1),y1=Math.min(h-1,Math.max(b,y)+r+1);
    const tiles=stroke.tiles;
    for(let i=x0*side;i<=x1;i+=side)for(let j=y0*side;j<=y1;j+=side){
      const key=j*w+i;
      if(!tiles.has(key)){
        const data=ctx.getImageData(i,j,Math.min(side,w-i),Math.min(side,h-j));
        tiles.set(key,{x:i,y:j,data});bytes+=data.data.byteLength;
      }
    }
    ctx.save();ctx.beginPath();
    const angle=Math.atan2(y-b,x-a);
    ctx.arc(a,b,r,angle+Math.PI/2,angle+1.5*Math.PI);
    ctx.arc(x,y,r,angle-Math.PI/2,angle+Math.PI/2);ctx.closePath();
    ctx.clip();ctx.clearRect(0,0,w,h);
    if(tool==='Bring')ctx.drawImage(reference,0,0,w,h);
    ctx.restore();stroke.x=x;stroke.y=y;
  }
  function finish(){
    if(!stroke)return;
    history.push(stroke.tiles);stroke=null;
    while(history.length>1&&(history.length>20||bytes>limit)){
      for(const {data} of history.shift().values())bytes-=data.data.byteLength;
    }
    select(tool);
  }
  frame.addEventListener('pointerdown',e=>{
    if(!tool||!image||stroke||e.button!==0)return;
    frame.setPointerCapture(e.pointerId);
    stroke={id:e.pointerId,tiles:new Map()};paint(e);
  });
  frame.addEventListener('pointermove',e=>{if(tool&&stroke?.id===e.pointerId)paint(e)});
  frame.addEventListener('lostpointercapture',e=>{if(stroke?.id===e.pointerId)finish()});
  function sync(out,ref,visible){
    if(image!==out){
      history=[];stroke=null;bytes=0;image=out;reference=ref;
      select('');
    }
    if(!visible){finish();select('')}
    $('Retouch').hidden=!visible;
  }
  select('');
  return {sync,undo,off:()=>{finish();select('')}};
}
