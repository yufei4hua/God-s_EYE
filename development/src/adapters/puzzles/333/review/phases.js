import {frameInterval,timePhases,withPhaseTiming} from './phase-timing.js'
import {missingTurn} from '../vision/stop.js'
import {stopVerdict,overrideFor} from '../vision/stop-rule.js'
import physics from '../../../../vendor/min2phase.js'

export const faces='URFDLB'
export const solved=Array.from(faces,f=>f.repeat(9)).join('')
const opposite=f=>faces[(faces.indexOf(f)+3)%6]
export function canonical(moves){
  const stack=[]
  for(const move of moves){
    const f=faces.indexOf(move[0]),axis=f%3,j=f<3?1:2
    if(stack.at(-1)?.[0]!==axis)stack.push([axis,0,0])
    const row=stack.at(-1)
    row[j]=(row[j]+(move[1]==='2'?2:move[1]==="'"?3:1))%4
    if(!row[1]&&!row[2])stack.pop()
  }
  return stack.flatMap(([axis,p,q])=>[p,q].flatMap((v,k)=>v?[faces[axis+3*k]+['','','2',"'"][v]]:[]))
}
async function matches(family,events,top,tables){
  if(!events.length||events.some(e=>e.inferred))return false
  const samples=tables.layouts[top].maps.map(map=>{
    const word=canonical(events.map(e=>map[e.move]))
    while(word[0]?.startsWith('U'))word.shift()
    while(word.at(-1)?.startsWith('U'))word.pop()
    return word.join(' ')
  })
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(samples.sort()[0]))
  const key=Array.from(new Uint8Array(hash,0,16),x=>x.toString(16).padStart(2,'0')).join('')
  return tables.cases[family].includes(key)
}
function milestones(states,moves,bottom,layout){
  const top=opposite(bottom),names=Object.keys(layout.pairs)
  const good=(s,ids)=>ids.every(j=>s[j]===solved[j])
  const rows=states.map(s=>{
    const edges=layout.cross.filter(piece=>good(s,piece)).length
    const pairs=names.map(k=>good(s,layout.pairs[k]))
    const f2l=edges===4&&pairs.every(Boolean)
    return {edges,pairs,f2l,ori:f2l&&good(s,layout.face),
      eo:f2l&&good(s,layout.face.filter((_,i)=>i%2))}
  })
  let auf=moves.length
  while(auf&&moves[auf-1][0]===top)auf--
  const f=rows.findIndex(o=>o.f2l)
  const aligned=rows.flatMap((row,i)=>row.edges===4&&i<=f?[i]:[])
  let x=aligned.at(-1)
  for(let j=0;j<aligned.length-1;j++){
    const a=aligned[j],b=aligned[j+1]
    if(b===a+1||a===0){x=a;break}
    if(moves[a-1][0]===moves[a][0]||rows.slice(a+1,b).some(r=>r.edges<=2))continue
    if(b-a<=8&&(rows[b].pairs.some(Boolean)||b<f)){x=a;break}
  }
  const anchors=aligned.filter(i=>i>=x)
  const included=[]
  const slots=names.map((slot,index)=>{
    const lost=anchors.findLastIndex(i=>!rows[i].pairs[index])
    const end=anchors[lost+1]
    let note=''
    if(end===x){
      if(rows.slice(0,x+1).every(r=>r.pairs[index]))note='初态已有'
      else{note='随十字完成';included.push(slot)}
    }
    return {slot,end,note}
  }).sort((a,b)=>a.end-b.end)
  const oll=rows.findIndex((o,i)=>i>=f&&o.ori)
  const score=1.6*x+slots.reduce((sum,s)=>sum+s.end,0)+f-.1*(anchors.length-1)
  return {top,bottom,x,f,oll,auf,slots,included,score,eo:rows[f].eo}
}

