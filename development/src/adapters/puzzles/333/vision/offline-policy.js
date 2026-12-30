import {startBufferMs} from './search-window.js'

// 保留搜索缓冲之前的少量画面供定位器预热。完整解码保留原始 PTS，
// 早于该点的帧不绘制、不裁剪、不送入模型。短片和不确定的时间轴沿用全片。
export function visionStart(mark,duration){
  if(!mark||mark.blind||mark.estimated||!Number.isFinite(mark.start)||
    mark.start<1.6||!(mark.at>mark.start)||duration-mark.start<.4)return 0
  return mark.start-startBufferMs/1000-.45
}

// 只在搜索完毕后平移索引。动作 sec 和持方轨迹已使用原始 PTS，无需再次平移。
export function restoreTimeline(answer,prefix){
  const n=prefix.length
  if(!n)return
  const {info}=answer
  info.omitted=n
  info.processedFrames=info.frames
  info.frames+=n
  if(answer.times)answer.times=prefix.concat(answer.times)
  if(answer.support){
    const support=new Float32Array(3*n+answer.support.length)
    support.set(answer.support,3*n)
    answer.support=support
  }
  for(const event of answer.events||[])event.frame+=n
  const range=info.searchWindow
  if(range){
    range.offset+=n
    range.first+=n
  }
}

// 仅约束首遍未解出的自动任务。打乱冲突只影响是否重新取景，不影响首遍搜索或判罚。
export function reviewLimit(policy,info,remaining){
  if(!policy)return ''
  if(policy.review)return '已完成后台原片复核'
  if(policy.conflict)return '打乱核验有冲突，已按给定打乱尝试解算'
  if(remaining<Math.max(500,info.inference+info.search))return '剩余时间不足以再处理一遍'
  if(info.points>=18&&info.sparseRatio<.06)return '格心覆盖稳定，未重复取景'
  return ''
}
