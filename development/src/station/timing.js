import {scoreMs,plusTwo} from '../core/score.js'
export function clock(ms,precision=3) {
  if(ms===Infinity)return 'DNF';
  if(ms==null || !Number.isFinite(ms))return '—';
  // 导入时间相减可能得到 1533.9999999999998 毫秒，消除浮点尾差后仍按位截断。
  const ticks=Math.floor((Math.max(0,ms)+1e-9)/(10**(3-precision)));
  const unit=10**precision;
  const min=Math.floor(ticks/(60*unit));
  const sec=Math.floor(ticks/unit)%60;
  return (min? min+':'+String(sec).padStart(2,'0'):String(sec))+(precision?'.'+String(ticks%unit).padStart(precision,'0'):'');
}
export function trimmed(rows,n) {
  if(rows.length<n)return null;
  const values=rows.slice(0,n).map(r=>r.dnf?Infinity:scoreMs(r)).sort((a,b)=>a-b);
  const off=Math.ceil(n*.05);
  return values.slice(off,-off).reduce((s,x)=>s+x,0)/(n-2*off);
}
export function rateText(tps) {
  return (Number.isFinite(tps)?tps.toFixed(2):'—')+' TPS';
}
export function statusText(label,tps) {
  return ['离线复盘','看复盘','复盘完成'].includes(label)?rateText(tps):label;
}
export function badge(r) {
  if(r.pending)return ['补交中','busy'];
  if(plusTwo(r))return ['+2','warning'];
  if(r.wrong)return ['打乱错误','warning'];
  if(r.analysis==='ready'){
    if(r.source==='smart')return ['智能复盘','good'];
    if(r.media==='released')return ['仅手序','good'];
    if(r.media==='failed')return ['手序已出','warning'];
    if(r.media!=='ready')return ['手序已出','busy'];
    return [rateText(r.tps),'good'];
  }
  if(r.analysis==='failed')return ['解算失败','warning'];
  if(r.media==='failed'&&r.analysis==='none')return ['回传失败','warning'];
  const stage={queued:'排队中',loading:'载入模型',perceiving:'感知中',searching:'搜索中',analyzing:'分段中',reviewing:'复查中'};
  if(stage[r.analysis])return [stage[r.analysis],'busy'];
  if(r.media==='none'||r.media==='released')return ['无录像','quiet'];
  return [r.media==='ready'?'待解算':'回传中','busy'];
}

const cooldownMs=1000;
export class Timer {
  constructor(callbacks){this.fx=callbacks;this.phase='idle';this.armed=false;this.cooldownUntil=0;}
  ready(t){return this.armed&&t>=this.readyAt}
  down(t,holdMs=0) {
    // 只接受截止时刻之后的新按下。冷却内按住、冷却外松开也不会起表。
    if(this.armed||t<this.cooldownUntil)return false;
    if(this.phase==='running'){
      this.phase='idle';
      this.cooldownUntil=t+cooldownMs;
      const payload={snapshot:this.snapshot,stopped_at:performance.timeOrigin+t,
        duration_ms:Math.max(.001,t-this.start), inspection_ms:this.start-this.observation};
      this.last=payload.duration_ms;
      this.fx.stop(payload,t);
      return true;
    }
    this.readyAt=t+holdMs;
    this.armed=true;
    return true;
  }
  up(t) {
    if(!this.armed)return;
    this.armed=false;
    if(t<this.readyAt)return;
    if(this.phase==='idle') {
      const snapshot=this.fx.observe(t);
      if(!snapshot)return;
      this.snapshot=Object.freeze({...snapshot});
      if(snapshot.mode==='blind'){
        this.observation=this.start=t;
        this.fx.run(this.snapshot,t);
        this.phase='running';
        return;
      }
      this.observation=t;this.phase='inspection';
    } else if(this.phase==='inspection' && this.fx.run(this.snapshot,t)!==false){
      this.start=t;this.phase='running';
    }
  }
  cancel(){
    if(this.phase==='running')return;
    this.armed=false;
    if(this.phase==='inspection')this.fx.cancel(this.snapshot);
    this.phase='idle';
  }
}
