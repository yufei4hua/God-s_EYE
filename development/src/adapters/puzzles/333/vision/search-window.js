// 观察期仍完整录像、推理和核验。只缩短手序搜索的输入，不改原片时钟。
export const startBufferMs=200
export function searchWindow(rows,times,cut,mark,solve){
  const first=mark&&!mark.blind&&!mark.estimated&&Number.isFinite(mark.start)?
    times.findIndex(t=>t>=mark.start-startBufferMs/1000-1e-8):0
  const full=()=>solve(cut===rows.length?rows:rows.slice(0,cut))
  if(first<=0)return full()

  const range={bufferMs:startBufferMs,first,offset:0}
  let result
  if(cut-first>=4){
    try{
      result=solve(rows.slice(first,cut))
    }catch(error){
      range.reason=error.message
    }
  }
  // 首步贴在截取边界，内核可能把更早的真实转动压进第一帧，恢复全程定位。
  if(result?.ok&&result.events[0]?.frame===0)range.reason='首步位于搜索边界'
  if(!result?.ok||range.reason){
    range.reason??=result?.reason||'起表附近的有效帧不足'
    result=full()
  }else{
    range.offset=first
    // 动作、格网证据和姿态必须继续使用原片编号及时间轴。
    for(const e of result.events)e.frame+=first
    if(result.support){
      const support=new Float32Array(cut*3)
      support.set(result.support,first*3)
      result.support=support
    }
  }
  result.searchWindow=range
  return result
}
