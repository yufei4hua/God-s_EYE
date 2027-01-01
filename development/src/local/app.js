import {plusTwo,scoreMs,hasStopPenalty} from '../core/score.js'
import {overrideFor,captureTailMs,motionTailMs} from '../adapters/puzzles/333/vision/stop-rule.js'
import {reviewDock} from './review-dock.js'
import {videoHealth} from '../capture/video-health.js'
import {classic,installed,puzzleOf,puzzleId,targetOf,decoderFor,visual,samePractice,hasClassic} from '../core/projects.js'
import {Gan} from '../adapters/puzzles/333/smart/gan.js'
import {clock,Timer,trimmed} from '../station/timing.js'
import {digits,trend} from '../station/art.js'
import {Camera} from '../capture/camera.js'
import {sourceTags} from '../capture/devices.js'
import {diagnosticSelection} from './diagnostic-export.js'
import {Ledger,SessionLedger,space,storedBytes,withJob} from '../storage/ledger.js'
import {Processor,autoSolveMs,solveTimeout,reviewPreempted} from '../core/client.js'
import {Details,active,badge} from './details.js'
import {finish,analyze,solved} from '../adapters/puzzles/333/review/phases.js'
import {practiceModes,groupKey,editGroups} from '../storage/practice-groups.js'
import {editScramble,importPanel,settingsPanel,storagePanel,groupPanel,deleteGroupPanel} from './panels.js'
import {phaseHistory} from '../station/phase-stats.js'
import {formulaDashboard} from '../station/formula-dashboard.js'
import {analysisPage} from '../station/analytics.js'
import {filtered,eligible} from '../station/trends.js'
import {Inspection,ScrambleProgress} from '../adapters/puzzles/333/vision/inspect.js'
import {checkText} from '../adapters/puzzles/333/vision/check.js'
import {$,el,icons,modal,reviewWindow,toast} from './ui.js'

