export const FPS=30;
export function validateProject(p){
 if(!p||!Array.isArray(p.shots)||!p.shots.length)throw Error('shots must be nonempty');
 for(const k of ['width','height'])if(!Number.isInteger(p[k])||p[k]<16||p[k]>4096||p[k]%2)throw Error(k+' must be even, 16..4096');
 if(p.fps!==undefined&&p.fps!==30)throw Error('M1 uses 30fps');let end=0;
 for(const s of p.shots){if(!Number.isInteger(s.startFrame)||!Number.isInteger(s.endFrame)||s.startFrame<end||s.endFrame<=s.startFrame)throw Error('shots must be ordered nonoverlapping [start,end)');end=s.endFrame;if(!Array.isArray(s.layers))throw Error('layers required');for(const l of s.layers){if(!['bg','image','text','three'].includes(l.type))throw Error('unsupported layer '+l.type);if(!Number.isInteger(l.from)||!Number.isInteger(l.to)||l.from<0||l.to>s.endFrame-s.startFrame||l.to<=l.from)throw Error('invalid local layer interval');if(!l.params||typeof l.params!=='object')throw Error('params required');}}
 if(end>18000)throw Error('M1 max 18000 frames');return {...p,fps:30,durationInFrames:end};
}
export function layersAt(p,frame){const s=p.shots.find(s=>frame>=s.startFrame&&frame<s.endFrame);if(!s)return [];const t=frame-s.startFrame;return s.layers.filter(l=>t>=l.from&&t<l.to).map(l=>({type:l.type,params:l.params,t:t-l.from,duration:l.to-l.from}));}
export function barBeatToFrame(bar,beat,{bpm,beatsPerBar=4,beatUnit=4,fps=30}){if(!Number.isFinite(bpm)||bpm<=0||!Number.isInteger(bar)||bar<1||!Number.isFinite(beat)||beat<1||beat>=beatsPerBar+1||!Number.isInteger(beatsPerBar)||beatsPerBar<1||!Number.isInteger(beatUnit)||beatUnit<1)throw Error('invalid musical position');return Math.round(((bar-1)*beatsPerBar+beat-1)*4/beatUnit*60/bpm*fps);}
export const clamp=x=>Math.max(0,Math.min(1,x));
export function layerState(l){const p=l.params,u=clamp(l.t/Math.max(1,l.duration-1));if(l.type==='image'){const k=p.kenBurns||{};return {scale:(k.scaleFrom??1)+((k.scaleTo??1.03)-(k.scaleFrom??1))*u};}if(l.type==='text'){const a=p.fadeInFrames===0?1:clamp(l.t/(p.fadeInFrames??15));return {opacity:a,yOffset:(p.risePixels??24)*(1-a)};}return {rotation:l.t*2*Math.PI/Math.max(1,l.duration)};}
