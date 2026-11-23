import {Zip,ZipPassThrough,strToU8} from 'fflate';
import {csv} from './core.js';
export function capturePhoto(video){
  if(video.readyState<2||!video.videoWidth)return Promise.reject(Error('Pro scan s fotkou nejdřív spusťte kameru.'));
  // Draw now, before the next camera frame or asynchronous storage operations.
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight));
  canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Fotku se nepodařilo pořídit.')),'image/jpeg',.8));
}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export async function photoArchive(rows,onProgress=()=>{}){
  const chunks=[];let zipError;
  const zip=new Zip((error,data)=>{if(error)zipError=error;else chunks.push(data);});
  function add(name,bytes){const file=new ZipPassThrough(name);zip.add(file);file.push(bytes,true);if(zipError)throw zipError;}
  add('scany.csv',strToU8(csv(rows)));
  for(let i=0;i<rows.length;i++){
    const row=rows[i];if(row.photo instanceof Blob)add('fotky/'+row.id+'.jpg',new Uint8Array(await row.photo.arrayBuffer()));
    onProgress(i+1,rows.length);
    // Let the UI paint progress between files. Images are already JPEG; no recompression.
    if(i%10===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  zip.end();if(zipError)throw zipError;return new Blob(chunks,{type:'application/zip'});
}
