// 普通 search_clip 固定以六面复原为终点。这里复用相同的 fit_clip 和不限终点的
// blind_search，分别从真实初末态跟踪。两边必须在同一个完整魔方状态相遇。
// 搜索不接收题目、参考算法或目标答案。
import {endpointGrid,softenGlare} from './constraints.js'
import {Arena} from '../vision/engine.js'
import {searchBlind} from '../blind/bld-search.js'
import {applyNormalized,invert,FACES} from '../blind/bld-cube.js'
import {timePhases} from '../review/phase-timing.js'

function track(w,pose,n,hz,state,reverse){
  const a=new Arena(w)
  try{
    const start=a.alloc(54),local=a.alloc(n*324*4),cam=a.alloc(n*14*4)
    const events=a.alloc((2*n+3)*4),stat=a.alloc(32),checks=a.alloc(2*n*4)
    a.u8(start,54).set([...state].map(c=>FACES.indexOf(c)))
    for(let i=0;i<n;i++){
      const j=reverse?n-1-i:i
      a.f32(local+i*324*4,324).set(pose.local.subarray(j*324,j*324+324))
      a.f32(cam+i*14*4,14).set(pose.cam.subarray(j*14,j*14+14))
    }
    const result=searchBlind({w,a,start,local,cam,n,hz,events,stat,checks,
      fit:()=>{},deep:false,progress:()=>{},complete:false})
    return result.events||[]
  }finally{a.free()}
}

function states(initial,events){
  const list=[initial]
  for(const {move} of events)list.push(applyNormalized(list.at(-1),move))
  return list
}

// 前向可信前缀和反向可信后缀可能在多步上重合。优先在时间中部交接，
// 不接受跨过两侧均有转动的长空洞，允许任一方向单独完整抵达另一端。
export function meet(before,after,forward,backward,n,hz){
  const left=states(before,forward),right=states(after,backward)
  let best
  for(let i=0;i<left.length;i++)for(let j=0;j<right.length;j++){
    if(left[i]!==right[j]||!i&&!j)continue
    const a=forward[i-1]?.frame??-1,b=j?n-backward[j-1].frame:n
    if(a>=b||a<0&&i||b>=n&&j)continue
    const next=forward[i]?.frame??n,prev=j<backward.length?n-backward[j].frame:-1
    if(next<prev-1||next<a||prev>b)continue
    const cost=Math.abs(i-j)+Math.max(0,b-a-hz*.4)
    if(!best||cost<best.cost)best={i,j,cost}
  }
  if(!best)return null
  return [...forward.slice(0,best.i),...backward.slice(0,best.j).reverse()
    .map(e=>({move:invert(e.move),frame:n-e.frame}))]
}

export function searchOp(w,pose,{before,after,times,mode,duration}){
  const n=times.length,hz=(n-1)*1000/(times[n-1]-times[0])
  if(n<6||!Number.isFinite(hz)||hz<5||hz>125)return null
  // 起表首帧与拍表后静止帧可用固定条件纠正高光，动作帧照常允许白块上翻。
  const local=pose.local.slice()
  for(let i=0;i<n;i++){
    if(i>0&&times[i]<duration)continue
    if(i===0&&times[i]>80)continue
    const base=324*i,grid=endpointGrid(local.subarray(base,base+324),mode,true)
    if(grid)local.set(grid,base)
  }
  const solve=grid=>trace(w,{...pose,local:grid},{before,after,times,mode,duration},hz)
  const result=solve(local)
  if(result||before===after)return result
  const retry=softenGlare(local)
  return retry?solve(retry):null
}

function trace(w,pose,{before,after,times,mode,duration},hz){
  const n=times.length
  const forward=track(w,pose,n,hz,before,false)
  // 拍表时手掌常遮住几格。若末态还不唯一，尝试由整段手序推出候选末态。
  // 此时要求反向独立走回初态，外层还会核对实际露出的格子和阶段条件。
  const end=after??states(before,forward).at(-1)
  if(!after&&(!forward.length||times.at(-1)<duration-250))return null
  const backward=track(w,pose,n,hz,end,true)
  if(!after&&(!backward.length||states(end,backward).at(-1)!==before))return null
  const path=meet(before,end,forward,backward,n,hz)
  if(!path||path.some(e=>times[e.frame]>duration+Math.max(50,1200/hz)))return null
  const events=path.map(({move,frame})=>({move,frame,ms:Math.min(duration,times[frame]),
    frameMs:Math.min(2000/hz,times[frame]- (times[frame-1]??0))}))
  const steps=events.length
  const stats=timePhases({bottom:'U',htm:steps,chapters:[{name:mode,start:0,end:steps,steps}]},events,duration,hz)
  if(!stats.executionMs||!Number.isFinite(stats.executionTps))return null
  return {events,end,observationMs:stats.pauseMs,executionMs:stats.executionMs,steps:stats.executionSteps,
    executionTps:stats.executionTps}
}