// 仅在明确判为 +2 时允许差一步的末态。分段边界可参照还原位置，计数和时间只来自实际手序。
export async function analyze(initial,events,duration,bottom=null,tables=globalThis.GE_PHASES,hz,gate=null){
  const states=[initial], moves=events.map(e=>e.move)
  if(!events.length||!(duration>=0))throw Error('没有有效手序或计时')
  for(const move of moves)states.push(physics.applyMove(states.at(-1),move))
  const final=states.at(-1)
  const missing=gate?.status==='plus2'?missingTurn(final,gate):null
  if(initial===solved||(gate?.status==='plus2'?!missing:final!==solved))throw Error('手序从打乱出发未能复原')
  const path=missing?[...moves,missing]:moves
  if(missing)states.push(solved)
  const choices=Array.from(faces,b=>milestones(states,path,b,tables.layouts[b])).sort((a,b)=>a.score-b.score)
  const c=choices.find(o=>o.bottom===bottom)||choices[0]
  const {x,f,oll,auf,top,included,slots}=c
  const chapters=[]
  function add(name,start,end,note='',extra={}){
    if(missing&&end>moves.length&&start<=moves.length){
      note='未完成 · 差一步'
      extra={...extra,incomplete:true,tag:''}
    }
    start=Math.min(start,moves.length)
    end=Math.min(end,moves.length)
    const steps=end-start
    if(steps<0)throw Error('阶段先后顺序有误')
    chapters.push({name,start,end,steps,note:!steps&&!note?'Skip':note,
      moves:moves.slice(start,end).join(' '),
      approximate:events.slice(start,end).some(e=>e.inferred),...extra})
  }
  add(['Cross','XC','XXC','XXXC'][included.length]||'Cross',0,x,
      included.length?'十字带入 '+included.join('、'):x?'':'初态已有')
  let prev=x
  for(let i=0;i<4;i++){
    const {end,slot}=slots[i]
    let tag='',note=slots[i].note||(prev===end?'与上一对同步':'')
    if(i===3&&end<=moves.length&&end>prev&&c.eo){
      if(await matches('zbls',events.slice(prev,end),top,tables))tag='ZBF2L / ZBLS'
      else note='末槽后顶棱已定向'
    }
    add('F2L '+(i+1),prev,end,note,{slot,tag})
    prev=end
  }
  const single=oll<=moves.length&&f<oll&&oll===auf&&c.eo
  if(single&&await matches('zbll',events.slice(f,auf),top,tables))add('ZBLL',f,auf,'手序和局面匹配')
  else{add('OLL',f,oll,single?'疑似一段完成末层':'');add('PLL',oll,auf)}
  add('AUF',auf,path.length,auf===path.length?'无需调整':'')
  add('收尾',moves.length,moves.length,'末步至停表')
  if(chapters.reduce((sum,q)=>sum+q.steps,0)!==moves.length)throw Error('分段步数不一致')
  return timePhases({chapters,...(missing?{unfinished:{final,missing}}:{}),bottom:c.bottom,htm:moves.length,manual:!!bottom,
    ambiguous:!bottom&&(choices[1].score-choices[0].score<2||x>Math.max(16,moves.length*.56)),
    templates:tables.cases.version},events,duration,hz)
}

export function inspection(times,support,start){
  if(!times||!support||!(start>0))return 'unknown'
  // 不依据一个失配帧或缺乏证据判错。只在观察期清晰地拍到了连续复原面时给出矛盾提示。
  let first=null,disagree=0,positive=0,span=0
  for(let i=0;i<times.length&&times[i]<start-.1;i++){
    const [mass,fit,uniform]=support.subarray(i*3,i*3+3)
    if(mass>5&&fit>.84)positive++
    if(mass>8&&fit<.66&&uniform>.94){
      first??=times[i];disagree++;span=Math.max(span,times[i]-first)
    }else if(mass>4)first=null
  }
  if(positive>=3)return 'match'
  return disagree>=7&&span>.45?'wrong':'unknown'
}
// 搜索要求终态能复原，但最后一步可能位于录像末端，没有足够画面复核。
// 只对有原始观测时间轴的视觉结果提示，不影响手序、分段、计时和成绩。
export function tailCaution(frames,end,last){
  if(!Number.isInteger(frames)||!Number.isFinite(end)||!Number.isInteger(last?.frame)||
    !Number.isFinite(last?.sec)||last.frame<0||last.frame>=frames||last.sec>end+.001)return null
  const remaining=frames-last.frame-1,span=Math.max(0,end-last.sec)
  if(remaining>=3&&span+.000001>=.1)return null
  return {remaining,ms:Math.round(span*1000)}
}
export function tailMessage(check){
  if(!check)return ''
  return '末步待核 · '+(check.remaining?'末步后仅有 '+check.remaining+' 帧，覆盖 '+check.ms+' 毫秒。':'末步落在最后一帧。')+
    '片尾画面不足以确认最后一次转动，请对照原片。'
}

