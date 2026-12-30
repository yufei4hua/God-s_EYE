import {opposite} from './view-math.js'

// 视觉事件只标出完成帧。用前一帧作为起点估计，丢帧时避免把整段空白算成转动。
// 同帧动作共享一个采样区间，分配只用于统计，不改动回放的 ms、sec 和 frame。
export function frameInterval(hz){
  return 1000/(Number.isFinite(hz)&&hz>=5&&hz<=125?hz:25)
}
function windows(events,hz){
  const spans=[]
  for(let i=0;i<events.length;){
    const end=events[i].ms
    let j=i+1
    while(j<events.length&&events[j].ms===end)j++
    const width=events[i].frameMs??frameInterval(hz)
    const begin=Math.max(end-width,events[i-1]?.ms??-Infinity)
    const step=(end-begin)/(j-i)
    for(let k=i;k<j;k++)spans.push({begin:begin+(k-i)*step,end:k===j-1?end:begin+(k-i+1)*step})
    i=j
  }
  return spans
}
// 原始手序按固定色轴记录，选手的 U 层是十字底色的对面。换握转体只在回放时插入。
// 只检查本段开头，连续顶层转动的最后一步用于对齐公式，其余归入段前观察。
export function observationCount({name,start,end},events,top){
  if(!/^(F2L [1-4]|OLL|PLL|ZBLL)$/.test(name))return 0
  let i=start
  while(i<end){
    const move=events[i]?.move
    if(move!==top&&move!==top+"'"&&move!==top+'2')break
    i++
  }
  return Math.max(0,i-start-1)
}

export function timePhases(phases,events,duration,hz){
  const timed=events.length>0&&events.every((e,i)=>Number.isFinite(e.ms)&&(!i||e.ms>=events[i-1].ms))
  const spans=timed?windows(events,hz):[]
  // 负时间戳仍供回放使用。计时起点以前的采样区间不占执行或停滞时间。
  if(duration>0)for(const step of spans){
    step.begin=Math.max(0,step.begin)
    step.end=Math.max(0,step.end)
  }
  const total=timed?Math.max(duration,events.at(-1).ms):null
  const top=opposite(phases.bottom??'D')
  let execution=0,pause=0,executionSteps=0
  const chapters=phases.chapters.map(ch=>{
    const {name,start,end,steps}=ch
    const group=/^(Cross|X{1,3}C|F2L [1-4])$/.test(name)?'CF':/^(OLL|PLL|ZBLL)$/.test(name)?'OP':null
    const observed=steps?observationCount(ch,events,top):0
    const turns=steps-observed
    executionSteps+=turns
    let ms=null,pauseMs=null
    // 与分段使用同一份帧内插值，避免同帧观察步被画到执行区间。
    const observationEnds=observed?spans.slice(start,start+observed).map(span=>span.end):[]
    if(timed&&steps){
      const first=spans[start+observed].begin
      ms=spans[end-1].end-first
      // 空段不占时间。起表到首段的等待单列，之后的停滞归入即将开始的阶段。
      pauseMs=Math.max(0,first-(spans[start-1]?.end??0))
      execution+=ms
      pause+=pauseMs
    }else if(timed&&name==='收尾')ms=total-spans.at(-1).end
    return {...ch,group,ms,pauseMs,observationEnds,tps:turns&&ms>0?1000*turns/ms:null}
  })
  const subtotals={CF:0,OP:0}
  for(const ch of chapters)if(ch.group)subtotals[ch.group]+=(ch.ms??0)+(ch.pauseMs??0)
  return {...phases,chapters,timed,duration_ms:total,subtotals:timed?subtotals:null,
    spanMs:timed?total-Math.min(0,spans[0].begin):null,
    executionMs:timed?execution:null,pauseMs:timed?pause:null,
    executionSteps,executionTps:execution>0?1000*executionSteps/execution:null,
    tps:total>0?1000*phases.htm/total:null}
}

// 旧库原本只保存各段结束时间差。读取时沿用原分段边界，不改写数据库或历史判定。
export function withPhaseTiming(row){
  const result=row?.result,phases=result?.phases
  if(!phases?.chapters||!result.events?.length)return row
  if('executionSteps' in phases&&!(phases.spanMs>phases.duration_ms&&row.duration_ms>0))return row
  const updated=timePhases(phases,result.events,row.duration_ms,result.info?.hz)
  return {...row,result:{...result,phases:updated}}
}
