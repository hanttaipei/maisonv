import {rectify} from './warp.js';

self.loadNet=async function(filename){
  const cdn='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
  const ort=self.ort=await import(cdn+'ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths=cdn;
  ort.env.wasm.numThreads=1;
  return ort.InferenceSession.create(new URL(filename,import.meta.url).href,{executionProviders:['wasm']});
};

// Bilateral smoothing leaves alpha and high contrast boundaries untouched.
function clean(input,amount){
  if(amount===0)return input;
  const {buf,w,h}=input,src=new Uint8ClampedArray(buf),out=src.slice();
  const sigma=7+38*amount,table=Float32Array.from({length:256},(_,i)=>Math.exp(-i*i/(2*sigma*sigma)));
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=4*(y*w+x);
    if(!src[i+3])continue;
    let R=0,G=0,B=0,S=0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const q=i+(dy*w+dx)*4;
      const delta=Math.max(Math.abs(src[q]-src[i]),Math.abs(src[q+1]-src[i+1]),Math.abs(src[q+2]-src[i+2]));
      const t=table[delta]*src[q+3]*(dx?1:2)*(dy?1:2);
      R+=src[q]*t;G+=src[q+1]*t;B+=src[q+2]*t;S+=t;
    }
    out[i]+=amount*(R/S-src[i]);out[i+1]+=amount*(G/S-src[i+1]);out[i+2]+=amount*(B/S-src[i+2]);
  }
  return {w,h,buf:out.buffer};
}
self.onmessage=async e=>{
  try{
    const {image,mode,opt,points}=e.data;
    let input=image;
    const progress=value=>postMessage({t:'part',value});
    if(mode==='shirt'){
      input=rectify(image,points);
      const copy=input.buf.slice(0);
      postMessage({t:'ref',w:input.w,h:input.h,buf:copy},[copy]);
    }
    if(mode==='shirt'||opt.remove){
      const {extractPrint}=await import('./cloth.js');
      input=await extractPrint(input,opt,opt.repair?p=>progress(p*.3):progress);
    }
    if(mode==='art'){
      const {redrawCreative}=await import('./creative.js');
      input=await redrawCreative(input,opt,progress);
    }else if(mode==='restore'){
      input=clean(input,opt.smooth);
      if(opt.repair){
        const {repair}=await import('./repair.js');
        input=await repair(input,opt.repair,opt.remove?p=>progress(.3+.7*p):progress);
      }
    }
    let opaque=false;
    const rgba=new Uint8ClampedArray(input.buf);
    for(let j=3;j<rgba.length;j+=4)if(rgba[j]>8){opaque=true;break;}
    if(!opaque)throw Error('Không còn nét in. Giảm ngưỡng tách hoặc chọn lại màu nền.');
    postMessage({t:'done',...input},[input.buf]);
  }catch(e){postMessage({t:'err',msg:e.message});}
};
