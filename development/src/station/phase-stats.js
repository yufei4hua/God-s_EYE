import {eligible} from './trends.js'

export const metrics=[
  ['cross','Cross','#4475d2'],['fPause','F2L 停滞','#d87780'],['f','F2L 执行','#4475d2'],
  ['oPause','OLL 停滞','#d87780'],['o','OLL 执行','#179383'],
  ['pPause','PLL 停滞','#d87780'],['p','PLL 执行','#179383'],['auf','AUF','#8394ae'],
  ['cf','CF','#4475d2'],['op','OP','#179383']
]
export const metricNames=Object.fromEntries(metrics.map(([key,label])=>[key,label]))
const isPair=ch=>/^F2L [1-4]$/.test(ch?.name)
const measured=ch=>ch.steps>0&&ch.ms>0&&Number.isFinite(ch.ms)&&!ch.incomplete

// 每个可比较的单元格只生成一个字段。组合段用多个基准相加，不能拆成虚构的单段样本。
export function phaseFields(phases){
  const fields=[],parts={CF:[],OP:[]}
  const {chapters,subtotals}=phases
  function add(i,slot,value,keys,sample){
    if(Number.isFinite(value)&&value>=0)fields.push({i,slot,value,keys,sample})
  }
  for(const [i,ch] of chapters.entries()){
    if(!measured(ch))continue
    let keys,pause
    if(ch.name==='Cross'||/^X{1,4}C$/.test(ch.name)){
      const included=chapters.filter(c=>isPair(c)&&!c.steps&&c.note==='随十字完成').length
      const n=Math.max(included,ch.name==='Cross'?0:ch.name.length-1)
      keys=['cross',...Array(n).fill('f')]
    }else if(isPair(ch)){
      keys=['f']
      // 多对同一步归位时，第一行记动作，后续行共享结束位置，且没有自己的动作。
      for(let j=i+1;isPair(chapters[j]);j++){
        const next=chapters[j]
        if(next.steps!==0||next.end!==ch.end||next.incomplete)break
        keys.push('f')
      }
      pause='fPause'
    }else if(ch.name==='OLL'||ch.name==='ZBLL'){
      keys=ch.name==='OLL'?['o']:['o','p']
      pause='oPause'
    }else if(ch.name==='PLL'){
      keys=['p']
      pause='pPause'
    }else if(ch.name==='AUF')keys=['auf']
    else continue
    const single=keys.length===1
    add(i,'execution',ch.ms,keys,single)
    // 一次同步完成只有一次段前观察。按一次停滞比较，但不作为普通样本。
    if(pause)add(i,'pause',ch.pauseMs,[pause],single)
    if(single&&ch.group)parts[ch.group]?.push(keys[0])
  }
  for(const [group,normal] of [['CF','cross,f,f,f,f'],['OP','o,p']]){
    const i=chapters.findIndex(ch=>ch.group===group)
    if(i<0||!subtotals?.[group]||chapters.some(ch=>ch.group===group&&ch.incomplete))continue
    add(i,'subtotal',subtotals[group],[group.toLowerCase()],parts[group].join()===normal)
  }
  return fields
}

const empty=()=>Object.fromEntries(metrics.map(([k])=>[k,{n:0,sum:0,squares:0}]))
function accumulate(totals,values,sign){
  for(const [key,items] of Object.entries(values)){
    const s=totals[key]
    for(const t of items){
      s.n+=sign
      s.sum+=sign*t
      s.squares+=sign*t*t
    }
  }
}
function summarize({n,sum,squares}){
  if(!n)return null
  const mean=sum/n
  const variance=squares/n-mean*mean
  // 浮点时间戳可能给相同样本留下微小的正方差。
  const std=variance>Number.EPSILON*mean*mean*64?Math.sqrt(variance):0
  return {n,mean,std}
}
function snapshot(totals){
  return Object.fromEntries(metrics.map(([key])=>[key,summarize(totals[key])]))
}

// 分组内按把排序。排除本把时必须一次扣除它的所有单对样本。
export function phaseHistory(rows){
  const entries=[],byId=new Map(),totals=empty()
  for(const row of rows){
    const phases=row.result?.phases
    if(!eligible(row)||row.demo||row.dnf||!row.result?.ok||!phases?.timed||phases.unfinished||
      row.stopCheck?.status==='plus2'||!Array.isArray(phases.chapters))continue
    const values={}
    for(const {keys,value,sample} of phaseFields(phases))if(sample)(values[keys[0]]??=[]).push(value)
    if(!Object.keys(values).length)continue
    accumulate(totals,values,1)
    entries.push({num:row.num,at:row.stopped_at,values})
    if(row.record_id)byId.set(row.record_id,values)
  }
  entries.sort((a,b)=>a.at-b.at||a.num-b.num)
  const all=snapshot(totals)
  return {entries,all,excluding(id){
    if(!byId.has(id))return all
    const rest=structuredClone(totals)
    accumulate(rest,byId.get(id),-1)
    return snapshot(rest)
  }}
}

export function phaseBands(entries,width=20){
  const totals=empty(),out=[]
  for(let i=0;i<entries.length;i++){
    accumulate(totals,entries[i].values,1)
    if(i>=width)accumulate(totals,entries[i-width].values,-1)
    out.push({row:entries[i],stats:snapshot(totals)})
  }
  return out
}

export function comparePhase(field,baseline,threshold){
  const stats=field.keys.map(key=>baseline[key])
  if(stats.some(s=>!s||s.n<2))return null
  // 同步完成的不同对视作独立样本，组合耗时的方差相加。
  const mean=stats.reduce((t,s)=>t+s.mean,0)
  const std=Math.hypot(...stats.map(s=>s.std))
  if(!std)return null
  const z=(field.value-mean)/std
  return {mean,std,z,kind:Math.abs(z)>threshold?(z<0?'fast':'slow'):''}
}
