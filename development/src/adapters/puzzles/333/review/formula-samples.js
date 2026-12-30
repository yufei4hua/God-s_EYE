import {analyze,solved,faces} from './phases.js'
import {layerKey} from './last-layer.js'
import {opposite} from './view-math.js'
import {relativePath} from './relative.js'
import {applyTurns,fixedMoves,fixedSteps,words,matchKey,startOf,variants} from './formula-math.js'
import {observationCount,withPhaseTiming} from './phase-timing.js'
import {missingTurn} from '../vision/stop.js'

const outer=/^[URFDLB](?:2|')?$/
const boundary=(ch,n)=>ch&&Number.isInteger(ch.start)&&Number.isInteger(ch.end)&&
  ch.start>=0&&ch.start<=ch.end&&ch.end<=n
const rank=a=>a.reduce((score,m)=>score+[6,6,3,1,1,0]['RUFLDB'.indexOf(m[0])],0)
const matches=(item,alg)=>layerKey(startOf(alg),'D',item.family)===item.key

// 已验证的库手法保留易读的宽转 / 中层 / 转体，键仍按固定色轴比较。
// 未命中时，优先使用可复验的持方轨迹，其余用顶色朝上的等价手序。
function method(item,moves,bottom,view){
  const options=variants(moves,bottom)
  const key=options.map(x=>x.key).sort()[0]
  const known=item.methods.find(a=>a.match===key)
  if(known)return known
  const path=view()
  if(path&&!path.weak){
    const part=path.chapters.find(ch=>ch.name===item.family)
    const steps=part&&path.events.slice(part.start,part.end)
    if(steps?.length&&!steps.some(e=>e.uncertain)){
      const alg=steps.map(e=>e.label).join(' ')
      if(matchKey(fixedMoves(alg))===key&&matches(item,alg))return {match:key,alg}
    }
  }
  options.sort((a,b)=>rank(b.local)-rank(a.local)||a.key.localeCompare(b.key))
  const {local}=options[0]
  // 非库手序仅在去掉起手 AUF 后仍能复现同一个局面时省略它，保留末尾动作。
  const alg=local.slice(local[0]?.[0]==='U'?1:0).join(' ')
  if(alg&&matches(item,alg))return {match:key,alg}
  const full=local.join(' ')
  return matches(item,full)?{match:key,alg:full}:null
}

function sample(item,ch,row,view,slice){
  const entry={id:item.id}
  if(item.skip||ch.incomplete||ch.approximate)return entry
  const {events,phases}=row.result
  const segment=events.slice(ch.start,ch.end)
  if(!segment.length||segment.some(e=>e.inferred))return entry
  const first=observationCount(ch,events,opposite(phases.bottom))
  const n=segment.slice(first).filter(e=>!(/^[xyz]/.test(e.move))).length
  entry.steps=n
  const reliable=phases.timed&&!row.estimated&&events.every((e,i)=>Number.isFinite(e.ms)&&(!i||e.ms>=events[i-1].ms))
  if(reliable&&segment[0].ms>=0&&Number.isFinite(ch.ms)&&ch.ms>0&&Number.isFinite(ch.pauseMs)&&ch.pauseMs>=0&&n>0){
    entry.timing={pause:ch.pauseMs/1000,exec:ch.ms/1000,total:(ch.ms+ch.pauseMs)/1000,steps:n}
  }
  // 观察中的多次调整不生成新手法。执行步数始终取自复盘，独立于公式的写法。
  const moves=slice(ch.start+first,ch.end)
  const limit=Math.max(...item.methods.map(m=>m.match.split(' ').length))
  if(moves.length>Math.min(36,Math.max(18,limit*1.6)))return entry
  // 中途回到访问过的状态意味着存在撤销或绕圈，不作为推荐手法。
  let state=solved
  const seen=new Set([state])
  for(const m of moves){
    state=applyTurns(state,[m])
    if(seen.has(state))return entry
    seen.add(state)
  }
  entry.method=method(item,moves,phases.bottom,view)
  return entry
}

// 独立检查真实起点、两个阶段边界和终点。零步、无效局面和 Skip 分开处理。
export async function recognize(row,index){
  if(row.demo||row.wrong||row.dnf||row.mode==='blind'||row.stopCheck?.status==='unsolved'||
    !row.result?.ok||!row.result.events?.length||!/^[URFDLB]{54}$/.test(row.initial))return null
  const {events}=row.result,n=events.length
  // 当前正式记录为固定外层轴。已有明确分段的相对记号按原始事件逐步转换，
  // 避免 M 展开为两步或转体展开为空时导致分段下标和时间戳漂移。
  const moves=events.map(e=>e.move)
  let expanded
  if(!moves.every(m=>outer.test(m))){
    const tokens=words(moves.join(' '))
    if(tokens.length!==n||!row.result.phases?.chapters)return null
    expanded=fixedSteps(tokens)
  }
  const slice=(i,j)=>expanded?expanded.slice(i,j).flat():moves.slice(i,j)
  let phases=row.result.phases
  const plus=row.stopCheck?.status==='plus2'
  if(!phases?.chapters){
    phases=await analyze(row.initial,events,row.duration_ms,phases?.manual?phases.bottom:null,
      undefined,row.result.info?.hz,plus?row.stopCheck:null)
    row={...row,result:{...row.result,phases}}
  }else{
    row=withPhaseTiming(row)
    phases=row.result.phases
  }
  const {bottom,chapters}=phases
  if(!faces.includes(bottom)||bottom.length!==1||phases.ambiguous&&!phases.manual)return null
  const z=chapters.find(ch=>ch.name==='ZBLL')
  const o=z||chapters.find(ch=>ch.name==='OLL'),p=chapters.find(ch=>ch.name==='PLL')
  if(!boundary(o,n)||!z&&(!boundary(p,n)||o.end!==p.start))return null
  const last=chapters.find(ch=>ch.name==='F2L 4')
  if(last&&(last.end!==o.start||last.incomplete))return null
  const end=z?o.end:p.end
  if(slice(end).some(m=>m[0]!==opposite(bottom)))return null
  const before=applyTurns(row.initial,slice(0,o.start))
  const after=applyTurns(before,slice(o.start,o.end))
  const final=applyTurns(after,slice(o.end))
  if(final!==solved&&(!plus||!missingTurn(final,row.stopCheck)))return null
  if(phases.unfinished&&!plus)return null
  const oll=index.get(layerKey(before,bottom,'OLL'))
  if(!oll||oll.skip!==(o.start===o.end)&&!o.incomplete)return null
  const out={OLL:{id:oll.id}}
  if(z||o.incomplete)return out
  const pll=index.get(layerKey(after,bottom,'PLL'))
  if(!pll||pll.skip!==(p.start===p.end)&&!p.incomplete)return out
  let path
  const view=()=>{
    if(path===undefined){
      try{path=relativePath(row,{hold:row.startHold,notation:'r'})}
      catch{path=null}
    }
    return path
  }
  const first=sample(oll,o,row,view,slice)
  // 一步完成末层时，只有独立 OLL 的已知手序能证明随后是自然 PLL Skip。
  if(!oll.skip&&pll.skip&&!oll.methods.some(m=>m.match===first.method?.match))return out
  out.OLL=first
  out.PLL=sample(pll,p,row,view,slice)
  return out
}
