import {hasStopPenalty} from './score.js'
import {platform} from './platform.js'
import {hasClassic} from './projects.js'
import {runDecoder} from './decoder-client.js'
let source
export function bundle(){
  if(!source){
    const data=document.getElementById('assets')
    if(!data?.textContent.trim()&&!globalThis.GODS_LOCAL)
      throw Error('离线资源未加载，请保留同目录的资源文件或使用单文件版')
    source=globalThis.GODS_LOCAL||JSON.parse(data.textContent)
    if (data)data.remove()
    delete globalThis.GODS_LOCAL
  }
  return source
}

export class LocalWorker {
  constructor(notify=()=>{}) {
    this.notify=notify
    this.pending=new Map()
    this.serial=0
  }
  async init(preference,model,liveWorker=false) {
    if(this.ready)return this.ready
    const contents=bundle()
    const script=new Blob([contents.worker],{type:'text/javascript'})
    this.url=URL.createObjectURL(script)
    this.worker=new Worker(this.url)
    this.worker.onmessage=({data})=>{
      if(data.type==='progress'||data.type==='points'){this.notify(data);return}
      const cb=this.pending.get(data.id)
      if(cb){
        this.pending.delete(data.id)
        if(data.type==='done')cb.resolve(data.value)
        else cb.reject(Error(data.message))
      }
    }
    this.worker.onerror=e=>this.close(e.message||'浏览器计算线程异常')
    this.worker.onmessageerror=()=>this.close('图片传输失败')
    this.ready=this.ask('init',{assets:contents.files,preference,model,parallelScript:script,liveWorker})
    return this.ready
  }
  ask(type,fields={},transfer=[]){
    return new Promise((resolve,reject)=>{
      if(!this.worker)return reject(Error('计算已终止'))
      const id=++this.serial
      this.pending.set(id,{resolve,reject})
      try{this.worker.postMessage({type,id,...fields},transfer)}
      catch(e){this.pending.delete(id);reject(e)}
    })
  }
  frame(type,video,opts,stamp,opTracking=false){
    const image=typeof VideoFrame==='function'?new VideoFrame(video):null
    if(!image)return Promise.reject(Error('请改用支持 WebCodecs 的浏览器'))
    return this.ask(type,{image,stamp,opts,opTracking},[image])
  }
  close(reason='已取消本次解算') {
    if(this.worker){
      this.worker.onmessage=this.worker.onerror=this.worker.onmessageerror=null
      this.worker.terminate()
    }
    if(this.url)URL.revokeObjectURL(this.url)
    this.worker=this.ready=this.url=null
    for(const {reject} of this.pending.values())reject(Error(reason))
    this.pending.clear()
  }
}

export const autoSolveMs=30000
export const reviewPreempted=new DOMException('优先处理待解算录像','AbortError')
export const solveTimeout=new DOMException('自动解算已达 30 秒上限','TimeoutError')
const cancelled=()=>new DOMException('已取消本次解算','AbortError')
const trace=answer=>answer&&({ok:answer.ok,reason:answer.reason,info:answer.info,
  attempts:answer.attempts,method:answer.method,stopCheck:answer.stopCheck})

