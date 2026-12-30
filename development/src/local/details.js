import {plusTwo,scoreMs} from '../core/score.js'
import {classic,hasClassic,puzzleOf,visual} from '../core/projects.js'
import {projectReview} from './project-review.js'
import {example} from '../adapters/puzzles/333/blind/bld-examples.js'
import {codeTitle} from '../adapters/puzzles/333/blind/bld-cube.js'
import {manualPatch} from '../adapters/puzzles/333/vision/stop-rule.js'
import {videoHealth} from '../capture/video-health.js'
import {player} from '../adapters/puzzles/333/review/review.js'
import {cube} from '../station/art.js'
import {clock,rateText} from '../station/timing.js'
import {sourceNames} from '../capture/devices.js'
import physics from '../vendor/min2phase.js'
import {analyze,solved,tailMessage} from '../adapters/puzzles/333/review/phases.js'
import {viewControls} from '../adapters/puzzles/333/review/view-controls.js'
import {exportActions} from '../adapters/puzzles/333/review/export-panel.js'
import {relativePath} from '../adapters/puzzles/333/review/relative.js'
import {supplement} from '../adapters/puzzles/333/vision/view-evidence.js'
import {withJob} from '../storage/ledger.js'
import {reviewDock} from './review-dock.js'
import {$,el,btn,field,note,row,select,reviewWindow,releaseMovie,saveFile} from './ui.js'

