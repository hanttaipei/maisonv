import {markup} from './layout.js?v=2';
import {touchup} from './touchup.js';
import {size,handles,makeGrid,valid} from './warp.js';

const url=path=>new URL(path,import.meta.url).href;
const names={
  restore:['Phục hồi ảnh','Làm sạch nhiễu và dựng lại nét chữ, logo theo bản gốc. Giữ nền trong nếu ảnh đã tách nền.'],
  shirt:['Lấy hình in','Kéo bốn góc quanh hình in, chừa một viền vải trống để nhận màu áo và sửa phối cảnh.'],
  art:['Vẽ lại','Đổi nét và chất liệu trên bố cục gốc. Giảm mức sáng tạo nếu chữ nhỏ bị mất nét.']
};
const clamp=(v,hi=1)=>Math.max(0,Math.min(hi,v));
const makeCanvas=(w,h,buf)=>{
  const c=document.createElement('canvas');c.width=w;c.height=h;
  if(buf)c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf),w,h),0,0);
  return c;
};
const samplePoints=[[.260074,.210184],[.739754,.219443],[.759274,.699997],[.243754,.682376],[.004263,-.000543],[.000157,.009728],[.004385,-.000395],[-.000384,.01029],[-.00254,-.000945]];
const zero=()=>Array.from({length:5},()=>[0,0]);
const initial=()=>[[.13,.13],[.87,.13],[.87,.87],[.13,.87],...zero()];
const dims=(w,h)=>`${w} × ${h} px`;