// 每个 Worker 的模型、跟踪器和 Wasm 内存独立。正常只用一条实时线程，
// 连续起表时允许上一把在原线程收尾。离线任务始终在另一条线程串行处理。
export class Processor {
  constructor({status,points,progress,preference}){
    this.status=status;this.points=points;this.progress=progress;this.preference=preference
    this.jobs=[]
    this.lanes=[]
    this.addLane()
    this.offline=new LocalWorker(msg=>{
      if(this.job&&!this.job.review)this.progress(this.job.id,msg)
    })
  }
  addLane(){
    const lane={}
    lane.worker=new LocalWorker(msg=>{
      const run=lane.run
      if(!run)return
      if(run.id&&msg.type==='progress')this.progress(run.id,msg)
      else if(msg.type==='points'&&run===this.live)this.points(msg)
    })
    this.lanes.push(lane)
    return lane
  }
  get busy(){return !!this.job||this.lanes.some(l=>l.run)}
  get offlineBusy(){return !!this.job}
  get videoJobs(){
    return [this.job,...this.jobs].filter(j=>j&&!j.cancelled&&!j.poseOnly)
  }
  async load(name='A',lane=this.lanes[0]){
    if(!hasClassic())return null
    const worker=lane.worker
    if(!worker.ready&&lane===this.lanes[0])this.status({loading:true})
    const init=worker.init(this.preference(),name,true)
    const ready=worker.ready
    try{
      const meta=await init
      if(worker.ready===ready&&lane===this.lanes[0])this.status(meta)
      return meta
    }catch(e){
      if(worker.ready===ready){
        worker.close()
        if(lane===this.lanes[0])this.status({error:e.message})
      }
      throw e
    }
  }
  reset(){
    for(const job of this.jobs.splice(0))job.reject(cancelled())
    if(this.job)this.cancel(this.job.id)
    this.offline.close()
    clearTimeout(this.offlineIdle)
    for(const lane of this.lanes){
      clearTimeout(lane.idle)
      if(lane.run)lane.run.cancelled=true
      lane.run=null
      lane.worker.close()
    }
    this.live=null
    this.status({})
  }
  async preview(video,opts,stamp,opTracking=false){
    const lane=this.lanes[0]
    if(lane.run||this.live||this.previewing||!lane.worker.ready)return
    this.previewing=true
    try{
      const msg=await lane.worker.frame('preview',video,opts,stamp,opTracking)
      if(!lane.run&&!this.live)this.points(msg)
    }finally{this.previewing=false}
  }
  solveOp(clip){
    return this.lanes[0].worker.ask('opSolve',clip)
  }
  prioritize(){
    if(!this.offline.worker)return
    // 空闲时并行，采集期间只用一条离线推理线程。积压时暂停，队列回落即唤醒。
    const active=this.lanes.some(l=>l.run)
    const protect=!this.live||this.live.pressure||this.job?.review||platform.caps.cores<4
    const priority=!active?'idle':protect?'paused':'shared'
    this.offline.worker.postMessage({type:'priority',priority})
  }
  begin(opts,hz){
    const lane=this.lanes.find(l=>!l.run)||(this.lanes.length<2&&this.addLane())
    if(!lane)return {error:Error('两条实时线程均在收尾')}
    clearTimeout(lane.idle)
    const run=this.live=lane.run={lane,unread:0,peak:0,drops:0,count:0,starting:true,
      limit:Math.min(platform.inferenceQueue,Math.max(6,Math.ceil(hz*.26)))}
    this.prioritize()
    // Worker 按消息顺序执行 init → begin → frame。预热期间也能有界地接收首批帧。
    run.ready=Promise.all([this.load(opts.model,lane),lane.worker.ask('begin',{opts,hz})])
      .catch(e=>{run.error=e}).finally(()=>{run.starting=false})
    return run
  }
  feed(run,video,stamp){
    if(run!==this.live||run.error)return
    if(run.unread>=(run.starting?platform.inferenceQueue:run.limit)){run.drops++;return}
    // 连续两帧未确认即让出资源。等一小段健康采集后再恢复，避免反复抢占。
    if(run.unread>=2){
      run.healthy=0
      if(!run.pressure){run.pressure=true;this.prioritize()}
    }else if(run.pressure&&++run.healthy>=run.limit){
      run.pressure=false
      this.prioritize()
    }
    run.unread++;run.count++
    run.peak=Math.max(run.peak,run.unread)
    try{
      run.lane.worker.frame('frame',video,undefined,stamp)
        .catch(e=>{run.error??=e}).finally(()=>run.unread--)
    }catch(e){run.error=e;run.unread--}
  }
  detach(run){
    if(this.live===run){this.live=null;this.prioritize()}
  }
  release(run){
    this.detach(run)
    if(run.lane?.run===run){
      const lane=run.lane
      lane.run=null
      // 保留主线程预热状态。连续训练结束后释放备用线程的模型和录像缓冲。
      if(lane!==this.lanes[0]&&lane.worker.worker)lane.idle=setTimeout(()=>lane.worker.close(),60000)
    }
    this.prioritize()
  }
  cancelLive(run=this.live){
    if(!run?.lane||run.lane.run!==run)return
    run.cancelled=true
    if(run.id)run.lane.worker.close()
    else run.lane.worker.ask('cancel').catch(()=>{})
    this.release(run)
  }
  async finishLive(run,id,initial,mark,deep){
    run.id=id
    this.detach(run)
    try{
      await run.ready
      if(run.error){
        run.lane?.worker.ask('cancel').catch(()=>{})
        throw run.error
      }
      if(run.cancelled)throw cancelled()
      const backlog=run.unread
      const reuse=deep&&!mark?.blind&&run.drops<=run.count*.09
      const result=await run.lane.worker.ask('end',{initial,mark,reuse})
      if(run.cancelled)throw cancelled()
      if(run.error)throw run.error
      Object.assign(result.info,{drops:run.drops,peak:run.peak,backlog})
      return result
    }finally{this.release(run)}
  }
  // 现场任务共用停表时确定的绝对截止点。由主线程终止 Worker，
  // 即使同步 Wasm 搜索占满线程、还在等文件封装或排队也可以取消。
  async submit(task){
    const {id,live,deadline}=task
    if(!Number.isFinite(deadline))return this.solve(task)
    const remaining=deadline-performance.now()
    if(remaining<=0){
      if(live)this.cancelLive(live)
      throw solveTimeout
    }
    const timer=setTimeout(()=>this.cancel(id,solveTimeout),Math.ceil(remaining))
    try{return await this.solve(task)}
    finally{clearTimeout(timer)}
  }
  async solve({id,initial,opts,file,live,deep=true,mark,poseOnly=false,review=false,deadline,conflict}){
    if(!hasClassic()||typeof initial!=='string'||!/^[URFDLB]{54}$/.test(initial))
      throw Error('需要三阶模型与有效初态')
    let result,fall
    if(live){
      try{
        result=await this.finishLive(live,id,initial,mark,deep)
        if(result.ok||hasStopPenalty(result.stopCheck)){
          // 已验证的手序先返回。高跳帧录像只在后台复核，不阻塞显示。
          result.reviewNeeded=result.ok&&live.drops>live.count*.09&&!!file
          return result
        }
        fall='流式识别未复原'
      }catch(e){
        if(live.cancelled)throw live.cancelReason??cancelled()
        fall='实时识别未完成 · '+e.message
      }
    }
    try{
      const seed=result?.seed
      if(seed)delete result.seed
      const offline=await this.enqueue({id,initial,opts,file,deep,mark,poseOnly,review,fall,deadline,seed,conflict})
      if(offline.info?.resumeMs!=null&&offline.ok){
        offline.attempts=[...result.attempts,...offline.attempts]
        return offline
      }
      if(!fall)return offline
      const useFile=hasStopPenalty(offline.stopCheck)||offline.ok||!mark?.blind||!result?.events?.length||offline.events?.length
      const chosen=useFile?offline:result
      chosen.fallback=fall;chosen.liveInfo=result?.info
      chosen.alternative=trace(useFile?result:offline)
      return chosen
    }catch(e){
      if(e===solveTimeout||e.name==='AbortError'||!fall)throw e
      if(!result)throw Error(fall+'，录像复查失败 · '+e.message)
      result.fallback=fall
      result.alternative={ok:false,reason:e.message}
      result.reason=fall+'，录像复查失败 · '+e.message
      return result
    }
  }
  submitProject(record,file){
    return this.enqueue({id:record.record_id,record,file})
  }
  enqueue(task){
    return new Promise((resolve,reject)=>{
      const job={...task,recordId:task.review?task.id.slice('review:'.length):task.id,resolve,reject}
      // 已有实时结果的后台复核不能挡住等待成绩的任务。
      if(!job.review&&this.job?.review)this.cancel(this.job.id,reviewPreempted)
      const i=this.jobs.findIndex(j=>j.review)
      if(i<0||job.review)this.jobs.push(job)
      else this.jobs.splice(i,0,job)
      this.drain()
      if(this.job!==job&&!job.review&&!job.poseOnly)this.progress(job.id,{label:'录像解算排队中'})
    })
  }
  cancel(id,reason=cancelled()){
    for(const {run} of this.lanes)if(run?.id===id){
      run.cancelReason=reason
      this.cancelLive(run)
    }
    if(this.job?.id===id){
      this.job.cancelled=true
      this.job.reject(reason)
      this.job.abort?.()
      if(!this.job.record)this.offline.close()
    }
    this.jobs=this.jobs.filter(q=>{
      if(q.id!==id)return true
      q.reject(reason)
      return false
    })
  }
  async drain(){
    if(this.job||!this.jobs.length)return
    clearTimeout(this.offlineIdle)
    const job=this.job=this.jobs.shift()
    const {file,opts,initial,deep,mark,deadline}=job
    try{
      if(performance.now()>=deadline)throw solveTimeout
      // 深搜复用实时输出，不占用下一把的实时线程，也不等待录像封装。
      if(job.seed){
        this.progress(job.id,{label:'复用实时格心 · 深度搜索'})
        const start=performance.now()
        try{
          await this.offline.init(this.preference(),opts.model)
          if(job.cancelled)return
          this.prioritize()
          const {seed}=job
          job.seed=null
          const resumed=await this.offline.ask('resume',{initial,mark,opts,seed},seed.buffers)
          if(resumed.ok){
            resumed.info.resumeMs=performance.now()-start
            job.resolve(resumed)
            return
          }
        }catch(e){
          if(job.cancelled)return
          job.resumeIssue=e.message
          this.offline.close()
        }
        job.resumeMs=performance.now()-start
      }
      if(!job.review&&!job.poseOnly)this.progress(job.id,{label:job.fall?job.fall+'，转录像解算':'准备录像解算'})
      // 只停止等待原片，封装及保存仍独立完成。下一把无需等待这把的录像。
      const blob=await Promise.race([file,new Promise((_,reject)=>{job.abort=()=>reject(cancelled())})])
      job.abort=null
      if(job.cancelled)throw cancelled()
      if(job.record){
        job.file=blob
        job.resolve(await runDecoder({job,contents:bundle(),preference:this.preference(),progress:this.progress}))
        return
      }
      if(!blob?.size)throw Error('这把缺少原片')
      try{await this.offline.init(this.preference(),opts.model)}
      catch(e){this.offline.close();throw e}
      if(job.cancelled)throw cancelled()
      this.prioritize()
      const policy=Number.isFinite(deadline)?{until:performance.timeOrigin+deadline,review:job.review,conflict:job.conflict}:null
      const answer=await this.offline.ask(job.poseOnly?'measure':'video',
        {file:blob.slice(0,blob.size,blob.type),opts,initial,deep,mark,policy})
      if(job.resumeMs!=null&&answer.info){
        answer.info.resumeFailedMs=job.resumeMs
        answer.info.resumeIssue=job.resumeIssue
      }
      job.resolve(answer)
    }catch(e){job.reject(e)}
    finally{
      this.job=null
      if(this.offline.worker)this.offlineIdle=setTimeout(()=>this.offline.close(),60000)
      this.drain()
    }
  }
}
