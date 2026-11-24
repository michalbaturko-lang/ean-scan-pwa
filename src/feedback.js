// Initialise in a tap handler. No microphone permission is needed for these tones.
export function createFeedback(report=()=>{}) {
  let context;
  async function unlock(){
    try{
      if(navigator.audioSession)navigator.audioSession.type='playback';
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(!Audio)throw Error('Zvuk není dostupný');
      if(!context||context.state==='closed')context=new Audio();
      await context.resume();
      report(context.state==='running');return context.state==='running';
    }catch{report(false);return false;}
  }
  function tone(frequency,start,duration){
    const oscillator=context.createOscillator(),gain=context.createGain();
    oscillator.type='triangle';oscillator.frequency.value=frequency;
    oscillator.connect(gain);gain.connect(context.destination);
    gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.38,start+.012);
    gain.gain.setValueAtTime(.38,start+duration-.025);gain.gain.linearRampToValueAtTime(0,start+duration);
    oscillator.start(start);oscillator.stop(start+duration+.01);
    oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
  }
  async function signal(kind){
    try{navigator.vibrate?.(kind==='saved'?[60,50,60]:kind==='error'?[150,80,150]:kind==='zone'?[40,40,40,40,90]:60);}catch{}
    try{
      if(!context||context.state!=='running'){if(!await unlock())return false;}
      const now=context.currentTime+.015;
      if(kind==='saved'){tone(1450,now,.13);tone(1950,now+.2,.15);}
      else if(kind==='error'){tone(300,now,.22);tone(220,now+.3,.22);}
      else if(kind==='zone'){tone(880,now,.11);tone(880,now+.16,.11);tone(1320,now+.32,.16);}
      else tone(1250,now,.2);
      report(true);return true;
    }catch{report(false);return false;}
  }
  return {unlock,signal};
}
