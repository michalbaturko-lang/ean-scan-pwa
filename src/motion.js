const radians = value => value * Math.PI / 180;
export const angleDelta = (to, from) => ((to - from + 540) % 360) - 180;
// Project the camera direction when upright; the phone's top edge when held flat.
// These are relative angles, not a compass or a geographical bearing.
export function phoneHeading({alpha, beta, gamma}) {
  if (![alpha,beta,gamma].every(Number.isFinite)) return null;
  const a=radians(alpha), b=radians(beta), g=radians(gamma);
  let x,y;
  if (Math.abs(Math.sin(b)) > .65) {
    x=-Math.cos(a)*Math.sin(g)-Math.sin(a)*Math.sin(b)*Math.cos(g);
    y=-Math.sin(a)*Math.sin(g)+Math.cos(a)*Math.sin(b)*Math.cos(g);
  } else { x=-Math.sin(a)*Math.cos(b);y=Math.cos(a)*Math.cos(b); }
  if(Math.hypot(x,y)<.3)return null;
  return (Math.atan2(x,y)*180/Math.PI+360)%360;
}
export class StepEstimator {
  constructor(){this.reset();}
  reset(){this.last=-Infinity;this.armed=true;this.filtered=0;this.gravity=null;this.previous=null;}
  sample(event, now) {
    const g=event.accelerationIncludingGravity;
    if(!g || ![g.x,g.y,g.z].every(Number.isFinite))return false;
    const magnitude=Math.hypot(g.x,g.y,g.z);
    if(magnitude<2)return false;
    if(this.previous===null || now-this.previous>500){this.gravity=magnitude;this.filtered=0;this.armed=true;this.previous=now;return false;}
    this.previous=now;
    this.gravity=.96*this.gravity+.04*magnitude;
    const a=event.acceleration;
    const vertical=a && [a.x,a.y,a.z].every(Number.isFinite)
      ? (a.x*g.x+a.y*g.y+a.z*g.z)/magnitude : magnitude-this.gravity;
    this.filtered=.45*this.filtered+.55*vertical;
    if(this.filtered<.35)this.armed=true;
    const rotation=event.rotationRate;
    // Reject fast phone turns; this reduces false steps while aiming at labels.
    const fastTurn=rotation && ['alpha','beta','gamma'].some(k=>Number.isFinite(rotation[k])&&Math.abs(rotation[k])>100);
    if(fastTurn){this.armed=false;return false;}
    if(this.armed && this.filtered>1.15 && now-this.last>=350){this.armed=false;this.last=now;return true;}
    return false;
  }
}
export function advance(point, heading, length){
  return {x:point.x+Math.sin(radians(heading))*length,y:point.y+Math.cos(radians(heading))*length};
}
