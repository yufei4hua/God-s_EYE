// 现场三阶多留一段画面作末态参考。手序搜索及停表判罚的原有截止点保持独立。
export const captureTailMs=600
export const motionTailMs=410

// 终态裁定和能否还原手序是两个独立结果。人工确认只处理停表状态，保留旧成绩的独立判罚。
export function stopVerdict(input,manual=false){
  const gate=input??{status:'assumed'}
  if(manual)return {...gate,automatic:gate.automatic??gate.status,status:manual==='plus2'?'plus2':'manual'}
  if(gate.status==='pending')return {...gate,status:'assumed'}
  return gate
}
export const overrideFor=row=>row.manualStop&&row.stopCheck?.status==='plus2'?'plus2':!!row.manualStop
export function manualPatch(r,penalty=false){
  if(r.manualStop){
    const state=r.stopBefore
    if(!state)throw Error('未保存原判定')
    return {...state,manualStop:false,stopBefore:null}
  }
  if(r.wrong)throw Error('请先核对打乱')
  const {analysis,result,dnf,tps,prestart,stopCheck,options}=r
  const stopBefore={analysis,result,dnf,tps,prestart,stopCheck,options}
  if(penalty)return {manualStop:true,stopBefore,stopCheck:stopVerdict(stopCheck,'plus2'),
    dnf:!!(dnf&&prestart?.count),analysis:result?.ok?'ready':result?.events?.length?'partial':'skipped',
    result:result?.ok||result?.events?.length?result:{...result,ok:false,reason:'未记录完整复原手序。'}}
  const keep=result?.ok&&!result.phases?.unfinished&&!result.blind?.missing
  return {manualStop:true,stopBefore,stopCheck:stopVerdict(stopCheck,true),
    dnf:!!(dnf&&prestart?.count),analysis:keep?'ready':'failed',tps:keep?tps:null,
    result:keep?result:{ok:false,reason:'已手动确认停表复原，尚无完整手序。'}}
}
