import {hasStopPenalty} from '../../../core/score.js'
import {parallelCPU} from './vision/parallel.js'
import {calibrateYellowWhite} from './vision/yellow-white.js'
import {encodePoints,passLog} from './vision/diagnostics.js'
import {stopVerdict,motionTailMs} from './vision/stop-rule.js'
import {geometryPath} from './vision/geometry-track.js'
import {warmStats,rebalance} from './vision/chroma.js'
import {ReviewTracker} from './vision/review-track.js'
import {trackHealth} from '../../../capture/video-health.js'
import { Input, BlobSource, VideoSampleSink, ALL_FORMATS } from 'mediabunny'
import {Network} from './network.js'
import {Assets} from '../../../core/assets.js'
import { Engine } from './vision/engine.js'
import {packPose} from './vision/view-evidence.js'
import { Tracker } from './vision/track.js'
import {searchOp} from './op/search.js'

import {visionStart,restoreTimeline,reviewLimit} from './vision/offline-policy.js'
import {searchWindow} from './vision/search-window.js'
import {checkStop,tailSupport,confirmedInTime} from './vision/stop.js'
const engine=new Engine()
let network, current, previewTracker, previewKey, peer, parallelScript, priority='idle', wake
const tick=()=>performance.now()
const emit=(type,body={})=>postMessage({type,...body})

function parallel(model){
  if(!parallelScript||priority!=='idle')return false
  if(peer?.model!==model){
    peer?.stop()
    peer=parallelCPU(parallelScript,network.assets.entries,model)
  }
  return !!peer?.ready
}

// 同步 WASM 连续返回时，定期交还消息循环，允许实时队列通知后台暂停或恢复。
let lastYield=0
async function cooperate(){
  if(tick()-lastYield>=50){
    await new Promise(resolve=>setTimeout(resolve,0))
    lastYield=tick()
  }
  while(priority==='paused')await new Promise(resolve=>{wake=resolve})
}

