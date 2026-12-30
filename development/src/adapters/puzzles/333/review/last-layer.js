import {FRAMES,opposite,permutation} from './view-math.js'
import {replayTimes} from './model-state.js'
import {faces,solved} from './phases.js'
import physics from '../../../../vendor/min2phase.js'

export const stages=['OLL','PLL']
const side=[9,10,11,18,19,20,36,37,38,45,46,47]
const upper=[0,1,2,3,4,5,6,7,8,...side]
const lower=Array.from(solved,(_,i)=>i).filter(i=>!upper.includes(i))
const oriented=s=>s.startsWith('UUUUUUUUU')

// 先把实际底色转到底下，重命名六个中心。枚举四个正面和四种顶层预调整。
// OLL 只看顶色贴纸朝向，PLL 比较侧面排列。镜像和逆公式不能当成旋转。
// 保留完整的旋转轨道用于计算理论频率。只有合法的已定向 / 已置换状态才是 Skip。
export function layerPatterns(state,bottom,stage){
  if(!stages.includes(stage)||!faces.includes(bottom)||bottom?.length!==1||
    !/^[URFDLB]{54}$/.test(state))return null
  const keys=new Set(),turn=permutation('U')
  for(const g of FRAMES){
    if(g.top!==opposite(bottom))continue
    let s=Array.from(g.indices,i=>g.toLocal[faces.indexOf(state[i])])
    if(lower.some(i=>s[i]!==solved[i])||stage==='PLL'&&!oriented(s.join('')))return null
    for(let i=0;i<4;i++){
      const code=stage==='OLL'?upper.map(j=>s[j]==='U'?1:0).join(''):side.map(j=>s[j]).join('')
      keys.add(stage+'/'+code)
      s=Array.from(turn,j=>s[j])
    }
  }
  return keys
}
export function layerKey(state,bottom,stage){
  const keys=layerPatterns(state,bottom,stage)
  return keys?[...keys].sort()[0]:null
}
const skips=new Set(stages.map(name=>layerKey(solved,'D',name)))
// 高手实例的旧索引不收录 Skip。
export function signature(state,bottom,stage){
  const key=layerKey(state,bottom,stage)
  return skips.has(key)?null:key
}

// 使用原始动作的完成时间，不把选手视角里的转体计入分段或原片时间轴。
export function lastLayer(row){
  const {events,phases,blind}=row.result||{}
  if(blind||!events?.length||!phases?.chapters||!row.initial)return null
  const chapters=stages.map(name=>phases.chapters.find(ch=>ch.name===name))
  if(chapters.some(ch=>!ch||!Number.isInteger(ch.start)||!Number.isInteger(ch.end)||
    ch.start<0||ch.start>ch.end||ch.end>events.length)||chapters[0].end!==chapters[1].start)return null
  const {times,base,synced}=replayTimes(events,true,row.sync?.start,row.duration_ms/1000)
  const time=i=>i?times[i-1]:base
  const out={}
  let state=row.initial,step=0
  for(const {name,start,end} of chapters){
    while(step<start)state=physics.applyMove(state,events[step++].move)
    const key=end>start?signature(state,phases.bottom,name):null
    out[name]={key,at:synced?time(start):null,ms:Math.round((time(end)-time(start))*1000),skip:start===end}
  }
  return out
}

export function fastest(rows){
  const index=new Map()
  for(const row of rows)for(const name of stages){
    const part=row[name]
    if(!part?.key||!(part.ms>0))continue
    const prev=index.get(part.key)
    if(!prev||part.ms<prev[name].ms||(part.ms===prev[name].ms&&
      (row.solve<prev.solve||row.solve===prev.solve&&row.id<prev.id)))index.set(part.key,row)
  }
  return index
}