// 用原始色轴逐步比较 54 格。只剥离起表前回到给定打乱的最长前缀，
// 不动选手视角的转体记法，也不跨过起表点抵消真实动作。
function inspectionPrefix(row,events){
  if(row.estimated||row.mode==='blind'||row.mode==='smart'&&!row.imported||
      !(events[0]?.ms<0)||!row.initial)return 0
  let state=row.initial,cut=0
  for(let i=0;i<events.length-1&&events[i].ms<0;i++){
    state=physics.applyMove(state,events[i].move)
    if(state===row.initial)cut=i+1
  }
  return cut
}

export async function reviewMoves(row,raw,gate,bottom,hz,cut=inspectionPrefix(row,raw)){
  const events=cut?raw.slice(cut):raw
  // 正常和 +2 都从原始打乱重新验证剩余手序的终点，再计算分段。
  const phases=await analyze(row.initial,events,row.duration_ms,bottom,undefined,hz,gate)
  return {events,phases,final:phases.unfinished?.final??solved,
    ...(cut?{inspectionEvents:raw.slice(0,cut)}:{})}
}

// 旧版记录按需修正显示。读取成绩不写回历史库，旧判罚和原始动作保留。
export async function reviewHistory(row){
  const current=withPhaseTiming(row)
  const r=current?.result
  if(!r?.ok||!r.phases?.chapters||!r.events?.length||r.inspectionEvents)return current
  try{
    const cut=inspectionPrefix(current,r.events)
    if(!cut)return current
    const path=await reviewMoves(current,r.events,r.phases.unfinished?current.stopCheck:null,
      r.phases.manual?r.phases.bottom:null,r.info?.hz,cut)
    return {...current,tps:path.phases.tps,result:{...r,...path}}
  }catch{
    // 无法重新验证的旧版记录仍可按原手序查看。
    return current
  }
}

export async function finish(row,answer){
  const {info,ok,reason,attempts,method,mirror,fallback,liveInfo}=answer
  const output={info,ok,reason,attempts,method,mirror,fallback,liveInfo}
  const recorded={videoSeconds:info.videoSeconds,analysis:ok?'ready':'failed',
    result:output,tps:null,prestart:null,dnf:false}
  const interval=frameInterval(info.hz)
  const events=(answer.events||[]).map(e=>{
    const delta=(e.sec-answer.times?.[e.frame-1])*1000
    return {...e,frameMs:delta>0&&delta<=1.5*interval?delta:interval}
  })
  let start=row.sync?.start
  let duration=row.duration_ms
  if(row.estimated){
    // 无计时标记时也包含首步的采样区间，避免单步录像被估成 1 毫秒。
    start=events.length?events[0].sec-events[0].frameMs/1000:0
    duration=events.length?(events.at(-1).sec-start)*1000:info.videoSeconds*1000
    recorded.duration_ms=duration
    recorded.sync={start,estimated:true}
  }else{
    recorded.check=row.verification?.status||inspection(answer.times,answer.support,start)
  }
  // 重新识别估时录像时也要清掉上一次的片尾判定。
  const gate=recorded.stopCheck=row.estimated&&!answer.stopCheck&&!row.manualStop?
    null:stopVerdict(answer.stopCheck,overrideFor(row))
  if(gate?.status==='plus2'&&(!ok||!events.length||
    !missingTurn(events.reduce((s,e)=>physics.applyMove(s,e.move),row.initial),gate))){
    recorded.analysis='skipped'
    output.ok=false
    output.reason=(reason||'未找到与停表末态一致的手序')+'，请查看原片或重新解算。'
    return recorded
  }
  if(!row.estimated&&gate?.status==='unsolved'){
    recorded.dnf=true
    recorded.analysis='skipped'
    output.ok=false
    output.reason='连续多帧有明显混色。请对照录像核验停表状态。'
    return recorded
  }
  if(!ok)return recorded
  for(let i=0;i<events.length;i++){
    const e=events[i]
    e.ms=(e.sec-start)*1000
    e.shared=Number.isInteger(e.frame)&&(e.frame===events[i-1]?.frame||e.frame===events[i+1]?.frame)
  }
  const check=tailCaution(answer.times?.length,answer.times?.at(-1),events.at(-1))
  if(check)output.tailCaution=check
  Object.assign(output,await reviewMoves({...row,duration_ms:duration},events,gate,null,info.hz))
  if(events.length&&answer.viewTrace)output.viewTrace=answer.viewTrace
  recorded.tps=output.phases.tps
  return recorded
}