function markers(observation) {
  const {matrix:m}=observation, points=[]
  for(let i=0;i<m.length;i+=22){
    if (m[i]<.4)continue
    let c=0
    for(let j=1;j<6;j++)if(m[i+3+j]>m[i+3+c])c=j
    points.push([(m[i+1]+.5)/192,(m[i+2]+.5)/192,c,m[i]])
  }
  return points
}
async function infer(batch,model){
  const out=await network.run(model,batch.map(item=>item.rgba))
  const step=29*2304
  return batch.map(({rgba},i)=>engine.unpack(out.subarray(i*step,(i+1)*step),rgba))
}
class Clip {
  constructor(opts,hz,live,review=null,seed=null){
    this.opts=opts;this.hz=hz;this.live=live
    this.review=review?.refined?'geometry':review?'review':null
    this.tracker=seed?null:review||new Tracker(engine,hz,opts)
    this.times=[];this.rows=[];this.rois=[]
    this.started=tick();this.batch=network.batch(live)
    this.inference=0;this.tracking=0;this.lastUpdate=0;this.lastStamp=-1
    if(seed){
      this.rows=seed.rows;this.times=seed.times;this.rois=seed.rois
      this.first=seed.info
    }
  }
  async append(image,t){
    if(t<=this.lastStamp||!Number.isFinite(t))return
    this.lastStamp=t
    if(this.times.length+this.tracker.frames.length>=7200)throw Error('一次最多分析 7200 帧，请截取单把录像')
    const begin=tick()
    this.tracker.add(image,t)
    this.tracking+=tick()-begin
    if(this.tracker.frames.length>=this.batch+this.tracker.lag)await this.drain(this.batch)
  }
  async drain(count){
    const start=tick(),batch=this.tracker.take(count)
    const t=tick();this.tracking+=t-start
    let result
    if(count===2&&parallel(this.opts.model)){
      const other=peer.predict(batch[1].rgba)
      result=await infer([batch[0]],this.opts.model)
      const pred=await other
      if(pred){
        result.push(engine.unpack(pred,batch[1].rgba))
        this.parallelFrames=(this.parallelFrames||0)+2
      }else result.push(...await infer([batch[1]],this.opts.model))
    }else result=await infer(batch,this.opts.model)
    this.inference+=tick()-t
    this.rois.push(...batch.map(r=>r.roi))
    this.times.push(...batch.map(r=>r.stamp));this.rows.push(...result)
    const age=tick()-this.started
    if(age-this.lastUpdate>(this.live?85:180)){
      this.lastUpdate=age
      emit('progress',{label:this.review==='geometry'?'按格心校准取景':this.review?'复查原片':'识别画面',done:this.rows.length,sec:this.times.at(-1),duration:this.duration,
        fps:1000*this.rows.length/age,model:this.opts.model,live:this.live})
      if(this.live)emit('points',{points:markers(result.at(-1)),roi:batch.at(-1).roi,
        grid:engine.grid(result.at(-1)),stamp:this.times.at(-1),live:true})
    }
  }
  async finish(initial,deep,mark,poseOnly=false,pointsOnly=false){
    const queue=this.tracker?.frames
    while(queue?.length){
      if(!this.live)await cooperate()
      await this.drain(Math.min(this.batch,queue.length))
    }
    this.tracker=null
    const n=this.times.length
    if (n<4 || this.times.at(-1)-this.times[0]<.15)throw Error('视频中没有足够的有效帧')
    const hz=(n-1)/(this.times.at(-1)-this.times[0])
    if(hz<5||hz>125)throw Error('有效画面共 '+n+' 帧，实测 '+hz.toFixed(1)+' FPS，解算需要 5 至 125 FPS。')
    // 每遍取景独立校准，停表检查、搜索和导出使用同一组格心。
    const calibrated=this.first?{rows:this.rows,info:this.first.yellowWhite}:calibrateYellowWhite(this.rows)
    this.rows=calibrated.rows
    if(poseOnly){
      const obs=engine.solve(this.rows,hz,initial,label=>emit('progress',{label}),false,false,null,true)
      if(!obs.cam)throw Error(obs.reason||'画面不足以估计持方')
      return {...obs,times:this.times,hz}
    }
    const info=this.first?{...this.first}:{...network.describe(),yellowWhite:calibrated.info,model:this.opts.model,locator:this.review||(this.opts.roi?'manual':this.opts.locator),
      frames:n,hz,videoSeconds:this.duration||this.times.at(-1),inference:this.inference,tracking:this.tracking,
      source:this.live?'live':'file',processing:tick()-this.started,
      points:this.rows.reduce((s,r)=>s+r.matrix.length/22,0)/n}
    if(this.parallelFrames)info.parallelFrames=this.parallelFrames
    if(parallelScript&&peer?.reason)info.parallelIssue=peer.reason
    const files=network.assets.entries
    info.modelHash=files[this.opts.model+'.onnx']?.sha256
    info.engineHash=files['engine.wasm']?.sha256
    if(pointsOnly)return {info}
    if(!this.live||this.first)await cooperate()
    const gateStart=tick()
    const blind=!!mark?.blind
    if(mark?.estimated)mark={...mark,at:this.times.at(-1),slack:0}
    let stopCheck=mark?stopVerdict(checkStop(this.times,this.rows,row=>engine.grid(row),mark),mark.manual):null
    // 普通录像缺少起停标记时只防止补入片尾缺少的一步，不根据片尾新增 DNF。
    if(!blind&&mark?.estimated&&stopCheck.status!=='plus2')stopCheck=null
    const assist=tailSupport(this.times,this.rows,row=>engine.grid(row),mark,stopCheck)
    info.gateMs=tick()-gateStart
    const before=tick()
    const search=(rows,cut,solve)=>searchWindow(rows,this.times,cut,mark,solve,this.trimmed)
    const progress=(label,done,total)=>emit('progress',{label:this.first?'复用实时格心 · '+label:this.review?'复查 · '+label:label,done,total})
    const penalty=stopCheck?.status==='plus2'?stopCheck:null
    // 即使恢复缺一步的手序耗尽预算，也要保留已经确认的停表判罚。
    if(penalty&&!blind)emit('progress',{label:'已识别 +2，搜索手序',penalty})
    const until=ms=>this.times.findLastIndex(t=>t<=mark.at+ms/1000+.00001)+1
    let cut=blind||penalty?until(mark.slack):mark?.tailMs?until(motionTailMs):n
    let result
    // 补录只能佐证原有时限内完成的手序。若搜索把动作放进补录段，退回原窗口和原判定。
    if(assist){
      const extended=until(mark.tailMs)
      try{
        const trial=search(this.rows,extended,rows=>
          engine.solve(rows,hz,initial,progress,deep))
        if(trial.searchWindow?.boundary)info.tailBoundary=true
        if(confirmedInTime(trial,this.times,mark)){
          result=trial
          cut=extended
          stopCheck={...stopCheck,status:'assumed',tailConfirmed:true}
        }
      }catch(error){info.tailIssue=error.message}
    }
    if(!blind&&stopCheck?.status==='unsolved'){
      info.search=assist?tick()-before:0;info.wall=tick()-this.started;info.memory=engine.w.memory.buffer.byteLength
      return {ok:false,reason:'拍表时未复原',stopCheck,info}
    }
    try{
      if(cut<4)throw Error('停表前没有足够的有效帧')
      result??=search(this.rows,cut,rows=>
        engine.solve(rows,hz,initial,progress,deep,false,
          blind?{mark,gate:stopCheck,times:this.times}:null,false,penalty))
    }catch(error){
      if(!penalty)throw error
      // 搜索失败不改变已经由停表画面确定的 +2。
      result={ok:false,reason:error.message}
    }
    if(!blind&&!penalty&&!result.ok&&this.review==='geometry'&&deep){
      const light=info.light=warmStats(this.rows)
      if(light.retry){
        const start=tick()
        const corrected=rebalance(this.rows)
        const adjusted=search(corrected,cut,rows=>
          engine.solve(rows,hz,initial,(label,done,total)=>progress('红橙校正 · '+label,done,total),deep,true))
        light.ms=tick()-start
        light.ok=adjusted.ok
        light.attempts=adjusted.attempts;light.reason=adjusted.reason
        if(adjusted.ok){
          light.before=result.attempts
          this.corrected=corrected
          result=adjusted
        }
      }
    }
    if(result.searchWindow){
      info.searchWindow=result.searchWindow
      delete result.searchWindow
    }
    info.search=tick()-before
    info.wall=tick()-this.started
    if(this.first){
      info.resumeMs=info.wall
      info.wall+=this.first.wall
      info.search+=this.first.search
    }
    info.memory=engine.w.memory.buffer.byteLength
    if(result.events)for(const item of result.events)item.sec=this.times[item.frame]
    if(result.poses){
      result.viewTrace=packPose(result.poses,this.times.slice(info.searchWindow?.offset??0,cut))
      info.poseMs=result.poseMs
      delete result.poses
    }
    // 时间戳只在搜索完成后用于回放对齐和检查观察时间。
    if(result.support||result.proof)result.times=this.times.slice(0,cut)
    return {...result,stopCheck,info}
  }
}