import {blindSetup} from '../adapters/puzzles/333/blind/bld-setup.js'
import {defaultScheme,validScheme,codeTitle,sticker,labelAt,planName} from '../adapters/puzzles/333/blind/bld-cube.js'
import {example} from '../adapters/puzzles/333/blind/bld-examples.js'
import {finishBlind} from '../adapters/puzzles/333/blind/bld-finish.js'
import {mountOp} from './op-page.js'
async function station(){
  modal.bind();reviewWindow.bind();icons()
  const store=await new Ledger().open().catch(()=>new SessionLedger())
  if(store.temporary){
    $('diskLabel').classList.add('temporary')
    toast('浏览器禁止存储。成绩仅在此窗口有效，刷新前请导出。')
  }
  let scheme
  try{scheme=validScheme(store.cfg.blindScheme)}catch{scheme=defaultScheme()}
  const groupPicker=$('practiceGroup'),strip=$('groupStrip')
  let groups=await store.listGroups()
  const stored=groups.find(g=>g.id===store.cfg.activeGroup)
  let currentGroup=stored&&installed(stored)?stored:groups.find(g=>g.mode===store.cfg.mode&&installed(g))||groups.find(installed)
  if(stored&&!installed(stored))toast('当前版本缺少 '+puzzleId(stored)+' 模块。成绩仍保留，已切到可用分组。')
  let switching=false,readVersion=0
  let records=[],target,mode=currentGroup.mode,lastId,frame,reporting={},size=100,finishCapture
  function showBasis(){
    $('blindBasis').textContent=codeTitle(scheme)+' · '+planName(scheme)+' · 棱 '+sticker(scheme.edgeBuffer)+' / 角 '+sticker(scheme.cornerBuffer)
    $('blindBasis').title='棱 '+labelAt(scheme,scheme.edgeBuffer)+' · 角 '+labelAt(scheme,scheme.cornerBuffer)+' · 打乱仍按白顶绿前'
  }
  $('blindSettings').onclick=()=>blindSetup(scheme,async(next,custom)=>{
    await store.configure({blindScheme:next,...(custom?{blindCustom:custom}:{})})
    scheme=next;showBasis()
  },store.cfg.blindCustom)
  const demo=dnf=>mode==='blind'?detail.draw(example(scheme,!!dnf),null):detail.sample()
  $('blindSample').onclick=()=>demo(false).catch(e=>toast(e.message))
  const progress=new Map(),inFlight=new Set(),saving=new Set()
  const channel=!store.temporary&&typeof BroadcastChannel==='function'?new BroadcastChannel('GodsEYE.modular.v1.changes'):null
  let detail,inspection,tracking,verified
  let trackEnabled=!!store.cfg.trackScramble,trackingSince=0
  // OP 练习器独占相机预览和键盘，不改动主计时的打乱、跟踪偏好和成绩。
  let op,opActive=false,opSince=0,opClosed=-Infinity,opDeferred=false
  const opVision=()=>opActive&&hasClassic()
  const gan=new Gan(()=>{if(mode==='smart')smartStatus()})
  const liveVision=()=>classic(currentGroup)&&visual(currentGroup)
  function showEngine(){
    const indicator=$('engineStatus'),meta=reporting
    if(!liveVision()){
      const plugin=decoderFor(currentGroup)
      indicator.dataset.state=plugin?'ready':''
      indicator.querySelector('span').textContent=mode==='smart'?'智能魔方':plugin?'录像复盘':'计时与录像'
      indicator.title=plugin?.label||'本机设置与设备信息'
      return
    }
    indicator.dataset.state=meta.loading?'busy':meta.error?'error':meta.provider?'ready':''
    indicator.querySelector('span').textContent=meta.loading?'准备模型':meta.error?'引擎异常':
      meta.provider==='webgpu'?'WebGPU · 本机':meta.provider==='wasm'?'CPU · 本机':meta.providerLabel||'本机解算'
    indicator.title=meta.error||meta.reason||meta.adapter||'本地计算设置'
  }
  const processor=new Processor({
    preference:()=>store.cfg.provider,
    status:meta=>{reporting=meta;showEngine()},
    points:data=>{
      if(opActive){
        if(!opVision()||data.live||data.session!==camera.serial||!camera.connected)return
        camera.showPoints(data)
        // 相机检测期间不返回格色概率，跳过这些帧。其余空网格仍交给页面判断遮挡。
        if(data.stamp>=opSince&&!camera.test?.measuring)op?.points(data)
        return
      }
      if(!liveVision())return
      camera.showPoints(data)
      const time=performance.now()/1000
      if(inspection&&timer.phase==='inspection'){
        const stamp=data.live?timer.observation/1000+data.stamp:data.stamp
        if(stamp>=timer.observation/1000&&time-stamp<1.6)showCheck(inspection.add(data.grid,stamp))
      }else if(tracking&&!data.live&&timer.phase==='idle'&&data.stamp>=trackingSince&&
        (data.session==null||data.session===camera.serial)){
        showCheck(tracking.add(data.grid,data.stamp))
      }
    },
    progress:(id,p)=>{
      if(progress.get(id)?.penalty&&!p.penalty)p.penalty=progress.get(id).penalty
      progress.set(id,p)
      detail.updateProgress(id,p)
      if(timer.phase==='idle')hint()
    }
  })
  const camera=new Camera(processor,()=>store.cfg,()=>{
    $('preview').hidden=!camera.connected
    $('usb').classList.toggle('connected',!!camera.connected&&camera.kind==='usb')
    $('liveTag').textContent=sourceTags[camera.source]||'电脑'
    $('track').hidden=!camera.connected||!liveVision()
    if(!camera.connected)stopCheck()
    else syncTracking()
    if(timer.phase==='idle')hint()
    if(opActive)op?.cameraChanged()
  },cameraSide=>store.configure({cameraSide}))
  function showCheck(report){
    const box=$('verification')
    box.hidden=!report
    box.dataset.status=report?.status||''
    box.textContent=report?checkText(report,true):''
    Array.from($('formula').children).forEach((span,i)=>{
      span.classList.toggle('passed',report?.step!=null&&i<report.step)
      span.classList.toggle('upcoming',report?.step===i)
    })
  }
  function stopCheck(){
    tracking=inspection=null
    camera.checking=opVision()
    showCheck(null)
  }
  // 跟踪偏好独立于本把的观察核验。录像收尾和本把解算完成后再启动下一组。
  function syncTracking(){
    const button=$('track')
    button.setAttribute('aria-pressed',String(trackEnabled))
    const ready=!opActive&&trackEnabled&&target&&camera.connected&&liveVision()&&timer.phase==='idle'&&
      !camera.recording&&!saving.size&&!inFlight.has(lastId)
    button.title=!trackEnabled?'开启连续跟踪':ready?'关闭连续跟踪':'已开启，空闲时自动跟踪下一组'
    if(!ready){
      if(tracking)stopCheck()
      if(opActive)camera.checking=opVision()
      return
    }
    if(tracking)return
    trackingSince=performance.now()/1000
    tracking=new ScrambleProgress(target.scramble)
    camera.checking=true
    showCheck({status:'tracking'})
  }
  $('track').onclick=()=>{
    if(!liveVision())return
    trackEnabled=!trackEnabled
    $('track').blur()
    syncTracking()
    store.configure({trackScramble:trackEnabled}).catch(e=>toast('无法保存跟踪偏好 · '+e.message))
  }
  function displayTarget(value){
    stopCheck()
    if(puzzleId(value)!==puzzleId(currentGroup))throw Error('练习项目已变化，请重新输入')
    target=value
    $('formula').replaceChildren()
    const tokens=value.scramble.split(' ')
    for(const text of tokens)$('formula').append(el('span','',text),' ')
    $('formula').classList.toggle('long-scramble',tokens.length>=32)
    $('formula').scrollTop=0
    $('diagram').replaceChildren(puzzleOf(currentGroup).impl.render(value.initial))
    if(mode==='smart')gan.setTarget(value)
    syncTracking()
  }
  function nextTarget(){
    try{displayTarget(targetOf(currentGroup))}
    catch(e){
      target=null;stopCheck();$('formula').replaceChildren();$('diagram').replaceChildren()
      toast('打乱生成失败 · '+e.message+'。请点「输入」填写打乱。')
    }
  }
  function smartStatus(){
    $('connectGan').textContent=gan.conn?'断开 GAN':'连接 GAN'
    $('syncGan').disabled=$('homeGan').disabled=!gan.conn||gan.running
    $('ganStatus').textContent=gan.status()
  }
  const exporting=diagnosticSelection({store,paint,refresh,group:()=>currentGroup,
    busy:id=>inFlight.has(id)||savingMedia.has(id)})
  // 复盘和分段统计共用当前练习组的全部历史，独立于成绩列表的临时筛选。
  let cachedRows,cachedGroup,groupStats
  function getHistory(){
    if(!classic(currentGroup)||mode==='blind')return null
    if(records!==cachedRows||currentGroup.id!==cachedGroup){
      groupStats=phaseHistory(records.filter(r=>groupKey(r)===currentGroup.id))
      cachedRows=records
      cachedGroup=currentGroup.id
    }
    return groupStats
  }
  function paint(){
    const filter=$('filter').value
    const group=records.filter(r=>groupKey(r)===currentGroup.id)
    $('reviewToggle').hidden=!group.length&&!reviewDock.open
    if(reviewWindow.active&&!detail.latest?.demo&&(!detail.id||!group.some(r=>r.record_id===detail.id))){
      // 按原来的时间顺序找前一把，已是最早记录时回到最近一把。
      const prior=detail.latest
      const next=group.find(r=>r.stopped_at<prior?.stopped_at||
        r.stopped_at===prior?.stopped_at&&r.num<prior.num)||group[0]
      if(detail.id&&detail.id===lastId){
        lastId=next?.record_id
        timer.last=next?.duration_ms||0
      }
      if(next)detail.show(next.record_id).catch(e=>toast(e.message))
      else if(reviewDock.open&&detail.id){
        reviewDock.select(null)
        reviewWindow.show('复盘','review dockable').append(el('p','note','本组暂无成绩。完成下一把后，复盘会显示在这里。'))
      }else if(!reviewDock.open)reviewWindow.close()
    }
    const shown=filtered(group,filter)
    const valid=shown.filter(eligible)
    detail.cleanup?.setHistory?.(getHistory())
    analysis.refresh(shown,classic(currentGroup)&&mode!=='blind',group)
    const clean=valid.filter(r=>!r.dnf)
    const best=clean.reduce((v,r)=>Math.min(v,scoreMs(r)),Infinity)
    const mean=clean.reduce((s,x)=>s+scoreMs(x),0)/clean.length
    exporting.sync(shown,currentGroup.id,filter)
    $('count').textContent=shown.length+' 把'
    $('rows').replaceChildren()
    $('empty').hidden=shown.length>0
    $('more').hidden=shown.length<=size
    let j=0
    for(const r of shown.slice(0,size)){
      const button=el('button','score'+(r.dnf?' dnf':''))
      const title=el('span','ordinal',r.num)
      if(r.imported)title.append(el('small','','导入'))
      else if(r.result?.late_turns)title.append(el('small','late-flag','抢表'))
      else if(r.result?.tailCaution)title.append(el('small','late-flag','待核'))
      const [status,kind]=badge(r),qualified=eligible(r)
      const avg=qualified?trimmed(valid.slice(j,j+5),5):null
      if(qualified)j++
      const label=r.dnf?'DNF':r.estimated?(r.analysis==='ready'||plusTwo(r)?'≈'+clock(scoreMs(r),2):'—'):clock(scoreMs(r))
      button.append(title,el('span','value',label),el('span','average',clock(avg,2)),el('span','badge '+kind,status))
      button.dataset.record=r.record_id
      button.disabled=timer.phase!=='idle'
      button.title='第 '+r.num+' 把 · '+status
      if(exporting.active)exporting.bind(button,r)
      else button.onclick=()=>detail.show(r.record_id).catch(e=>toast(e.message))
      $('rows').append(button)
    }
    reviewDock.highlight()
    $('stats').replaceChildren()
    for(const [name,v] of [['最佳',clean.length?best:null],['平均',mean],['Ao5',trimmed(valid,5)],['Ao12',trimmed(valid,12)]]){
      const stat=el('div','stat')
      stat.append(el('span','',name),el('b','',clock(v,2)))
      $('stats').append(stat)
    }
    const graph=trend(valid)
    $('trend').replaceChildren()
    if(graph)$('trend').append(graph,el('span','','近期趋势'))
    $('trend').hidden=!graph
    $('diskLabel').textContent=store.temporary?'仅本次有效 · 请导出':space(records.reduce((s,r)=>s+storedBytes(r),0))+' / '+store.cfg.limit+' GiB'
    if(timer.phase==='idle'){hint();tick()}
  }
  async function refresh(){
    const version=++readVersion
    const [rows,list]=await Promise.all([store.read(),store.listGroups()])
    if(version!==readVersion)return
    records=rows
    for(const r of records)if(inFlight.has(r.record_id)&&r.analysis==='none')r.analysis='pending'
    if(JSON.stringify(list)!==JSON.stringify(groups)){
      groups=list
      const selected=groups.find(g=>g.id===currentGroup.id)
      if(!selected){
        currentGroup=groups.find(g=>samePractice(g,currentGroup))||
          groups.find(g=>g.mode===mode&&classic(g))||groups[0]
        mode=currentGroup.mode
        bindPractice()
        return
      }
      currentGroup=selected
      renderGroups()
    }
    paint()
  }
  async function changed(id,notify=true){
    if(notify)channel?.postMessage(id)
    await refresh()
    if(opActive&&detail.targetId===id)opDeferred=true
    if(detail.targetId===id&&reviewWindow.active&&detail.canOpen())await detail.show(id)
  }
  const savingMedia=new Set()
  async function saveMedia(id,...args){
    savingMedia.add(id)
    try{await writeMedia(id,...args)}finally{savingMedia.delete(id)}
    await changed(id)
  }
  async function writeMedia(id,file,save,expected,recordStats){
    if(!save){
      await store.update(id,{media:'released',media_note:'本把按设置不保存录像。'})
    }else{
      try{
        const blob=await file
        const health=blob?.size&&expected!=null?await videoHealth(blob,expected,recordStats):null
        await store.storeVideo(id,blob,health)
      }catch(e){
        await store.update(id,{media:'failed',media_note:'录像保存失败，请检查浏览器存储空间。'+e.message})
      }
    }
  }
  async function run(record,file,live,options,again=false){
    const id=record.record_id
    if(inFlight.has(id))return
    if(!visual(record))throw Error('该项目未安装自动复盘模块')
    inFlight.add(id)
    syncTracking()
    try{
      return await withJob(id,()=>compute(record,file,live,options,again),()=>{
        toast('另一个窗口正在处理本把')
      })
    }finally{
      if(live)processor.cancelLive(live)
      progress.delete(id);inFlight.delete(id)
      syncTracking()
      await changed(id)
    }
  }
  const skipped=new DOMException('已手动跳过','AbortError')
  function skip(job){
    // 同一成绩可以多次重算，过期按钮不能中止后一次任务。
    if(processor.videoJobs.includes(job))processor.cancel(job.id,skipped)
  }
  // 过载时优先交付已经复原的实时手序。复查只补充诊断，不改写成绩、判定和复盘。
  async function reviewLive(id,jobStarted,initial,file,opts,mark,result,deadline){
    let review
    try{
      const answer=await processor.submit({id:'review:'+id,initial,file,opts,mark,review:true,deadline})
      const {ok,reason,info,attempts,method,stopCheck}=answer
      const same=ok&&answer.events.map(e=>e.move).join(' ')===result.events.map(e=>e.move).join(' ')
      review={ok,reason,info,attempts,method,stopCheck,same}
    }catch(e){
      if(e===solveTimeout)review={timedOut:true}
      else if(e===skipped||e===reviewPreempted)review={skipped:true}
      else if(e.name==='AbortError')return
      else review={ok:false,reason:e.message}
    }
    if(await store.addReview(id,jobStarted,review)){
      channel?.postMessage(id)
      await refresh()
      if(detail.id===id&&detail.latest?.jobStarted===jobStarted&&reviewWindow.active)detail.showReview(review)
    }
  }
  async function compute(record,file,live,options,again){
    const id=record.record_id
    const before=performance.now()
    try{
      const patch={analysis:!live&&processor.offlineBusy?'queued':'working',options,jobStarted:Date.now(),
        cameraSide:record.cameraSide||options.cameraSide||store.cfg.cameraSide}
      if(!await store.update(id,patch))return
      if(!classic(record)){
        const task=processor.submitProject(record,file)
        changed(id).catch(e=>toast(e.message))
        const result=await task
        await store.update(id,{analysis:'ready',result})
        return
      }
      // 起表位置用于选择搜索帧，停表位置用于画面核验。
      const mark={start:record.sync?.start,blind:record.mode==='blind',estimated:!!record.estimated,manual:overrideFor(record),
        at:record.sync?.start+record.duration_ms/1000,slack:record.imported?35:160}
      if(!record.imported&&!mark.blind&&!mark.estimated&&record.sync?.tailMs===captureTailMs)
        mark.tailMs=captureTailMs
      const deadline=again?undefined:(record.imported?before:record.stopped_at-performance.timeOrigin)+autoSolveMs
      const task=processor.submit({id,initial:record.initial,file,opts:options,live,mark,deadline,
        conflict:record.verification?.status==='wrong'})
      changed(id).catch(e=>toast(e.message))
      const result=await task
      const update=record.mode==='blind'?finishBlind(record,result):await finish(record,result)
      update.perception=store.temporary?null:result.perception??null
      update.result.alternative=result.alternative
      if(result.reviewNeeded&&update.result.ok)update.result.reviewRequested=true
      update.result.stopMark=mark
      update.result.build=globalThis.GE_BUILD?.revision
      update.lastRetry=null
      if(record.solveTimedOut)update.solveTimedOut=false
      if(again&&record.result?.ok&&!update.result.ok&&(!hasStopPenalty(update.stopCheck)||
        plusTwo(record)&&update.stopCheck?.status==='plus2')){
        await store.update(id,{analysis:'ready',options:record.options,
          lastRetry:{options,at:Date.now(),reason:update.result.reason,result:update.result,stopCheck:update.stopCheck}})
        toast('此次没有完整复原，已保留上次结果')
      }else{
        update.result.wait=performance.now()-before
        if(!again&&!record.imported)update.result.feedback=performance.timeOrigin+performance.now()-record.stopped_at
        const saved=await store.update(id,update)
        if(saved&&update.result.reviewRequested)
          reviewLive(id,patch.jobStarted,record.initial,file,options,mark,result,deadline).catch(e=>toast('原片复查 · '+e.message))
      }
    }catch(e){
      if(e===skipped||e===solveTimeout){
        // 重算期间只改过任务状态和选项。跳过时原手序、判罚和录像均保持不变。
        const gate=record.stopCheck?.status==='pending'?{status:'assumed'}:record.stopCheck
        const confirmed=e===solveTimeout?progress.get(id)?.penalty:null
        const patch=again?{analysis:record.analysis,options:record.options,jobStarted:record.jobStarted}:
          {analysis:'skipped',solveTimedOut:e===solveTimeout,stopCheck:confirmed??gate}
        if(await store.update(id,patch)&&again)toast('已跳过重新解算，保留原结果')
        return
      }
      const keep=again&&record.result?.ok
      const saved=await store.update(id,keep?{analysis:'ready',options:record.options,lastRetry:{options,at:Date.now(),reason:e.message}}:
        {analysis:'failed',perception:null,result:{ok:false,reason:e.message}})
      if(saved&&!/^录像不完整/.test(e.message))toast(e.message)
    }
  }
  const formulas=formulaDashboard()
  detail=new Details({store,refresh,formulas,progress,processor,getHistory,retry:(r,blob,o)=>run(r,blob,false,o,true),
    cancel:id=>processor.cancel(id),skip,inFlight,canOpen:()=>timer.phase==='idle'&&!timer.armed&&!opActive})
  async function importMovie({file,target,estimated,start,duration,options,groupId}){
    if(groupId!==currentGroup.id||puzzleId(target)!==puzzleId(currentGroup))
      throw Error('练习分组已变化，请重新导入')
    const auto=visual({...currentGroup,imported:true})
    if(!auto&&!store.cfg.record)throw Error('当前关闭了录像保存，请先在设置中开启')
    const source=modal.revision
    const r=await store.insert({record_id:crypto.randomUUID(),groupId:currentGroup.id,mode,scheme:mode==='blind'?validScheme(scheme):undefined,
      imported:true,estimated,stopCheck:!auto||!classic(target)||estimated?null:{status:'pending'},
      stopped_at:Date.now(),sync:{start},...target,duration_ms:duration,options,cameraSide:options.cameraSide})
    $('filter').value='all'
    const display=source===modal.revision
    if(display)modal.close()
    const rev=modal.revision
    $('history').scrollTop=0
    saveMedia(r.record_id,file,store.cfg.record).catch(e=>toast(e.message))
    if(auto)run(r,file,false,options).catch(e=>toast(e.message))
    await refresh()
    if(display&&rev===modal.revision)await detail.show(r.record_id)
  }
  const holdMs=200
  const needsHold=()=>timer.phase==='inspection'||timer.phase==='idle'&&mode==='blind'
  function hint(){
    const step=timer.phase
    const record=records.find(r=>r.record_id===lastId)
    $('phase').textContent=step==='inspection'?'观察':step==='running'?'计时中':timer.armed?(mode==='blind'?'松开起表':'松开进入观察'):lastId?'本次成绩':'准备就绪'
    const touch=matchMedia('(pointer:coarse)').matches
    $('hint').replaceChildren(el('kbd','',touch?'轻触':step==='running'?'任意键':'空格'),
      el('span','',step==='running'?'停表':!needsHold()?'进入观察':
        (touch?'起表':'按住 0.2 秒，松开起表')+(mode==='blind'?' · 含记忆':'')))
    if(exporting.active){
      $('phase').textContent='选择成绩'
      $('hint').replaceChildren(el('kbd','','Esc'),el('span','','退出多选'))
    }
    captureStatus(step,record)
  }
  let displayedJob
  function captureStatus(step,record){
    const tip=$('captureHint')
    let busy,job
    if(step==='idle'){
      // 计时区优先控制正在占用录像线程的那把，复盘区可以单独跳过排队的其他把。
      for(const task of processor.videoJobs){
        busy=records.find(r=>r.record_id===task.recordId&&groupKey(r)===currentGroup.id)
        if(busy){job=task;break}
      }
      busy??=records.find(r=>groupKey(r)===currentGroup.id&&active(r))
    }
    if(job!==displayedJob){
      // 按下和松开之间若发生任务切换，不能把这次点击交给下一把。
      displayedJob=job
      const button=$('skipSolve').cloneNode(false)
      button.hidden=!job
      if(job){
        button.textContent=job.review?'跳过复查':'跳过解算'
        button.title='第 '+busy.num+' 把 · '+button.textContent+'，保留成绩'
        button.onclick=()=>skip(job)
      }
      $('skipSolve').replaceWith(button)
    }
    if(step==='idle'||!camera.recording)tip.className=''
    if(step!=='idle'){
      if(mode==='smart')tip.textContent=gan.status()
      else if(camera.recording){
        const rec=camera.recording,run=rec.live
        let state='录像中',kind='recording'
        if(run?.error){state='仅录像 · '+run.error.message+'，停表后解算';kind='warning'}
        else if(run?.starting)state='录像中 · 实时识别预热中'
        else if(run){
          const behind=run.unread>=Math.ceil(run.limit*.75)
          state=behind?'识别积压 '+run.unread+' 帧':'录像与识别中'
          if(run.drops)state+=' · 已跳过 '+run.drops+' 帧'
          kind=behind?'warning':'realtime'
        }else if(liveVision())state='仅录像 · 同步识别已关闭'
        if(step==='running'&&verified?.status==='wrong')state+=' · 打乱可能不符，仍按给定公式解算'
        const text=(rec.warning?rec.warning+' · ':'')+state+(step==='inspection'?' · Esc 取消':'')
        if(tip.textContent!==text)tip.textContent=text
        tip.className=rec.warning?'warning':kind
      }else tip.textContent=step==='inspection'?'仅计时 · Esc 取消':'仅计时'
    }else if(busy){
      const p=job?.review?null:progress.get(busy.record_id)
      const label=job?.review?'后台复查原片':p?.label||'后台计算中'
      tip.textContent='第 '+busy.num+' 把 · '+label+
        (p?.duration>0?' '+Math.min(100,Math.floor(p.sec/p.duration*100))+'%':'')
      tip.className='busy'
    }else if(record&&!record.wrong&&record.stopCheck?.status==='unsolved'){
      tip.textContent='拍表时未复原 · DNF'
    }else if(record&&!record.wrong&&plusTwo(record)){
      tip.textContent='原计时 '+clock(record.duration_ms)+' 秒 · 停表 +2 秒'
      tip.className='warning'
    }else if(record?.manualStop&&!record.wrong){
      tip.textContent='停表已手动核验通过'
    }else if(record?.analysis==='skipped'&&!record.result&&!record.wrong){
      tip.textContent=record.solveTimedOut?'自动解算超时 · 成绩已保留':'已跳过解算 · 成绩已保留'
    }else if(record&&!record.wrong&&['pending','assumed'].includes(record.stopCheck?.status)){
      tip.textContent='按复原计 · '+(record.result?.ok?'已解出手序':'未解出完整手序')
    }else if(mode==='blind'&&record?.result?.blind?.complete)tip.textContent='已校验整段 · '+record.result.blind.total+' 组 · 点击成绩复盘'
    else if(camera.connected)tip.textContent=camera.description
    else if(!visual(currentGroup)&&mode!=='smart')tip.textContent=classic(currentGroup)?
      '未加载三阶模型 · 可计时和录像':'可计时、录像和手动复盘 · 未安装自动识别'
    else if(!classic(currentGroup))tip.textContent='停表后从录像复盘 · '+decoderFor(currentGroup).label
    else if(record)tip.textContent=badge(record)[0]
    else tip.textContent=mode==='smart'?'请先连接智能魔方':mode==='blind'?'连接相机后，起表即开始录像':'连接相机后，进入观察即开始录像'
  }
  let lastHint=0
  function tick(){
    cancelAnimationFrame(frame)
    const p=timer.phase,t=performance.now()
    if(p!=='idle'&&camera.recording&&t-lastHint>=250){lastHint=t;captureStatus(p)}
    if(p==='inspection'){
      // 画面中断后让提示与起表时采用的核验结果同步。
      if(inspection&&$('verification').dataset.status==='wrong'&&inspection.status(t/1000).status!=='wrong')
        showCheck(inspection.status(t/1000))
      const left=Math.ceil(15-(t-timer.observation)/1000)
      digits(String(Math.max(0,left)))
      $('phase').textContent=left>0?'观察':'观察时间已到'
      document.body.classList.toggle('ending',left<=3)
    }else if(p==='running')digits(clock(t-timer.start))
    else {
      const row=records.find(r=>r.record_id===lastId)
      digits(row?.dnf?'DNF':clock(row?scoreMs(row):timer.last||0))
    }
    if(timer.armed&&needsHold()){
      const ready=timer.ready(t)
      document.body.classList.toggle('armed',ready)
      $('phase').textContent=ready?'松开起表':'继续按住'
    }
    if(p!=='idle'||timer.armed&&needsHold())frame=requestAnimationFrame(tick)
  }
  function display(){
    const idle=timer.phase==='idle'
    document.body.dataset.phase=timer.phase
    syncTracking()
    document.body.classList.toggle('armed',timer.armed)
    if(timer.phase!=='inspection')document.body.classList.remove('ending')
    for(const b of document.querySelectorAll('.bar button,.scramble button,.ledger button,.smart-bar button,#preview,#engineStatus,#trend'))b.disabled=!idle
    $('reviewDialog').inert=$('reviewGrip').inert=!idle||opActive
    if(!idle&&reviewDock.open){
      detail.cleanup?.pause?.()
      $('reviewDialog').querySelector('video')?.pause()
    }
    if(mode==='smart')smartStatus()
    $('filter').disabled=!idle
    lockGroups()
    hint();tick()
  }
  async function saveAttempt(payload,smart,recording){
    const {snapshot,duration_ms,inspection_ms,stopped_at}=payload
    const id=snapshot.record_id
    const source={...snapshot,duration_ms,inspection_ms,stopped_at,sync:{start:inspection_ms/1000},
      verification:payload.verification}
    if(source.verification?.status==='wrong')source.check='wrong'
    if(smart){
      const moves=smart.moves
      source.analysis='failed'
      source.result={ok:false,reason:'智能魔方的动作未能复原。'}
      if(smart.plus2)source.stopCheck={status:'plus2',corrections:[smart.missing]}
      try{
        const phases=await analyze(snapshot.initial,moves,duration_ms,null,undefined,undefined,source.stopCheck)
        source.result={ok:true,events:moves,final:phases.unfinished?.final??solved,phases}
        source.tps=phases.tps;source.analysis='ready'
      }catch(e){source.result.reason=e.message}
    }
    if(recording){
      if(recording.tailMs)source.sync.tailMs=recording.tailMs
      if(classic(source)&&visual(source)){
        source.stopCheck={status:'pending'}
        if(!recording.live)source.liveDisabled=true
      }
      Object.assign(source,{options:recording.opts,camera:recording.kind,cameraSide:recording.opts.cameraSide,
        media_note:recording.warning||null})
    }
    const record=await store.insert(source)
    if(recording){
      saveMedia(id,recording.file,snapshot.keep,(inspection_ms+duration_ms)/1000,recording.recorder?.stats).catch(e=>toast(e.message))
      if(visual(record))run(record,recording.file,recording.live,recording.opts).catch(e=>toast(e.message))
    }else channel?.postMessage(id)
    await refresh()
    if(lastId===id&&payload.review===detail.request&&payload.review?.revision===reviewWindow.revision&&
      reviewDock.available&&!exporting.active)
      detail.show(id).catch(e=>toast(e.message))
  }
  const timer=new Timer({
    observe(t){
      if(!target)return
      if(mode==='smart'&&!gan.state.canStart){toast(gan.status());return}
      finishCapture?.()
      stopCheck()
      verified=null
      if(mode==='smart')gan.observe(t)
      else if(camera.begin(t)&&liveVision()&&mode!=='blind'){
        camera.checking=true
        inspection=new Inspection(target.initial)
        showCheck({status:'pending'})
      }
      return {...target,groupId:currentGroup.id,mode,scheme:mode==='blind'?validScheme(scheme):undefined,record_id:crypto.randomUUID(),keep:store.cfg.record}
    },
    run(_,t){
      verified=inspection?.status(t/1000)
      stopCheck()
      if(mode==='smart')gan.start(t)
    },
    cancel(){
      stopCheck()
      if(mode==='smart')gan.cancelObservation()
      else camera.stop(true)
    },
    stop(payload,t){
      payload.verification=verified
      lastId=payload.snapshot.record_id
      if(reviewDock.available)payload.review=detail.reserve(lastId)
      $('filter').value='all'
      $('history').scrollTop=0
      const smart=mode==='smart'?gan.stop(t):null
      // 停表后采集还有一小段收尾。删除预览等成绩入库，不提前截断录像。
      let saved
      const pending={groupId:payload.snapshot.groupId,done:new Promise(resolve=>{saved=resolve})}
      saving.add(pending)
      const commit=()=>{
        if(commit.done)return
        commit.done=true;finishCapture=null
        const recording=smart?null:camera.stop()
        saveAttempt(payload,smart,recording).catch(e=>{if(recording?.live)processor.cancelLive(recording.live);toast('保存本把失败 · '+e.message)})
          .finally(()=>{saving.delete(pending);saved();syncTracking();syncOp()})
      }
      if(camera.recording){
        finishCapture=commit
        // 停表时间已由 Timer 冻结。只延长普通三阶相机的采集，沿用同一条实时识别流。
        if(liveVision()&&mode==='standard'){
          camera.recording.tailMs=captureTailMs
          setTimeout(commit,Math.max(0,t+captureTailMs-performance.now()))
        }else setTimeout(commit,motionTailMs)
      }else commit()
      setTimeout(nextTarget,0)
    }
  })
  function keyboard(e){
    return e.code==='Space'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!modal.blocking&&!analysis.visible&&
      !e.target.closest('select,textarea,input,[contenteditable=true]')
  }
  let pressed=null
  function down(input,t=performance.now()){
    if(pressed!=null||opActive||switching||modal.blocking||analysis.visible||exporting.active)return
    if(!timer.down(t,input==='Space'&&needsHold()?holdMs:0))return
    if(timer.armed)pressed=input
    display()
  }
  function up(input,t=performance.now()){
    if(pressed!==input)return
    pressed=null;timer.up(t);display()
  }
  function release(){
    if(pressed!=null){pressed=null;timer.armed=false;display()}
  }
  // 使用同一时钟的按键时间，避免主线程忙时把短按误判为长按。
  window.addEventListener('keydown',e=>{
    if(timer.phase!=='running'||e.repeat)return
    e.preventDefault();e.stopImmediatePropagation()
    timer.down(e.timeStamp);display()
  },true)
  window.addEventListener('keydown',e=>{
    // 关闭 OP 的那次按键不能再传给主计时器。
    if((opActive&&!analysis.visible)||e.timeStamp<=opClosed||e.defaultPrevented||e.isComposing)return
    if(e.code==='Escape'&&!modal.blocking){
      if(exporting.active){e.preventDefault();exporting.close();return}
      if(analysis.visible){e.preventDefault();analysis.show(false);return}
      if(timer.phase==='inspection'){
        e.preventDefault();timer.cancel();pressed=null;display()
        if(reviewDock.open&&detail.latest&&active(detail.latest))detail.show(detail.targetId).catch(e=>toast(e.message))
      }
      return
    }
    if(!keyboard(e)||exporting.active||e.target.matches('.skip-solve:focus-visible,.phase-formula:focus-visible'))return
    if(e.target.closest('button')&&e.target.matches(':focus-visible')&&timer.phase==='idle'&&
      !e.target.closest('.review-open #reviewDialog,.review-open .score'))return
    e.preventDefault()
    if(!e.repeat)down('Space',e.timeStamp)
  })
  window.addEventListener('keyup',e=>{
    if(e.code==='Space'&&pressed==='Space'){e.preventDefault();up('Space',e.timeStamp)}
  })
  window.addEventListener('blur',release)
  $('stage').onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return
    $('stage').setPointerCapture(e.pointerId);e.preventDefault();down(e.pointerId,e.timeStamp)
  }
  $('stage').onpointerup=e=>{if(e.isPrimary)up(e.pointerId,e.timeStamp)}
  $('stage').onpointercancel=e=>{if(pressed===e.pointerId)release()}
  $('stage').onkeydown=e=>{if(e.key==='Enter'&&!e.repeat){down('Enter',e.timeStamp);up('Enter',e.timeStamp)}}
  function applyFilter(value){
    $('filter').value=value
    size=100
    $('history').scrollTop=0
    paint()
  }
  const analysis=analysisPage({getHistory,formulas,opGroup:()=>opActive?op.analysis:null,
    filter:applyFilter,back:()=>analysis.show(false),
    openReview:id=>detail.show(id).catch(e=>toast(e.message))
  })
  // OP 只切换当前视图，不把虚拟分组写入普通计时记录。
  let normalScroll=0
  const opIdle=()=>timer.phase==='idle'&&!timer.armed&&pressed==null&&
    !switching&&!saving.size&&!camera.recording&&!exporting.active
  function syncOp(){
    const id=opActive?'@'+op.mode:currentGroup.id
    if(groupPicker.value!==id)groupPicker.value=id
    groupPicker.title=opActive?'OP 练习 · '+op.mode:currentGroup.name+' · '+puzzleOf(currentGroup).label+' · '+practiceModes[mode]
    for(const option of groupPicker.querySelectorAll('option[value="@OLL"],option[value="@PLL"]'))option.disabled=!opActive&&!!saving.size
    for(const option of groupPicker.querySelectorAll('option[value="@rename"],option[value="@delete"]'))option.disabled=opActive
  }
  function setOp(value){
    if(value===opActive)return
    opActive=value
    camera.inOp=value
    if(analysis.visible)analysis.show(false)
    if(value)normalScroll=$('history').scrollTop
    document.body.classList.toggle('op-active',value)
    $('trainingMode').textContent=value?'OP 练习':practiceModes[mode]
    $('ledgerTitle').textContent=!value&&mode==='blind'?'盲拧记录':'训练记录'
    if(value)$('history').scrollTop=0
    if(value){
      if(reviewDock.open)reviewWindow.close()
      opSince=performance.now()/1000
      detail.cleanup?.pause?.()
      $('reviewDialog').querySelector('video')?.pause()
    }else{
      opClosed=performance.now()
      // 智能分组不使用相机，也没有相机按钮，退出时释放 OP 中连接的设备。
      if(mode==='smart'&&camera.stream)camera.disconnect()
    }
    camera.enableVision(liveVision()||opVision())
    stopCheck()
    if(opVision())processor.load(store.cfg.model).catch(e=>toast('本机识别不可用 · '+e.message))
    display()
    if(value)return
    paint()
    $('history').scrollTop=normalScroll
    const reopen=opDeferred||detail.targetId!==detail.id
    opDeferred=false
    if(reopen&&reviewWindow.active&&detail.targetId)detail.show(detail.targetId).catch(e=>toast(e.message))
  }
  op=mountOp({camera,processor,canOpen:()=>!opActive&&!modal.blocking&&opIdle(),onActive:setOp,onGroupChange:lockGroups,
    onHistory:()=>{if(analysis.visible)analysis.refresh([])},
    backToPractice:()=>{if(analysis.visible)analysis.show(false)},
    connect:cameraPanel,visionAvailable:hasClassic()})
  reviewDock.bind(()=>{
    if(reviewDock.open)return reviewWindow.close()
    const group=records.filter(r=>groupKey(r)===currentGroup.id)
    const record=group.find(r=>r.record_id===reviewDock.selected)||group[0]
    if(record)detail.show(record.record_id).catch(e=>toast(e.message))
  })
  $('openAnalysis').onclick=$('trend').onclick=()=>{
    if(timer.phase!=='idle'||pressed||timer.armed||modal.blocking)return
    analysis.show(!analysis.visible)
    if(analysis.visible){
      if(opActive)analysis.refresh([])
      else paint()
    }
  }
  $('filter').onchange=()=>{applyFilter($('filter').value);$('filter').blur()}
  $('more').onclick=()=>{size+=100;paint()}
  $('paste').onclick=()=>editScramble(target,displayTarget,currentGroup)
  $('next').onclick=()=>{nextTarget();$('next').blur()}
  $('diagram').onclick=()=>{
    if(!target)return
    const area=modal.show(puzzleOf(currentGroup).label+' 打乱展开图')
    const net=el('div','big-net')
    net.append(puzzleOf(currentGroup).impl.render(target.initial,true))
    area.append(net,el('p','note','白顶绿前 · '+target.scramble))
  }
  $('demo').onclick=()=>demo(false).catch(e=>toast(e.message))
  $('storage').onclick=()=>storagePanel(store,records,async()=>{
    await refresh()
    channel?.postMessage('@groups')
  })
  $('settings').onclick=$('engineStatus').onclick=()=>settingsPanel({store,engine:reporting,camera,group:currentGroup,processor,demo:()=>demo(false),onChange:quit=>{
    if(quit)camera.disconnect()
    if(liveVision())processor.load(store.cfg.model).catch(e=>toast(e.message))
  }})
  function cameraPanel(){
    finishCapture?.()
    camera.show()
  }
  $('usb').onclick=$('preview').onclick=cameraPanel
  $('importVideo').onclick=()=>importPanel(target,{...store.cfg,group:currentGroup,mode},importMovie)
  document.addEventListener('dragover',e=>{if(!modal.blocking)e.preventDefault()})
  document.addEventListener('drop',e=>{
    if(modal.blocking)return
    e.preventDefault()
    const file=e.dataTransfer.files[0]
    if(file&&!opActive&&timer.phase==='idle'&&!switching)importPanel(target,{...store.cfg,group:currentGroup,mode},importMovie,file)
  })
  // 窄屏把同一个分组选择器移到计时器上方，避免每次切组都要滚动。
  const compact=matchMedia('(max-width:800px)')
  function placeGroups(){
    if(compact.matches)document.querySelector('.bar').after(strip)
    else document.querySelector('.ledger').prepend(strip)
  }
  compact.addEventListener('change',placeGroups)
  placeGroups()
  function lockGroups(){
    groupPicker.disabled=$('newGroup').disabled=switching||timer.phase!=='idle'||timer.armed||opActive&&op.locked
    if(opActive){
      $('settings').disabled=op.locked
      $('openAnalysis').disabled=op.busy
    }
    syncOp()
  }
  function renderGroups(){
    groupPicker.replaceChildren()
    for(const [key,label] of Object.entries(practiceModes)){
      const section=el('optgroup')
      section.label=label
      for(const g of groups)if(g.mode===key){
        const available=installed(g)
        const title=available?(classic(g)?g.name:puzzleOf(g).label+' · '+g.name):g.name+' · 缺少 '+puzzleId(g)+' 模块'
        const option=new Option(title,g.id)
        option.disabled=!available
        section.append(option)
      }
      groupPicker.append(section)
    }
    const trainer=el('optgroup')
    trainer.label='OP 练习'
    trainer.append(new Option('OLL 练习','@OLL'),new Option('PLL 练习','@PLL'))
    groupPicker.append(trainer)
    const actions=el('optgroup')
    actions.label='分组管理'
    actions.append(new Option('＋ 新建分组…','@new'),new Option('重命名当前分组…','@rename'),
      new Option('删除当前分组…','@delete'))
    groupPicker.append(actions)
    lockGroups()
  }
  function bindPractice(){
    reviewDock.selected=null;detail.request=null
    lastId=null;timer.last=0;size=100
    $('history').scrollTop=0
    $('filter').value='all'
    const isBlind=mode==='blind',puzzle=puzzleOf(currentGroup)
    document.body.dataset.puzzle=puzzle.id
    document.body.dataset.practice=mode
    camera.enableVision(liveVision()||opVision())
    $('track').hidden=!camera.connected||!liveVision()
    showEngine()
    if(!target||puzzleId(target)!==puzzle.id)nextTarget()
    else if(mode==='smart')gan.setTarget(target)
    if(liveVision())processor.load(store.cfg.model).catch(e=>toast('本机解算不可用 · '+e.message))
    $('trainingMode').textContent=practiceModes[mode]
    $('blindBar').hidden=!isBlind
    $('ledgerTitle').textContent=isBlind?'盲拧记录':'训练记录'
    $('stage').setAttribute('aria-label',isBlind?'盲拧起表或停表，含记忆':'观察、起表或停表')
    $('demo').hidden=!classic(currentGroup)
    $('demo').replaceChildren(document.createTextNode(isBlind?'体验盲拧复盘':'体验模型复盘'))
    $('formula').closest('.algorithm').querySelector('h2').textContent=isBlind?'3×3 打乱 · 白顶绿前':puzzle.label+' 打乱'
    showBasis()
    $('smartBar').hidden=mode!=='smart'
    $('usb').hidden=mode==='smart'
    renderGroups();paint();display()
  }
  async function chooseGroup(item,create=false){
    if(switching||timer.phase!=='idle'||timer.armed||!item||!installed(item))return false
    if(!create&&item.id===currentGroup.id)return true
    if(create)editGroups(groups,item,true)
    const toSmart=item.mode==='smart'&&mode!=='smart'
    if(toSmart&&camera.stream&&!confirm('切换至智能魔方分组会断开摄像头。确认切换？'))return false
    switching=true;lockGroups()
    try{
      if(create){
        groups=await store.saveGroup(item,true)
        renderGroups()
        channel?.postMessage('@groups')
      }
      await store.configure({activeGroup:item.id,mode:item.mode})
      if(toSmart&&camera.stream){finishCapture?.();camera.disconnect()}
      if(item.mode!=='smart'&&gan.conn)await gan.disconnect()
      stopCheck()
      currentGroup=groups.find(g=>g.id===item.id)||item
      mode=currentGroup.mode
      bindPractice()
      return true
    }finally{switching=false;lockGroups()}
  }
  function manageGroup(create){
    if(switching||timer.phase!=='idle'||timer.armed)return
    groupPanel(currentGroup,create,async(item,adding)=>{
      if(adding)return chooseGroup(item,true)
      groups=await store.saveGroup(item,false)
      currentGroup=groups.find(g=>g.id===currentGroup.id)
      renderGroups()
      channel?.postMessage('@groups')
      return true
    })
  }
  function deleteCurrentGroup(){
    if(switching||timer.phase!=='idle'||timer.armed)return
    const group=currentGroup
    deleteGroupPanel(async()=>{
      await Promise.all([...saving].filter(p=>p.groupId===group.id).map(p=>p.done))
      return store.previewRemoval(group)
    },async preview=>{
      if(switching||timer.phase!=='idle'||timer.armed||currentGroup.id!==group.id)
        throw Error('当前分组或计时状态已变化，请重新核对')
      switching=true;lockGroups()
      try{
        const {ids}=await store.removeGroup(preview)
        for(const id of ids){
          if(inFlight.has(id))processor.cancel(id)
          processor.cancel('review:'+id)
          if(detail.measuring.has(id))processor.cancel('pose:'+id)
        }
        channel?.postMessage('@groups')
        await refresh()
      }finally{switching=false;lockGroups()}
    })
  }
  $('newGroup').onclick=()=>{if(opActive)op.close();manageGroup(true)}
  groupPicker.onchange=async()=>{
    const id=groupPicker.value
    groupPicker.blur()
    if(groupPicker.disabled||groupPicker.selectedOptions[0]?.disabled)return syncOp()
    if(id==='@OLL'||id==='@PLL'){
      op.open(id.slice(1))
      return syncOp()
    }
    if(opActive)op.close()
    groupPicker.value=currentGroup.id
    if(id==='@new'||id==='@rename')return manageGroup(id==='@new')
    if(id==='@delete')return deleteCurrentGroup()
    try{await chooseGroup(groups.find(g=>g.id===id))}
    catch(e){toast(e.message)}
  }
  $('connectGan').onclick=async()=>{
    try{if(gan.conn)await gan.disconnect();else await gan.connect()}
    catch(e){toast(e.message)}finally{smartStatus()}
  }
  $('syncGan').onclick=()=>gan.sync().catch(e=>toast(e.message))
  $('homeGan').onclick=()=>gan.sync(true).catch(e=>toast(e.message))
  window.addEventListener('pagehide',()=>{
    if(camera.recording)camera.stop(true)
    camera.disconnect()
    processor.reset()
    gan.disconnect().catch(()=>{})
  })
  window.addEventListener('beforeunload',e=>{
    if(timer.phase!=='idle'||finishCapture||inFlight.size||exporting.busy){e.preventDefault();e.returnValue=true}
  })
  async function recover(){
    for(const r of await store.read()){
      if(!active(r)||inFlight.has(r.record_id))continue
      await withJob(r.record_id,async supported=>{
        if(!supported&&Date.now()-(r.jobStarted||r.stopped_at)<1800000)return
        const row=await store.get(r.record_id)
        if(row&&active(row))await store.update(row.record_id,row.result?.ok?{analysis:'ready'}:
          {analysis:'failed',result:{ok:false,reason:'上次解算被中断。若录像仍在，可以重新解算。'}})
      })
    }
  }
  if(channel)channel.onmessage=e=>changed(e.data,false).catch(err=>toast(err.message))
  window.addEventListener('pageshow',e=>{
    if(!e.persisted)return
    recover().then(refresh).catch(err=>toast(err.message))
    if(liveVision())processor.load(store.cfg.model).catch(err=>toast(err.message))
  })
  await recover()
  await refresh()
  bindPractice()
  // OP 专用版直接进入练习，不改动已保存的分组。
  if(globalThis.GE_BUILD?.opTrainer)op.open()
}
station().catch(e=>{
  console.error(e)
  $('phase').textContent='训练台无法初始化'
  $('hint').textContent=e.message
  $('captureHint').textContent='请用 Chrome 常规窗口打开，允许本地数据存储。'
})