export const active=r=>['pending','queued','working'].includes(r.analysis)
export function badge(r){
  if(r.wrong)return ['打乱错误','warning']
  if(!active(r)&&plusTwo(r))return ['+2','warning']
  if(!active(r)&&r.mode==='blind'&&r.result?.blind?.total)return [r.result.blind.total+' 组',r.dnf?'warning':'good']
  if(!active(r)&&r.stopCheck?.status==='unsolved')return ['未复原','warning']
  if(!active(r)&&!r.dnf&&r.manualStop)return ['手动通过','good']
  if(r.analysis==='skipped'&&!r.result&&!r.dnf)return [r.solveTimedOut?'解算超时':'已跳过','quiet']
  if(!active(r)&&!r.dnf&&['pending','assumed'].includes(r.stopCheck?.status)&&!r.result?.ok)return ['按复原计','quiet']
  if(r.dnf)return [r.prestart?.count?'抢起表':'未复原','warning']
  if(r.analysis==='ready'&&!classic(r))return [r.result?.origin==='manual'?'手录 '+r.result.events.length+' 步':r.result.events.length+' 步','good']
  if(r.analysis==='ready')return [rateText(r.tps),'good']
  if(r.analysis==='failed')return ['解算失败','warning']
  if(active(r))return [r.analysis==='queued'?'排队中':'解算中','busy']
  if(!visual(r))return [r.media==='ready'?'看录像':r.media==='failed'?'录像失败':'仅计时','quiet']
  return [r.media==='ready'?'待解算':'无录像','quiet']
}
function explain(box,record){
  const r=record.result
  const warn=(s,kind='note')=>{if(s)box.append(el('p',kind,s))}
  if(record.estimated)warn(record.mode==='blind'||!classic(record)||!record.result?.ok?'未标起停位置，按录像时长估计，不计入平均。':'未提供计时标记，按首末动作区间估时。该数值不计入训练平均。')
  if(r?.inspectionEvents?.length)warn('已排除观察期内相互抵消的 '+r.inspectionEvents.length+' 步，原片和原始动作已保留。')
  if(r?.late_turns){
    const {count,ms}=r.late_turns
    warn('疑似抢表 · 停表后还有 '+count+' 步，最后一步晚了 '+Math.round(ms)+' 毫秒。分段和 TPS 算到末步，计时成绩保留。','late-alert')
  }
  const gate=record.stopCheck
  if(!active(record)&&gate?.status==='unsolved')warn('停表未复原 · '+gate.conflicts+' 帧有明显混色。原计时 '+clock(record.duration_ms)+' 秒。','late-alert')
  if(!active(record)&&plusTwo(record))warn((record.manualStop?'手动判定':record.estimated?'片尾疑似还差一步':'停表时还差一步')+
    (record.estimated?' · 估时 ':' · 原计时 ')+clock(record.duration_ms)+' + 2.000 = '+clock(scoreMs(record))+' 秒。','late-alert')
  else if(!active(record)&&record.manualStop)warn('停表已手动核验通过。'+(record.prestart?.count?'起表前动作判罚仍然有效。':''))
  if(record.dnf&&record.prestart?.count)warn('起表前检测到 '+record.prestart.count+' 个动作，判为 DNF。原成绩 '+clock(record.duration_ms)+' 秒。')
  if(!record.wrong&&(record.check==='wrong'||record.verification?.status==='wrong'))
    warn('观察期画面与打乱可能不符，解算仍使用给定的打乱公式。')
  if(record.wrong){
    if(record.manualFlag)warn('已手动标记打乱错误。')
    else if(record.analysis==='skipped')warn('观察期有多处格色与打乱冲突，已跳过解算。'+
      (record.media==='ready'?'如属误判，可撤销打乱错误，再用原片重新解算。':''))
    else warn('观察期有多处格色与打乱冲突，可对照原片核对。')
  }
  if(r?.fallback)warn(r.fallback+(r.info?.source==='file'?'，已用原片解算。':'。'))
  if(record.liveDisabled)warn('本把关闭了同步识别，停表后从原片开始解算。')
  if(record.analysis==='skipped'&&!r&&!record.wrong)
    warn((record.solveTimedOut?'自动解算已达 30 秒上限，保留原计时。':'已手动跳过解算，保留原计时。')+
      (record.media==='ready'?'可用下方的「重新解算」再试，手动重算不限时。':''))
  if(r?.tailCaution)warn(tailMessage(r.tailCaution),'late-alert')
  if(r?.events?.some(e=>e.inferred))warn('带 * 的步骤由末层手法和画面联合推断。')
  const issue=record.media==='ready'&&record.videoHealth?.issue
  if(issue)warn(issue.replace(/^录像不完整 · /,'录像缺帧 · ')+(r?.events?.length?' 已保留手序，可查看模型复盘。':''),'late-alert')
  if(!active(record)&&!(issue&&/帧率|录像不完整|有效帧/.test(r?.reason))&&
    !(gate?.status==='pending'&&/停表|拍表|未能核实/.test(r?.reason)))warn(r?.reason)
  warn(record.media_note)
}
function stats(result,health){
  const {info,method,mirror,feedback,wait,liveInfo}=result
  const detail=el('details','source-info')
  const desc=!info?'录像统计':info.provider==='webgpu'?'WebGPU · '+info.adapter:info.providerLabel||'WASM · CPU'
  const pair=(a,b)=>dl.append(el('dt','',a),el('dd','',b))
  const dl=el('dl')
  detail.append(el('summary','',!info?desc:desc+' · '+(info.model==='A'?'微调 A':'clean'+info.model)+' · '+(info.source==='live'?'实时感知':'录像解算')),dl)
  const ms=n=>(n/1000).toFixed(2)+' 秒'
  if(info)pair('输入',info.frames+' 帧 · '+info.hz.toFixed(2)+' FPS'+(info.stride>1?' · 每 '+info.stride+' 帧取一帧':''))
  if(health?.frames)pair('录像文件',health.frames+' 帧 · '+health.hz.toFixed(2)+' FPS · 最长间隔 '+Math.round(health.gap*1000)+' 毫秒')
  if(health?.capture){
    const c=health.capture
    pair('相机取帧',c.received+' 帧 · 最长间隔 '+c.inputGapMs+' 毫秒'+(c.duplicates?' · 重复时间戳 '+c.duplicates:''))
    pair('录像编码',(c.codec==='avc'?'H.264':'VP8')+(c.preference==='prefer-software'?' · 软件优先':' · 自动')+
      ' · '+c.width+' × '+c.height+' · 输出 '+c.encoded+' 帧')
    pair('录像排队','峰值 '+c.peak+' / '+c.limit+' · 跳过 '+c.drops+' 帧 · 最长提交 '+c.maxAddMs+' 毫秒')
  }
  if(!info)return detail
  pair('取景',({auto:'自动跟踪',manual:'固定区域',focus:'小目标跟踪',review:'全片轨迹',geometry:'格心校准'})[info.locator]+' · 平均 '+info.points.toFixed(1)+' 个格心')
  if(info.omitted)pair('观察期预过滤','省去 '+info.omitted+' 帧定位与推理 · 实际推理 '+info.processedFrames+' 帧')
  if(info.windowIssue)pair('恢复全片取景',info.windowIssue)
  if(info.reviewSkipped)pair('未继续自动复查',info.reviewSkipped)
  if(info.resumeMs!=null)pair('复用实时格心','续搜成功 · '+ms(info.resumeMs))
  if(info.resumeFailedMs!=null)pair('复用实时格心',(info.resumeIssue||'未找到完整手序')+' · '+ms(info.resumeFailedMs))
  if(info.review){
    const r=info.review
    pair('原片复查',r.ok?'找到候选手序':r.issue||'重新定位后仍未复原')
    if(r.light?.retry)pair('红橙校正',(r.light.ok?'复原':'未复原')+' · '+ms(r.light.ms))
    pair('分次用时','首遍 '+ms(r.firstMs)+' · 复查合计 '+ms(r.extraMs))
  }
  pair('定位与裁剪',ms(info.tracking))
  pair('感知推理',ms(info.inference)+' · '+((info.processedFrames||info.frames)*1000/Math.max(1,info.inference)).toFixed(1)+' FPS')
  if(info.gateMs!=null)pair('停表画面核验',info.gateMs.toFixed(1)+' 毫秒')
  const range=info.searchWindow
  if(range){
    const from='起表前 '+range.bufferMs+' 毫秒起 · '
    pair('手序搜索范围',range.offset?from+(range.reason||'跳过 '+range.offset+' 帧观察画面'):
      '已回退至全程搜索 · '+range.reason)
  }
  if(result.inspectionEvents?.length)pair('排除的观察期动作',result.inspectionEvents.map(e=>e.move).join(' ')+' · 白顶绿前')
  pair('几何与搜索',ms(info.search))
  if(Number.isFinite(info.poseMs))pair('其中 · 姿态提取',info.poseMs.toFixed(1)+' 毫秒')
  pair(info.source==='live'?'全程含采集':'离线解算合计',ms(info.wall)+' · '+(info.frames*1000/Math.max(1,info.wall)).toFixed(1)+' FPS')
  if(Number.isFinite(feedback))pair('停表至结果',ms(feedback))
  else if(Number.isFinite(wait))pair('含排队与分段',ms(wait))
  if(liveInfo)pair('流式首遍',liveInfo.frames+' 帧 · '+ms(liveInfo.wall))
  if(info.source==='file'&&info.parallelFrames)pair('录像 CPU 并行推理',info.parallelFrames+' 帧')
  if(info.source==='file'&&info.parallelIssue)pair('录像辅助线程','已回到单线程 · '+info.parallelIssue)
  const live=info.source==='live'?info:liveInfo
  if(live){
    if(live.parallelFrames)pair('CPU 并行推理',live.parallelFrames+' 帧')
    if(live.parallelIssue)pair('辅助线程','已回到单线程 · '+live.parallelIssue)
    if(live.peak!=null)pair('识别队列','峰值 '+live.peak+' 帧 · 收尾积压 '+live.backlog+' 帧')
    pair('识别队列跳帧',String(live.drops||0))
  }
  if(method)pair('路径',method+(mirror?' · 镜像':''))
  return detail
}
export class Details {
  constructor({store,refresh,formulas,retry,progress,cancel,skip,inFlight,canOpen,processor,getHistory}){
    Object.assign(this,{store,refresh,formulas,retry,progress,cancel,skip,inFlight,canOpen,processor,getHistory})
    this.measuring=new Set()
  }
  showReview(review){
    if(!this.reviewNote)return
    if(review)this.latest.result.backgroundReview=review
    const text=!review?'实时识别跳帧较多，已先显示实时手序。后台复查尚无结果。':
      review.timedOut?'自动复查已达 30 秒上限，保留实时手序与判定。':
      review.skipped?'已跳过原片复查，保留实时手序与判定。':
      review.stopCheck?.status==='plus2'?'原片复查提示停表时可能还差一步，请核对后决定是否判 +2。已保留实时判定。':
      review.stopCheck?.status==='unsolved'?'原片复查提示停表未复原，请核对录像。已保留实时判定。':
      !review.ok?'原片复查未能确认手序，已保留实时结果。':
      review.same?'原片复查与实时手序一致。':'原片复查与实时手序有差异，请核对录像。已保留实时结果。'
    this.reviewNote.textContent=text
    this.reviewNote.className=review&&!review.same&&!review.skipped&&!review.timedOut?'late-alert':'note'
    const job=!review&&this.processor.videoJobs.find(j=>j.review&&j.recordId===this.id)
    if(job)this.reviewNote.append(btn('跳过复查',()=>this.skip(job),'skip-solve'))
  }
  close(){
    this.reviewNote=null
    this.closeExports?.();this.closeExports=null
    this.cleanup?.();this.cleanup=null
    this.id=this.latest=this.progressUI=null
    releaseMovie(this.url)
    this.url=null
  }
  async sample(kind='Cross'){
    const rev=reviewWindow.revision
    // 只用于演示播放控件，不写入成绩，也不会交给视觉线程。
    const seq="D' R U R' L' U' L R' U R L U L'".split(' ').slice(0,13-3*['Cross','XC','XXC','XXXC'].indexOf(kind))
    const list=seq.concat("F R U R' U' F' R U R' U' R' F R2 U' R' U' R U R' F' U'".split(' '))
    const inverse=list.slice().reverse().map(m=>m.endsWith("'")?m[0]:m.endsWith('2')?m:m+"'").join(' ')
    const initial=physics.fromScramble(inverse), events=list.map((move,i)=>({move,ms:i*290+680}))
    const duration=events.at(-1).ms+420,phases=await analyze(initial,events,duration,'D')
    if(rev!==reviewWindow.revision||!this.canOpen())return
    await this.draw({scramble:inverse,initial,analysis:'ready',demo:true,tps:phases.tps,duration_ms:duration,
      result:{ok:true,phases,events,final:solved}},null)
  }
  // 停表到成绩入库之间仍有录像尾段。预先记下目标，旧把的异步更新不能覆盖新选择。
  reserve(id){
    return this.request={id,revision:reviewWindow.revision}
  }
  get targetId(){
    return this.request?.revision===reviewWindow.revision?this.request.id:this.id
  }
  async show(id){
    if(!this.canOpen())return
    const request=this.reserve(id)
    const [record,blob]=await Promise.all([this.store.get(id),this.store.media(id)])
    // 旧片在打开时检查，不改写原成绩或录像。
    if(blob&&record?.camera&&!record.imported&&!record.videoHealth)
      record.videoHealth=await videoHealth(blob,((record.inspection_ms||0)+record.duration_ms)/1000)
    if(!record||request!==this.request||request.revision!==reviewWindow.revision||!this.canOpen())return
    if(this.inFlight.has(id)&&record.analysis==='none')record.analysis='pending'
    await this.draw(record,blob)
  }
  updateProgress(id,p){
    if(this.id===id)this.progressUI?.(p)
    if(id==='pose:'+this.id)this.poseProgress?.(p)
  }
  async measure(record,blob,button,side){
    const id=record.record_id,job='pose:'+id
    if(this.measuring.has(id)||this.inFlight.has(id))throw Error('本把正在计算')
    this.measuring.add(id)
    button.disabled=true;button.textContent='正在识别转体…'
    try{
      const saved=await withJob(id,async()=>{
        const obs=await this.processor.submit({id:job,initial:record.initial,file:blob,poseOnly:true,
          opts:{model:'A',locator:'auto',roi:null,...record.options}})
        const trace=supplement(record.initial,record.result.events,obs,record.result.mirror)
        const preview={...record,result:{...record.result,viewTrace:trace}}
        if(!relativePath(preview,{side}))throw Error('画面不足以确认持方，已保留原手序')
        return this.store.addPose(record,trace,side)
      },()=>{throw Error('另一个窗口正在处理本把')})
      await this.refresh()
      if(this.id===id&&reviewWindow.active){
        const pos=this.cleanup?.position()
        await this.draw(saved,blob,pos?{...pos,cursor:undefined}:null)
      }
    }finally{
      this.measuring.delete(id)
      this.progress.delete(job)
      if(this.id===id)this.poseProgress?.(null)
    }
  }
  async draw(record,blob,resume){
    const id=record.record_id,demo=record.demo
    const blind=record.mode==='blind',native=classic(record)
    const title=!native?'第 '+record.num+' 把 · '+puzzleOf(record).label+' 复盘':blind?(demo?'盲拧复盘 · 示例':'第 '+record.num+' 把 · 盲拧复盘'):demo?'模型复盘 · 示例':'第 '+record.num+' 把 · 复盘'
    const classes='review'+(blind?' bld-review':'')+(demo&&!reviewDock.open?'':' dockable')
    const content=reviewWindow.show(title,classes,()=>this.close())
    if(id)reviewDock.select(id)
    this.id=id;this.latest=record
    this.poseProgress=null
    const result=record.result,events=result?.events||[]
    if(blob)this.url=URL.createObjectURL(blob)
    const header=el('div','record-info')
    header.append(el('strong','',record.dnf?'DNF':(record.estimated?'≈ ':'')+clock(scoreMs(record))))
    const label=demo?'示例手序 · 不计成绩':blind?'盲拧 · '+codeTitle(record.scheme):record.mode==='smart'&&!record.imported?'智能魔方 · GAN':
      record.imported?'导入录像':sourceNames[record.camera]||'仅计时'
    header.append(el('span','',label))
    const [status,kind]=badge(record)
    header.append(el('span','badge '+kind,status))
    if(blind&&events.length)header.append(el('span','metrics',events.length+' 步'+(result.ok?' · '+rateText(record.tps):' · 正向')))
    else if(result?.ok&&native)header.append(el('span','metrics',events.length+' HTM'+(plusTwo(record)?' · '+rateText(record.tps):'')))
    if(demo&&blind){
      const change=btn(record.dnf?'查看完整复原':'查看未复原示例',()=>this.draw(example(record.scheme,!record.dnf),null),'link')
      change.id='switchBlindDemo';header.append(change)
    }else if(demo){
      const dropdown=select(['Cross','XC','XXC','XXXC'].map(k=>[k,k]),result.phases.chapters[0].name,v=>this.sample(v))
      dropdown.setAttribute('aria-label','切换十字示例')
      header.append(dropdown)
    }
    const scramble=el('div','review-scramble')
    scramble.append(el('small','',blind?'白顶绿前打乱':'打乱'),el('span','',record.scramble))
    const messages=el('div','review-alerts')
    explain(messages,record)
    if(result?.reviewRequested){
      this.reviewNote=el('p','note')
      messages.append(this.reviewNote)
      this.showReview(result.backgroundReview)
    }
    const warn=s=>messages.append(note(s))
    content.append(header,scramble,messages)
    let relative=null
    if(native&&events.length&&!record.wrong&&!active(record)&&!demo&&(record.mode!=='smart'||record.imported)){
      const canMeasure=hasClassic()&&blob&&this.processor&&this.store.addPose&&events.every(e=>Number.isFinite(e.sec))
      relative=viewControls(content,record,this.store,{
        change:async patch=>{
          const saved=await this.store.update(id,patch)
          if(!saved||this.latest!==record)return
          const pos=this.cleanup?.position()
          const scroll=$('reviewDialog').scrollTop
          await this.draw({...record,...patch},blob,pos?{...pos,cursor:undefined}:null)
          $('reviewDialog').scrollTop=scroll
        },
        refreshLabels:()=>{if(this.latest===record)this.cleanup?.relabel()},
        measure:canMeasure?(button,side)=>this.measure(record,blob,button,side):null
      })
      const start=$('measurePose')
      if(start){
        this.poseProgress=p=>{
          start.disabled=this.measuring.has(id)
          start.textContent=!start.disabled?'补识别转体':p?.duration>0&&Number.isFinite(p.sec)?
            '补识别中 · '+Math.min(100,Math.round(100*p.sec/p.duration))+'%':'正在识别转体…'
        }
        this.poseProgress(this.progress.get('pose:'+id))
      }
    }
    if(active(record)){
      const bar=el('progress','loader')
      const text=note('正在本地解算，可继续练习。')
      const line=el('div','solve-progress')
      line.append(text)
      content.append(line,bar)
      const local=this.inFlight.has(id)
      const cancel=btn('取消计算',()=>this.cancel(id),'link')
      if(local)line.append(cancel)
      else text.textContent='正在另一个训练台窗口中解算。'
      this.progressUI=p=>{
        const job=local&&this.processor.videoJobs.find(j=>j.id===id)
        if(job&&cancel.className!=='skip-solve'){
          cancel.className='skip-solve'
          cancel.textContent='跳过解算'
          cancel.onclick=()=>this.skip(job)
        }
        if(!p)return
        if(!native){
          text.textContent=p.label+(p.done!=null?' · '+p.done+' 帧':'')
          if(p.duration>0)bar.value=p.sec/p.duration
          return
        }
        text.textContent=p.label+(p.model?' · '+(p.model==='A'?'微调 A':'clean'+p.model):'')+
          (p.sec!=null?' · '+p.done+' 帧 · '+Math.round(p.fps)+' FPS':p.total?' · '+p.done+' / '+p.total:'')
        if(p.duration>0)bar.value=p.sec/p.duration
        else if(p.total)bar.value=p.done/p.total
        else bar.removeAttribute('value')
      }
      this.progressUI(this.progress.get(id))
    }
    if(!native){
      if(blob)$('reviewDialog').classList.add('expanded')
      this.cleanup=projectReview(content,record,this.url,this,active(record))
    }else if(blob||events.length){
      $('reviewDialog').classList.add('expanded')
      const main=el('div','replay'),left=el('div','watch'),right=el('div','split')
      main.append(left,right);content.append(main)
      const segment=async bottom=>{
        if(active(record)){warn('解算完成后可重新选择底色。');return}
        try{
          const phases=await analyze(record.initial,events,record.duration_ms,bottom,undefined,result.info?.hz,
            result.phases?.unfinished?record.stopCheck:null)
          if(this.latest!==record)return
          result.phases=phases
          if(!demo){await this.store.update(id,{result});await this.refresh()}
          if(this.latest===record)await this.draw(record,blob,this.cleanup?.position())
        }catch(e){warn(e.message)}
      }
      this.cleanup=player(left,right,record,this.url||false,warn,segment,resume,relative)
      this.cleanup.setHistory?.(this.getHistory())
      if(!blind)this.formulas.review(record,right,this.cleanup.pause)
      if(!events.length){
        const diagram=el('div','big-net')
        diagram.append(cube(record.initial,true))
        right.append(el('h3','','打乱初态'),diagram,note('白顶绿前'))
      }
    }else{
      const net=el('div','big-net');net.append(cube(record.initial,true))
      content.append(net)
      if(!active(record)&&!record.media_note&&!result)content.append(note('本把没有录像，成绩和打乱已保留。'))
    }
    if(native&&events.length&&!active(record))this.closeExports=exportActions(record,this.store.cfg,relative,this.cleanup)
    if(demo)return
    if(result?.info||record.videoHealth?.capture)content.append(stats(result||{},blob&&record.videoHealth))
    if(active(record))return
    const tools=el('div','record-tools')
    if(native&&hasClassic()&&!record.wrong){
      const adjust=async penalty=>{
        if(this.adjusting===id)return
        this.adjusting=id
        try{
          const current=await this.store.get(id)
          if(!current||active(current)||this.inFlight.has(id)||!!record.manualStop!==!!current.manualStop)return
          const patch=manualPatch(current,penalty)
          await this.store.update(id,patch)
          const row={...current,...patch}
          await this.refresh()
          if(patch.manualStop&&blob&&!patch.result?.ok&&row.initial){
            await this.retry(row,blob,row.options||{model:'A',locator:'auto',roi:null})
          }else if(this.id===id&&reviewWindow.active)await this.show(id)
        }finally{this.adjusting=null}
      }
      if(record.stopCheck||record.camera||record.imported||record.manualStop){
        const manual=btn(record.manualStop?'撤销手动核验':'手动核验通过',()=>adjust(false))
        manual.id='manualStop'
        manual.style.cssText='margin-left:auto;padding:6px 11px;font-size:13px;white-space:nowrap'
        manual.title='只更改停表判定。原片可用时会重新尝试解算。'
        header.append(manual)
      }
      if(!record.estimated&&!record.manualStop&&!plusTwo(record)&&!record.prestart?.count){
        const button=btn('判 +2',()=>adjust(true))
        button.id='manualPlusTwo'
        button.title='停表时还差一次外层转动，成绩加两秒'
        tools.append(button)
      }
    }
    if(!native&&blob&&visual(record)&&!record.wrong)
      tools.append(btn('重新解算',()=>this.retry(record,blob,record.options||{})))
    if(native&&hasClassic()&&blob&&(record.mode!=='smart'||record.imported)&&!(record.wrong&&record.analysis==='skipped')){
      const model=select(['A','B','C'].map(m=>[m,m==='A'?'微调 A':'clean'+m]),record.options?.model||'A')
      const locator=select([['auto','自动跟踪'],['focus','小目标'],...(record.options?.roi?[['manual','固定框']]:[])],
        record.options?.roi?'manual':record.options?.locator||'auto')
      model.setAttribute('aria-label','重算模型');locator.setAttribute('aria-label','定位方法')
      tools.append(model,locator,btn('重新解算',async()=>{
        const options={model:model.value,locator:locator.value==='focus'?'focus':'auto',roi:locator.value==='manual'?record.options.roi:null}
        await this.retry(record,blob,options)
      }))
    }
    if(blob&&(record.mode!=='smart'||record.imported)){
      tools.append(btn(record.videoHealth?.issue&&record.videoHealth.frames!=null?'导出原始残片':'导出录像',()=>saveFile(blob,'GodsEye-'+record.num+
        (blob.type.includes('webm')?'.webm':blob.type.includes('quicktime')?'.mov':'.mp4')),'link'))
    }
    if(events.length)tools.append(btn('复制手序',async e=>{
      await navigator.clipboard.writeText(relative?.formula||events.map(x=>x.display||x.move).join(' '))
      e.target.textContent='已复制'
    },'link'))
    tools.append(btn(record.wrong?'撤销打乱错误':'标记打乱错误',async()=>{
      await this.store.update(id,{wrong:!record.wrong,manualFlag:true});await this.refresh();await this.show(id)
    },'link'))
    tools.append(btn('删除本把',async()=>{
      if(!confirm('删除这把成绩、录像和复盘？此操作无法撤销。'))return
      await this.store.remove(id)
      await this.refresh()
    },'link remove'))
    content.append(tools)
  }
}