// 只有最终选中的一遍会持久化格心。诊断失败不能使一把成功的复盘变成失败。
async function attach(answer,clip,origin='recorded'){
  try{answer.perception=await encodePoints(clip,answer.info,origin)}
  catch(e){answer.info.traceIssue=e.message||'无法保存感知结果'}
  return answer
}
async function video(file,opts,initial,deep,mark,poseOnly=false,pointsOnly=false,policy=null) {
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS})
  try{
    const track=await input.getPrimaryVideoTrack()
    if (!track||!(await track.canDecode())) throw Error('浏览器不支持此视频编码，请使用 H.264 MP4 或 WebM')
    const first=await track.getFirstTimestamp()
    const duration=(await track.computeDuration())-first
    if(!Number.isFinite(duration)||duration<=0)throw Error('无法读取影片时长')
    if(duration>600)throw Error('请选择 10 分钟以内的单把视频')
    const health=await trackHealth(track)
    if(!health.usable)throw Error(health.issue)
    const rate=health.hz
    const step=Math.max(1,Math.ceil(rate/61),Math.ceil(duration*rate/7160))
    const hz=rate/step
    let from=visionStart(mark,duration)
    const remaining=()=>policy?policy.until-performance.timeOrigin-tick():Infinity
    // 多遍解码使用相同的采样与 PTS 去重规则。所有阶段都只读本段视频。
    async function visit(take,prefix){
      const sink=new VideoSampleSink(track)
      let decoded=0,last=-1
      for await(const sample of sink.samples()){
        try{
          if(decoded++%step!==0)continue
          const stamp=Math.max(0,sample.timestamp-first)
          if(!Number.isFinite(stamp)||stamp<=last)continue
          last=stamp
          if(stamp<from-1e-8){
            prefix?.push(stamp)
            continue
          }
          await cooperate()
          await take(sample,stamp)
        }finally{sample.close()}
      }
      return decoded
    }
    const clips=new WeakMap()
    async function decode(clip){
      clip.duration=duration
      const tracker=clip.tracker
      const prefix=[]
      const decoded=await visit((sample,stamp)=>clip.append(sample,stamp),prefix)
      clip.trimmed=prefix.length>0
      if(clip.review&&tracker.i!==tracker.times.length)throw Error('原片复查帧数不一致')
      const out=await clip.finish(initial,deep,mark,poseOnly,pointsOnly)
      if(poseOnly)return out
      restoreTimeline(out,prefix)
      out.info.sparseRatio=clip.rows.filter(r=>r.matrix.length<10*22).length/clip.rows.length
      if(!clip.review||out.ok||hasStopPenalty(out.stopCheck))clips.set(out,clip)
      out.info.decoded=decoded
      out.info.stride=step
      return out
    }
    const begin=tick()
    let primary
    try{primary=await decode(new Clip(opts,hz,false))}
    catch(error){
      if(!from)throw error
      // 起表附近断帧导致短窗口没有足够画面，恢复旧版的全片解码。
      from=0
      primary=await decode(new Clip(opts,hz,false))
      primary.info.windowIssue=error.message
      primary.info.wall=tick()-begin
    }
    const short=primary.info
    if(from&&short.omitted&&!primary.ok&&(short.tailBoundary||short.searchWindow?.boundary||
      !policy&&primary.stopCheck?.status!=='unsolved')){
      from=0
      emit('progress',{label:'按完整时间轴重新定位'})
      primary=await decode(new Clip(opts,hz,false))
      const info=primary.info
      info.windowIssue=short.searchWindow?.reason||'短窗口未解出手序'
      info.processedFrames=info.frames+short.processedFrames
      for(const field of ['tracking','inference','search','processing','parallelFrames'])
        info[field]=(info[field]||0)+(short[field]||0)
      info.wall=tick()-begin
    }
    if(poseOnly)return primary
    if(pointsOnly)return attach(primary,clips.get(primary),'recomputed')
    // 仅在离线深搜失败时重定位。手选框和已经复原的路径不改动。
    if(hasStopPenalty(primary.stopCheck)||primary.ok||!deep||opts.roi||mark?.blind&&primary.events?.length)return attach(primary,clips.get(primary))
    const limit=reviewLimit(mark?.blind?null:policy,primary.info,remaining())
    if(limit){
      primary.info.reviewSkipped=limit
      return attach(primary,clips.get(primary))
    }
    const before=tick()
    const passes=[primary]
    let issue
    try{
      const tracker=new ReviewTracker(engine,hz)
      const clip=new Clip(opts,hz,false,tracker)
      let notice=-Infinity
      await visit((sample,stamp)=>{
        const start=tick()
        tracker.inspect(sample,stamp)
        const now=tick()
        clip.tracking+=now-start
        if(now-notice>220){
          emit('progress',{label:'复查 · 定位整段轨迹',done:tracker.times.length,
            total:Math.ceil(health.frames/step)})
          notice=now
        }
      })
      if(policy&&remaining()<primary.info.inference)issue='剩余时间不足以重新推理'
      else if(!tracker.seal())issue='未找到持续的魔方区域'
      else{
        const extra=await decode(clip)
        passes.push(extra)
        if(!extra.ok&&!hasStopPenalty(extra.stopCheck)&&(!policy||mark?.blind)){
          // 不缓存全片像素。用预测格心校正候选框，再按同一时间轴从原片取样。
          const t=tick()
          const boxes=geometryPath(tracker.boxes,clip.rows,hz,tracker.scale.pad)
          clip.rows=[]
          if(boxes){
            tracker.boxes=boxes;tracker.i=0;tracker.refined=true
            const refined=new Clip(opts,hz,false,tracker)
            refined.tracking=tick()-t
            passes.push(await decode(refined))
          }
        }
      }
    }catch(e){issue=e?.message||'复查未完成'}
    const answer=passes.find(p=>hasStopPenalty(p.stopCheck))||passes.find(p=>p.ok)||primary
    const all=passes.map(p=>p.info)
    const info={...answer.info}
    info.review={firstMs:primary.info.wall,extraMs:tick()-before,ok:answer.ok,issue,
      firstLocator:primary.info.locator,firstPoints:primary.info.points,
      reviewPoints:all[1]?.points,geometryPoints:all[2]?.points,light:all[2]?.light,passes:all.length}
    for(const k of ['tracking','inference','search','processing'])
      info[k]=all.reduce((sum,x)=>sum+x[k],0)
    info.processedFrames=all.reduce((sum,x)=>sum+(x.processedFrames??x.frames),0)
    info.parallelFrames=all.reduce((sum,x)=>sum+(x.parallelFrames||0),0)
    info.memory=Math.max(...all.map(x=>x.memory))
    info.wall=tick()-begin
    info.passes=passes.map(passLog)
    return attach({...answer,info},clips.get(answer))
  }finally{input.dispose()}
}