export function mount(root,api){
  root.innerHTML=markup;
  const $=id=>root.querySelector('#rd'+id);
  const all=selector=>Array.from(root.querySelectorAll(selector));
  const kindButtons=all('[data-kind]'),scaleButtons=all('[data-scale]'),viewButtons=all('[data-view]');
  const frame=$('Frame'),guide=$('Guide'),viewport=$('Viewport');
  const brush=touchup(frame,$);
  const css=document.createElement('link');css.rel='stylesheet';css.href=url('studio.css?v=2');
  document.head.append(css);
  let mode='restore',view='source',zoom=1,split=.5,seed=1,scale=2;
  let filename='',source=null,original='',orig=[0,0],result=null,reference=null;
  let manual=null,picking=false,points=initial(),drag=null,loading=0,busy=false,stopJob=null;
  let isDemo=false,alpha=false,decoding=false,demoLoading=false,taken=null;
  // cur: the version on screen; prev: the one it replaced; kept: what each other mode was left with.
  let cur=null,prev=null,count=0;
  const kept=new Map();
  const setText=(id,t)=>{$(id).textContent=t};
  const percent=id=>+$(id).value/100;
  const show=(id,yes)=>{$(id).hidden=!yes};
  const pressed=(b,val)=>b.setAttribute('aria-pressed',String(val));
  const message=(t='',error=false,quiet=false)=>{
    $('Msg').setAttribute('aria-live',quiet?'off':'polite');setText('Msg',t);$('Msg').classList.toggle('error',error);
  };
  const paint=r=>{r.style.setProperty('--p',r.value+'%');r.previousElementSibling.value=r.value+'%';r.setAttribute('aria-valuetext',r.value+'%')};
  const controls=['Smooth','Repair','Protect','Remove','Mesh','Clean','Light','Tol','Inside','Style','Strength'];
  function settings(){
    const o={};
    for(const id of controls){const e=$(id);o[id]=e.type==='checkbox'?e.checked:e.value}
    return {o,scale,manual,seed,points:points.map(p=>p.slice())};
  }
  function restoreSettings(s){
    for(const id of controls){
      const e=$(id);
      if(e.type==='checkbox')e.checked=s.o[id];else{e.value=s.o[id];if(e.type==='range')paint(e)}
    }
    ({scale,manual,seed}=s);points=s.points.map(p=>p.slice());
  }
  // Everything a run of this mode depends on: a slider put back where it was changes nothing.
  function recipe(){
    const cut=[percent('Tol'),$('Inside').checked,manual];
    if(mode==='art')return JSON.stringify([scale,$('Style').value,percent('Strength'),seed]);
    if(mode==='shirt')return JSON.stringify([scale,percent('Clean'),percent('Light'),points,cut]);
    const remove=$('Remove').checked;
    return JSON.stringify([scale,percent('Smooth'),alpha||remove?percent('Repair'):0,$('Protect').checked,remove&&cut]);
  }
  const stale=()=>!!cur&&recipe()!==cur.recipe;
  function use(version){cur=version;result=cur?cur.result:null;reference=cur?cur.reference:null}
  function free(version){
    if(version)for(const c of [version.result,version.reference])if(c&&c!==source)c.width=c.height=0;
  }
  // Versions not on screen take memory too: the newest that fit are kept, the rest is let go.
  function trim(){
    let room=api.touch?16e6:64e6;
    const fits=v=>{
      if(!v)return null;
      room-=v.result.width*v.result.height+(v.reference===source?0:v.reference.width*v.reference.height);
      if(room>=0)return v;
      free(v);return null;
    };
    prev=fits(prev);
    for(const k of [...kept.values()].reverse()){k.cur=fits(k.cur);k.prev=fits(k.prev)}
  }
  function forget(){
    for(const v of [cur,prev,...[...kept.values()].flatMap(k=>[k.cur,k.prev])])free(v);
    kept.clear();prev=null;use(null);
  }
  function shape(){
    if(!source)return [0,0];
    return size(source.width,source.height,mode,points);
  }
  const memory=navigator.deviceMemory,most=memory<=4?12e6:api.touch?16e6:memory>=8?40e6:24e6;
  function scaleAllowed(s){
    const [w,h]=shape();
    return w*h*s*s<=most;
  }
  // The size that comes closest to the picture's own, without going under it when that is possible.
  function bestScale(){
    const [w,h]=shape(),side=Math.max(w,h),want=mode==='shirt'?0:Math.max(...orig)*.98;
    let s=mode==='art'?1:mode==='restore'&&Math.max(...orig)<=600?4:2;
    for(const k of [2,4])if(k>s&&side*s<want&&scaleAllowed(k))s=k;
    while(s>1&&!scaleAllowed(s))s/=2;
    return s;
  }
  function update(){
    const ready=!!source,has=!!result,shirt=mode==='shirt',restore=mode==='restore',old=stale();
    if(!scaleAllowed(scale))scale=scaleAllowed(2)?2:1;
    for(const b of kindButtons)pressed(b,b.dataset.kind===mode);
    for(const b of scaleButtons){pressed(b,+b.dataset.scale===scale);b.disabled=!scaleAllowed(+b.dataset.scale)}
    for(const b of all('[data-for]'))b.hidden=b.dataset.for!==mode;
    for(const b of viewButtons){
      const v=b.dataset.view;
      b.disabled=!has&&v!=='source';pressed(b,v===view);
      if(v==='source')b.textContent=shirt?'Chỉnh khung':'Ảnh gốc';
    }
    setText('Explain',names[mode][1]);
    setText('GoLabel',busy?'Đang xử lý…':has?'Chạy lại':names[mode][0]);
    setText('Seed','Biến thể '+seed);
    const demo=url(mode+'.webp');
    if($('Hero').src!==demo)$('Hero').src=demo;
    $('Hero').classList.toggle('shirt',shirt);
    show('Source',ready);show('Frame',ready);show('Bar',ready);show('Status',ready);
    show('Empty',!ready);show('Import',!!api.current());
    show('Grab',ready&&!!api.current()&&api.current()!==taken);
    show('MeshTip',$('Mesh').checked);
    show('Matte',shirt||restore&&$('Remove').checked);
    $('Repair').disabled=ready&&!alpha&&!$('Remove').checked;
    setText('RepairHelp',$('Repair').disabled?'Bật tách nền để vá nét bị tróc trên ảnh này.':'Vá lỗ nhỏ trên nền trong. Để 0% nếu muốn giữ nét cũ.');
    brush.sync(result,reference,has&&view==='result'&&!busy);
    show('Save',has&&!busy);show('Transfer',has&&!busy);
    show('Back',!!prev&&!busy);
    if(prev)setText('Back',prev.n<cur.n?'Quay lại bản trước':'Về bản mới hơn');
    show('Stop',busy);show('Progress',busy);
    $('Options').disabled=busy;
    for(const id of ['Change','Grab','Browse','Demo','Import'])$(id).disabled=busy;
    $('Go').disabled=!ready||busy||decoding;
    $('Go').classList.toggle('pri',!has||old);
    $('Save').classList.toggle('pri',!old);
    $('Pick').disabled=!ready;
    pressed($('Pick'),picking);
    $('Swatch').style.setProperty('--color',manual?'rgb('+manual.join(',')+')':'');
    $('Swatch').title=manual?'RGB '+manual.join(', '):'Tự nhận màu';
    setText('PickText',picking?'Hủy chọn màu':shirt?'Chọn màu áo':'Chọn màu nền');
    frame.classList.toggle('picking',picking);
    frame.dataset.bg=$('Bg').value;
    setText('Name',filename);$('Name').title=filename;setText('Original',original);
    const [w,h]=shape(),W=w*scale,H=h*scale;
    const cm=n=>(n*2.54/300).toLocaleString('vi-VN',{maximumFractionDigits:2});
    setText('Size',ready?`${dims(W,H)} · ${cm(W)} × ${cm(H)} cm`:'Chọn ảnh để xem kích thước in.');
    const small=ready&&smaller(W,H);
    show('Small',small);
    if(small)setText('Small',`Nhỏ hơn ảnh gốc: ảnh gốc in được ${cm(orig[0])} × ${cm(orig[1])} cm ở 300 DPI. `
      +(scale<4&&scaleAllowed(scale*2)?'Chọn cỡ lớn hơn ở trên.':'Cần in đủ khổ này, hãy dùng thẳng ảnh gốc ở Tách màu.'));
    const cap=mode==='art'?1536:2048;
    const limited=ready&&!shirt&&Math.max(source.width,source.height)>cap;
    const network=mode==='art'?'DTF Pro Redraw'+(scale>1?' + Print 4×':''):'DTF Pro '+(restore&&!$('Repair').disabled&&percent('Repair')?'Repair + ':'')+'Print 4×';
    setText('Model',network+(limited?` · Thu cạnh dài về ${cap} px trước khi chạy.`:'')+(!scaleAllowed(4)?' · 4× vượt giới hạn bộ nhớ.':''));
    setText('Hint',picking?'Chấm vào vùng nền trống trên ảnh gốc.':view==='split'?'Trái là bản gốc, phải là kết quả. Kéo vạch để so sánh.':view==='result'?'Nền xem thử sẽ không xuất vào PNG.':''
      +(shirt?'Chừa viền vải quanh hình in. Bật lưới để nắn phần bị cong.':'Dùng nút + để kiểm tra nét chữ và đường viền.'));
    show('Guide',ready&&shirt&&view==='source'&&!picking&&!busy);
    if(!$('Guide').hidden)grid();
  }
  const smaller=(w,h)=>mode!=='shirt'&&Math.max(w,h)<Math.max(...orig)*.98;
  function report(){
    message(!cur?'':stale()?'Thông số đã đổi: bấm Chạy lại để cập nhật. Tải PNG vẫn lấy bản đang xem.':cur.note);
  }
  function changed(){report();update()}
  function choose(key){
    if(busy||key===mode)return;
    kept.delete(mode);kept.set(mode,{cur,prev,set:settings()});
    mode=key;picking=false;
    const k=kept.get(key);kept.delete(key);
    use(k?k.cur:null);prev=k?k.prev:null;
    if(k)restoreSettings(k.set);else{manual=null;scale=source?bestScale():key==='art'?1:2}
    trim();report();switchView(cur?'result':'source');
    if(isDemo||demoLoading)open(true);
  }
  // The version before the last run comes back, brush strokes and settings included; pressing again returns.
  function swap(){
    if(busy||!prev)return;
    const other=prev;prev=cur;use(other);
    restoreSettings(cur.set);report();switchView(view==='source'?'result':view);
  }
  function fit(){
    if(!source||!viewport.clientWidth)return;
    const target=view==='source'?source:result;
    const ratio=Math.min((viewport.clientWidth-54)/target.width,(viewport.clientHeight-54)/target.height);
    const k=Math.max(.001,ratio)*zoom;
    frame.style.width=Math.max(1,Math.round(target.width*k))+'px';
    frame.style.height=Math.max(1,Math.round(target.height*k))+'px';
    setText('Zoom',zoom===1?'Vừa khung':Math.round(k*100)+'%');
    $('Plus').disabled=zoom>=12;$('Minus').disabled=zoom<=1;
  }
  function zoomBy(factor){
    const x=(viewport.scrollLeft+viewport.clientWidth/2-26)/Math.max(1,viewport.scrollWidth-52);
    const y=(viewport.scrollTop+viewport.clientHeight/2-26)/Math.max(1,viewport.scrollHeight-52);
    zoom=factor?Math.min(12,Math.max(1,zoom*factor)):1;
    fit();
    viewport.scrollLeft=x*(viewport.scrollWidth-52)-viewport.clientWidth/2+26;
    viewport.scrollTop=y*(viewport.scrollHeight-52)-viewport.clientHeight/2+26;
  }
  function compare(x){
    split=clamp(x);
    $('Split').style.left=split*100+'%';
    $('Split').setAttribute('aria-valuenow',Math.round(split*100));
    if(view==='split'){
      reference.style.clipPath='inset(0 '+((1-split)*100)+'% 0 0)';
      result.style.clipPath='inset(0 0 0 '+(split*100)+'%)';
    }
  }
  function switchView(next){
    if(next!=='source'&&!result)return;
    if(view!==next&&mode==='shirt'&&(view==='source'||next==='source'))zoom=1;
    if(next!=='source')picking=false;
    view=next;
    const holder=$('Pixels');holder.replaceChildren();
    if(source)source.style.clipPath='';
    if(result)result.style.clipPath='';
    if(source)holder.append(next==='source'?source:result);
    if(next==='split'){holder.append(reference);compare(split)}
    show('Split',next==='split');update();fit();
  }
  function guidePath(map,u,v,du,dv){
    let d='';
    for(let i=0;i<=24;i++){
      const [x,y]=map(u+du*i/24,v+dv*i/24);
      d+=(i?'L':'M')+(x*1000).toFixed(2)+' '+(y*1000).toFixed(2);
    }
    return d;
  }
  function grid(){
    const map=makeGrid(points);
    const path=(...args)=>guidePath(map,...args);
    const ring=path(0,0,1,0)+[path(1,0,0,1),path(1,1,-1,0),path(0,1,0,-1)].map(x=>'L'+x.slice(1)).join('')+'Z';
    $('Outside').setAttribute('d','M0 0H1000V1000H0Z'+ring);
    let d=ring;
    for(const t of $('Mesh').checked?[.25,.5,.75]:[1/3,2/3])d+=path(t,0,0,1)+path(0,t,1,0);
    $('Lines').setAttribute('d',d);
    for(const [i,b] of dots.entries()){
      b.hidden=i>3&&!$('Mesh').checked;
      const [x,y]=map(...handles[i]);b.style.left=x*100+'%';b.style.top=y*100+'%';
    }
  }
  function move(i,x,y){
    const cur=makeGrid(points)(...handles[i]);
    const next=points.slice();
    next[i]=i<4?[clamp(x),clamp(y)]:[points[i][0]+clamp(x)-cur[0],points[i][1]+clamp(y)-cur[1]];
    if(valid(makeGrid(next))){points=next;changed()}
  }
  function coordinate(e){
    const box=frame.getBoundingClientRect();
    return [clamp((e.clientX-box.left)/box.width),clamp((e.clientY-box.top)/box.height)];
  }
  const dots=handles.map((_,i)=>{
    const b=document.createElement('button');
    b.className=i>=4?'bend':'corner';
    b.setAttribute('aria-label','Điểm nắn '+['trên trái','trên phải','dưới phải','dưới trái','cạnh trên','cạnh phải','cạnh dưới','cạnh trái','giữa'][i]);
    b.onpointerdown=e=>{
      if(e.button!==0||drag)return;
      b.setPointerCapture(e.pointerId);drag=e.pointerId;
    };
    b.onpointermove=e=>{if(drag===e.pointerId&&b.hasPointerCapture(e.pointerId))move(i,...coordinate(e))};
    b.onlostpointercapture=()=>{drag=null};
    b.onkeydown=e=>{
      const dx=(e.key==='ArrowRight')-(e.key==='ArrowLeft'),dy=(e.key==='ArrowDown')-(e.key==='ArrowUp');
      if(!dx&&!dy)return;
      e.preventDefault();
      const [x,y]=makeGrid(points)(...handles[i]),step=e.shiftKey?10:1;
      move(i,x+dx*step/source.width,y+dy*step/source.height);
    };
    guide.append(b);return b;
  });
  $('Split').onpointerdown=e=>{e.currentTarget.setPointerCapture(e.pointerId);compare(coordinate(e)[0])};
  $('Split').onpointermove=e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))compare(coordinate(e)[0])};
  $('Split').onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();compare(e.key==='Home'?0:e.key==='End'?1:split+(e.key==='ArrowLeft'?-.02:.02));
  };
  frame.onclick=e=>{
    if(!picking||!source)return;
    const [x,y]=coordinate(e),w=source.width,h=source.height;
    const a=clamp(Math.floor(w*x)-2,w-1),b=clamp(Math.floor(h*y)-2,h-1);
    const px=source.getContext('2d').getImageData(a,b,Math.min(5,w-a),Math.min(5,h-b)).data;
    const samples=[[],[],[]];
    for(let i=0;i<px.length;i+=4)if(px[i+3]>=128)for(let k=0;k<3;k++)samples[k].push(px[i+k]);
    if(!samples[0].length)return message('Chọn vùng có màu, tránh vùng trong suốt.',true);
    manual=samples.map(s=>s.sort((a,b)=>a-b)[s.length>>1]);picking=false;changed();
  };
  async function open(file){
    if(!file||busy)return;
    const serial=++loading,from=file;
    const demo=file===true;
    decoding=true;demoLoading=demo;update();
    try{
      if(demo){
        const r=await fetch(url(mode+'.webp'));
        if(!r.ok)throw Error();
        file=new File([await r.blob()],'North Pass.webp',{type:'image/webp'});
      }
      if(typeof file==='string'&&/^data:image\/(png|jpe?g|webp);base64,/i.test(file.slice(0,40))){
        const data=await (await fetch(file)).blob();
        file=new File([data],'du-an.'+data.type.split('/')[1],{type:data.type});
      }
      if(!/^image\/(png|jpe?g|webp)$/i.test(file.type))throw Error();
      const img=new Image(),path=URL.createObjectURL(file);
      try{img.src=path;await img.decode()}finally{URL.revokeObjectURL(path)}
      if(serial!==loading)return;
      const w=img.naturalWidth,h=img.naturalHeight;
      const k=Math.min(1,4096/Math.max(w,h),Math.sqrt(12000000/(w*h)));
      const next=makeCanvas(Math.max(1,Math.round(k*w)),Math.max(1,Math.round(k*h)));
      const ctx=next.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingQuality='high';ctx.drawImage(img,0,0,next.width,next.height);
      const test=ctx.getImageData(0,0,next.width,next.height).data;
      alpha=false;
      for(let i=3;i<test.length;i+=4)if(test[i]<128){alpha=true;break}
      forget();
      source=next;filename=file.name;original=dims(w,h)+(k<1?' · Đã thu gọn':'');orig=[w,h];isDemo=demo;
      taken=from===api.current()?from:null;
      const shirtDemo=demo&&mode==='shirt';
      points=shirtDemo?samplePoints.map(p=>p.slice()):initial();
      $('Mesh').checked=shirtDemo;
      $('Bg').value=demo?'dark':'grid';$('Remove').checked=false;
      $('Repair').value=demo&&mode==='restore'?100:0;
      paint($('Repair'));
      picking=false;manual=null;zoom=1;split=.5;
      scale=bestScale();
      message();switchView('source');
    }catch(e){if(serial===loading)message('Không đọc được ảnh. Hãy chọn PNG, JPG hoặc WebP.',true)}
    finally{if(serial===loading){decoding=demoLoading=false;update()}}
  }
  function packet(){
    const [w,h]=mode==='shirt'?[source.width,source.height]:shape();
    let c=source;
    if(w!==c.width||h!==c.height){
      c=makeCanvas(w,h);
      const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(source,0,0,w,h);
    }
    return {w,h,buf:c.getContext('2d').getImageData(0,0,w,h).data.buffer};
  }
  function process(workerUrl,packet,onUpdate){
    return new Promise((resolve,reject)=>{
      const worker=new Worker(workerUrl,{type:'module'});
      function finish(end,value){worker.terminate();stopJob=null;end(value)}
      stopJob=()=>finish(reject,new DOMException('Đã hủy.','AbortError'));
      worker.onerror=()=>finish(reject,Error('Không mở được bộ xử lý. Tải lại trang rồi thử lại.'));
      worker.onmessageerror=()=>finish(reject,Error('Không nhận được kết quả. Hãy thử với ảnh nhỏ hơn.'));
      worker.onmessage=({data:m})=>{
        if(m.t==='done')finish(resolve,m);
        else if(m.t==='err')finish(reject,Error(m.msg));
        else try{onUpdate(m)}catch(e){finish(reject,e)}
      };
      try{worker.postMessage(packet,[packet.buf||packet.image.buf])}catch(e){finish(reject,e)}
    });
  }
  async function run(){
    if(busy||decoding||!source)return;
    busy=true;picking=false;
    const made={recipe:recipe(),set:settings(),n:++count};
    update();
    const opt={color:manual,tolerance:percent('Tol'),clean:mode==='shirt'?percent('Clean'):0,light:mode==='shirt'?percent('Light'):0,keepInside:$('Inside').checked,
      repair:mode==='restore'&&!$('Repair').disabled?percent('Repair'):0,
      smooth:percent('Smooth'),remove:mode==='restore'&&$('Remove').checked,
      strength:percent('Strength'),style:+$('Style').value,seed};
    const art=mode==='art',title=art?'Vẽ lại theo phong cách':mode==='shirt'?'Nắn và tách hình in':'Làm sạch bản gốc';
    const progress=(v,label)=>{$('Progress').value=v;message(label+' · '+Math.round(100*v)+'%',false,v>.01)};
    const useNet=!art||scale>1,share=useNet?(art||opt.repair ? .47 : .15):.99;
    let ref=source;
    try{
      progress(.01,title);
      const prepared=await process(url('prepare.js'),{image:packet(),opt,mode,points},m=>{
        if(m.t==='ref')ref=makeCanvas(m.w,m.h,m.buf);
        if(m.t==='part')progress(.01+(share-.01)*m.value,opt.repair?'AI vá nét bị tróc':title);
      });
      let output=prepared;
      if(useNet){
        progress(share,'Đang mở DTF Pro Print');
        const model=url('../models/maisonv-print-4x-v1.onnx');
        output=await process(api.workerURL,{w:prepared.w,h:prepared.h,buf:prepared.buf,s:scale,flatAlpha:true,
          smoothAlpha:true,protect:mode!=='restore'||$('Protect').checked,model,size:327947},m=>{
          if(m.t==='tile')progress(share+(.99-share)*m.i/m.N,'AI dựng lại nét');
          if(m.t==='stage'&&m.s==='run')progress(share,'AI dựng lại nét');
        });
      }
      const out=makeCanvas(output.w,output.h,output.buf);
      Object.assign(made,{result:out,reference:ref,
        note:'Đã tạo '+dims(out.width,out.height)+(smaller(out.width,out.height)?', nhỏ hơn ảnh gốc':'')+'. Kiểm tra chữ nhỏ trước khi in.'});
      free(prev);prev=cur;use(made);trim();zoom=1;split=.5;
      message(made.note);
      switchView('result');
      if(document.body.dataset.mode==='rd'&&matchMedia('(max-width:900px)').matches)$('Bar').scrollIntoView({block:'start'});
    }catch(e){
      const msg=String(e.message||'');
      if(e.name==='AbortError')message('Đã hủy xử lý.');
      else message(/^(Không |Chọn |Ảnh )/.test(msg)?msg:'Không chạy được AI. Kiểm tra kết nối tải mô hình hoặc thử với ảnh nhỏ hơn.',true);
    }finally{
      busy=false;update();
      // Keyboard focus fell to the page when its button was switched off: it goes to what comes next.
      const at=document.activeElement;
      if(document.body.dataset.mode==='rd'&&(!at||at===document.body||!at.getClientRects().length))$($('Save').hidden?'Go':'Save').focus({preventScroll:true});
    }
  }
  async function exportImage(transfer){
    if(busy)return;
    if(!result)return message(source?'Chưa có bản nào để tải. Bấm “'+names[mode][0]+'” trước.':'Mở ảnh trước đã.');
    if(transfer&&api.current()&&!confirm('Thay ảnh đang mở ở Tách màu bằng bản AI Redraw này?'))return;
    const name=filename.replace(/\.[^.]+$/,'')+'-redraw-'+mode+'-300dpi.png';
    const out=result;
    try{
      const blob=await api.png(out);
      if(transfer){
        if(out===result&&document.body.dataset.mode==='rd')api.transfer(taken=new File([blob],name,{type:'image/png'}),out.width/300*2.54);
      }else await api.save(name,blob);
    }catch(e){message('Không tạo được PNG. Giảm kích thước xuất rồi chạy lại.',true)}
  }
  for(const b of kindButtons)b.onclick=()=>choose(b.dataset.kind);
  for(const b of scaleButtons)b.onclick=()=>{if(+b.dataset.scale!==scale){scale=+b.dataset.scale;changed()}};
  for(const b of viewButtons)b.onclick=()=>switchView(b.dataset.view);
  for(const r of all('input[type=range]')){
    paint(r);r.oninput=()=>{paint(r);changed()};
  }
  for(const r of all('input[type=checkbox],#rdStyle'))r.onchange=()=>{
    if(r===$('Mesh')){
      if(!r.checked)points=points.slice(0,4).concat(zero());
      switchView('source');
    }
    if(r===$('Remove'))picking=false;
    changed();
  };
  $('Shuffle').onclick=()=>{seed=seed%9999+1;changed();if(source)run()};
  $('Pick').onclick=()=>{picking=!picking;switchView('source')};
  $('Auto').onclick=()=>{manual=null;picking=false;changed()};
  $('Reset').onclick=()=>{points=initial();picking=false;zoom=1;switchView('source');changed()};
  $('Bg').onchange=update;
  $('Plus').onclick=()=>zoomBy(1.5);$('Minus').onclick=()=>zoomBy(1/1.5);$('Zoom').onclick=()=>zoomBy(0);
  $('Demo').onclick=()=>open(true);
  $('Import').onclick=$('Grab').onclick=()=>open(api.current());
  $('Back').onclick=swap;
  if(api.touch)setText('Drop','Chọn một ảnh trong máy để bắt đầu');
  $('Browse').onclick=$('Change').onclick=()=>$('File').click();
  $('File').onchange=e=>{const f=e.target.files[0];e.target.value='';open(f)};
  $('Go').onclick=run;
  $('Stop').onclick=()=>stopJob?.();
  $('Save').onclick=()=>exportImage(false);
  $('Transfer').onclick=()=>exportImage(true);
  function key(e){
    if(e.key==='Escape'){if(busy)stopJob?.();else{picking=false;brush.off();update()}}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!$('Retouch').hidden){e.preventDefault();brush.undo()}
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();exportImage(false)}
  }
  new ResizeObserver(fit).observe(viewport);
  function refresh(){update();fit()}
  refresh();
  return {open,refresh,key};
}
