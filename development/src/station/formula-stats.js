import {recognize} from '../adapters/puzzles/333/review/formula-samples.js'
import {filtered} from './trends.js'

export function selectRange(rows,{range='all',count=100,from,to}={}){
  if(range==='date'){
    const start=from?new Date(from+'T00:00:00').getTime():-Infinity
    const end=to?new Date(to+'T00:00:00'):null
    if(end)end.setDate(end.getDate()+1)
    return rows.filter(r=>r.stopped_at>=start&&(!end||r.stopped_at<end.getTime()))
  }
  // Ledger 已按停表时间降序排列。先截取最近 N 把，再分别核验两个阶段。
  if(range==='n'||range==='100')return rows.slice(0,range==='100'?100:count)
  return filtered(rows,range)
}

function summary(values){
  if(!values.length)return null
  const mean=values.reduce((a,b)=>a+b,0)/values.length
  const std=Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/values.length)
  return {mean,std}
}
function metrics(entries){
  const times=entries.map(e=>e.timing).filter(Boolean)
  const steps=summary(entries.map(e=>e.steps??e.timing?.steps).filter(Number.isFinite))
  const result={n:entries.length,timed:times.length,steps}
  if(!times.length)return result
  for(const key of ['pause','exec','total'])result[key]=summary(times.map(t=>t[key]))
  result.tps=times.reduce((sum,t)=>sum+t.steps,0)/times.reduce((sum,t)=>sum+t.exec,0)
  if(times.length>=5){
    const sorted=times.map(t=>t.total).sort((a,b)=>a-b)
    const p=(sorted.length-1)*.25,i=Math.floor(p)
    const q=sorted[i]+(p-i)*(sorted[i+1]-sorted[i])
    result.saving=Math.max(0,result.total.mean-q)
  }
  return result
}
function compareMethods(a,b){
  return b.n-a.n||Number(!!b.timed)-Number(!!a.timed)||
    (a.exec?.std??Infinity)-(b.exec?.std??Infinity)||(a.exec?.mean??Infinity)-(b.exec?.mean??Infinity)
}
export function aggregate(library,samples){
  const result={}
  for(const family of ['PLL','OLL']){
    const byId=new Map(library[family].map(c=>[c.id,[]]))
    let count=0
    for(const sample of samples){
      const entry=sample?.[family],list=byId.get(entry?.id)
      if(list){list.push(entry);count++}
    }
    const cases=library[family].map(item=>{
      const entries=byId.get(item.id)
      // 同一固定轴路径可能对应多个教学手法。每把只记到选中的一个。
      const key=m=>m.grip?'grip/'+m.grip:'path/'+m.match
      const methods=new Map(item.methods.map(m=>[key(m),{method:m,uses:[]}]))
      for(const entry of entries){
        const m=entry.method
        if(!m)continue
        if(!methods.has(key(m)))methods.set(key(m),{method:m,uses:[]})
        methods.get(key(m)).uses.push(entry)
      }
      const ranked=Array.from(methods.values(),({method,uses})=>({
        ...method,...metrics(uses),equivalentCount:uses.filter(e=>e.method.equivalent).length
      })).sort(compareMethods)
      const stats=metrics(entries),frequency=count?entries.length/count:0
      return {...item,...stats,frequency,methods:ranked,gain:stats.saving==null?null:frequency*stats.saving}
    })
    result[family]={cases,count}
  }
  return result
}

export const nickname={'OLL 27':'Sune','OLL 26':'Anti-Sune'}
const queryKey=s=>s.toLowerCase().replace(/[\s-]/g,'').replace(/perm$/,'')
export function orderCases(cases,order,query=''){
  const q=queryKey(query)
  const items=cases.filter(c=>[c.name,c.id,nickname[c.name]||''].some(s=>queryKey(s).includes(q)))
  if(order==='name')return items
  const get=c=>order==='pause'||order==='exec'?c[order]?.mean:c[order]
  // 构建时已经按名称和编号排序，稳定排序让同分项继续沿用这个顺序。
  return items.sort((a,b)=>{
    const x=get(a),y=get(b)
    if(x==null||y==null)return Number(x==null)-Number(y==null)
    return order==='tps'?x-y:y-x
  })
}

// IndexedDB 每次刷新返回新对象。比较分析所依赖的字段，不要求数据库迁移，
// 不保留原始记录、视频、感知 Blob 或整段姿态。相同对象在本轮筛选中直接复用。
function revision(r){
  const {phases:p,events,viewTrace,info,ok}=r.result||{}
  return JSON.stringify([r.initial,r.jobStarted,r.duration_ms,r.dnf,r.wrong,r.demo,r.estimated,r.mode,
    r.stopCheck?.status,r.stopCheck?.corrections,ok,r.startHold,r.cameraSide,viewTrace?.n,info?.hz,
    p?.bottom,p?.manual,p?.ambiguous,p?.timed,!!p?.unfinished,p?.executionSteps,
    p?.chapters?.map(c=>[c.name,c.start,c.end,c.ms,c.pauseMs,c.incomplete,c.approximate,c.observationEnds?.length]),
    events?.map(e=>[e.move,e.ms,e.sec,e.frameMs,e.inferred])])
}
export function formulaCache(library,read=recognize){
  const index=new Map(Object.values(library).flat().map(c=>[c.key,c]))
  const cache=new Map(),versions=new WeakMap()
  return {
    // 仅识别正在复盘的单把。示例可查看局面，但不写入统计缓存。
    async identify(row){
      try{return await read(row.demo?{...row,demo:false}:row,index)}
      catch{return null}
    },
    prune(rows){
      const ids=new Set(rows.map(r=>r.record_id))
      for(const id of cache.keys())if(!ids.has(id))cache.delete(id)
    },
    async collect(rows,current,progress){
      const samples=[]
      let since=performance.now()
      for(const r of rows){
        if(!current())return null
        const id=r.record_id
        let hit=cache.get(id)
        if(!hit||versions.get(r)!==hit){
          const version=revision(r)
          if(!hit||hit.version!==version){
            let sample=null
            try{sample=await read(r,index)}catch{/* 无效的旧记录不能中断其他局面统计。 */}
            if(!current())return null
            hit={version,sample}
            cache.set(id,hit)
          }
          versions.set(r,hit)
        }
        samples.push(hit.sample)
        if(performance.now()-since>=10){
          progress(samples.length)
          await new Promise(resolve=>setTimeout(resolve,0))
          since=performance.now()
        }
      }
      return current()?aggregate(library,samples):null
    }
  }
}