async function command(msg){
  switch (msg.type) {
    case 'initNetwork':
      network=new Network(new Assets(msg.assets))
      await network.start('wasm',msg.model)
      return true
    case 'predict':return network.run(msg.model,[msg.rgba])
    case 'init':{
      const a=new Assets(msg.assets)
      network=new Network(a)
      await Promise.all([engine.start(a),network.start(msg.preference,msg.model)])
      parallelScript=network.describe().provider==='wasm'&&msg.parallelScript
      if(msg.liveWorker)parallel(msg.model)
      return network.describe()
    }
    case 'preview':{
      const key=JSON.stringify(msg.opts)
      if(previewKey!==key||!previewTracker){
        previewTracker=new Tracker(engine,msg.opts.previewHz||12,msg.opts)
        previewKey=key
      }
      previewTracker.add(msg.image,0)
      const batch=previewTracker.take(1)
      await network.open(msg.opts.model)
      const out=await infer(batch,msg.opts.model)
      return {points:markers(out[0]),roi:batch[0].roi,grid:msg.opts.previewHz?null:engine.grid(out[0]),stamp:msg.stamp,
        row:msg.opTracking?out[0]:undefined,session:msg.opts.session}
    }
    case 'opSolve':{
      const {times,before,rows}=msg,n=times.length
      const hz=1000*(n-1)/(times[n-1]-times[0])
      if(n<6||hz<5||hz>125||!Number.isFinite(hz))return null
      const pose=engine.solve(calibrateYellowWhite(rows).rows,hz,before,()=>{},false,false,null,true)
      return pose.cam?searchOp(engine.w,pose,msg):null
    }
    case 'begin':
      parallel(msg.opts.model)
      previewTracker=null
      await network.open(msg.opts.model)
      current=new Clip(msg.opts,msg.hz,true)
      return true
    case 'frame':
      if(current)await current.append(msg.image,msg.stamp)
      return true
    case 'end':{
      if(!current)throw Error('采集已中断')
      const clip=current
      current=null
      const answer=await clip.finish(msg.initial,false,msg.mark)
      if(msg.reuse&&!answer.ok&&!hasStopPenalty(answer.stopCheck)&&answer.attempts?.length===3){
        // 仅短期转交原始搜索所用的格心、贴片和热图，不传原帧，不重复校色或压缩。
        answer.seed={rows:clip.rows,times:clip.times,rois:clip.rois,info:answer.info}
        answer.seed.buffers=clip.rows.flatMap(r=>[r.matrix.buffer,r.tiles.buffer,r.surface.buffer])
        return answer
      }
      return attach(answer,clip)
    }
    case 'resume':{
      const clip=new Clip(msg.opts,msg.seed.info.hz,true,null,msg.seed)
      const answer=await clip.finish(msg.initial,'resume',msg.mark)
      return answer.ok?attach(answer,clip):{ok:false,attempts:answer.attempts}
    }
    case 'cancel':current=null;return true
    case 'perception':
      await network.open(msg.opts.model)
      return video(msg.file,msg.opts,null,false,null,false,true)
    case 'measure':
      await network.open(msg.opts.model)
      return await video(msg.file,msg.opts,msg.initial,false,null,true)
    case 'video':
      await cooperate()
      parallel(msg.opts.model)
      await network.open(msg.opts.model)
      return await video(msg.file,msg.opts,msg.initial,msg.deep,msg.mark,false,false,msg.policy)
    default:throw Error('未知计算任务')
  }
}
let queue=Promise.resolve()
onmessage=({data})=>{
  if(data.type==='priority'){
    priority=data.priority
    if(priority!=='paused'){wake?.();wake=null}
    return
  }
  queue=queue.then(async()=>{
    try{
      const value=await command(data)
      postMessage({type:'done',id:data.id,value},value?.seed?.buffers??[])
    }
    catch(e){
      if(data.type==='frame')current=null
      emit('error',{id:data.id,message:e?.message||String(e)})
    }finally{data.image?.close()}
  })
}
