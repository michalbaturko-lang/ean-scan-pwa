import {capturePhoto} from './photos.js';
export function shelfPhoto({video,signal,delay,onCountdown,onReady}) {
  return new Promise((resolve,reject)=>{
    if(video.readyState<2||!video.videoWidth){reject(Error('Pro scan s fotkou nejdřív spusťte kameru.'));return;}
    let finished=false,timer;
    const deadline=performance.now()+delay;
    const clean=()=>{clearInterval(timer);signal.removeEventListener('abort',abort);};
    const abort=()=>{if(finished)return;finished=true;clean();reject(new DOMException('Fotka regálu přerušena','AbortError'));};
    async function take(){
      if(finished)return;if(signal.aborted||document.hidden){abort();return;}
      finished=true;clean();
      try{const photoAt=new Date().toISOString();const photo=await capturePhoto(video);if(signal.aborted)throw new DOMException('Fotka přerušena','AbortError');resolve({photo,photoAt});}catch(error){reject(error);}
    }
    if(signal.aborted){abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    onReady(take);
    const tick=()=>{if(document.hidden){abort();return;}const remaining=deadline-performance.now();if(remaining<=0)take();else onCountdown(Math.ceil(remaining/1000));};
    tick();timer=setInterval(tick,100);
  });
}
