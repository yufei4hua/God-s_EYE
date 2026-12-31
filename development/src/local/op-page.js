import {makeQuestion,allowed,judge,play} from '../adapters/puzzles/333/op/judge.js'
import {OpScanner} from '../adapters/puzzles/333/op/scan.js'
import {opCube} from '../adapters/puzzles/333/op/cube.js'
import {OpSession,OpHistory,opStats,solvedState} from '../station/op-session.js'
import {formulaIcon} from '../station/formula-icon.js'
import {clock} from '../station/timing.js'
import {$,el,icons,toast} from './ui.js'

const markup=`
<header class="op-bar">
  <button type="button" id="opClose" class="link"><i data-icon="back"></i>返回计时器</button>
  <h2 id="opTitle">OP 练习</h2>
  <div class="mode" role="group" aria-label="练习内容">
    <button type="button" data-op-mode="OLL">OLL</button><button type="button" data-op-mode="PLL">PLL</button>
  </div>
  <div class="mode op-source" role="group" aria-label="判定方式">
    <button type="button" data-op-source="camera">相机判定</button><button type="button" data-op-source="manual">手输手序</button>
  </div>
</header>
<div class="op-main">
  <section class="op-stage" aria-label="练习区">
    <div id="opPad" role="button" aria-label="按下后松开起表，再次按下停表">
      <div class="op-state"><strong id="opStatus" role="status"></strong><p id="opHint"></p>
        <progress id="opProgress" max="14" value="0" aria-label="已看清的末层色块"></progress></div>
      <div id="opQuestion"></div>
      <div id="opTime" role="timer"></div>
      <div class="op-result"><span id="opLast"></span><b id="opVerdict" role="status"></b><span id="opName"></span></div>
      <div id="opTiming" class="note"></div>
    </div>
    <div class="op-actions">
      <button type="button" id="opConnect" class="primary"><i data-icon="cam"></i>连接相机</button>
      <button type="button" id="opConfirm" class="primary">已准备好，开始练习</button>
      <button type="button" id="opRescan" class="primary">重新扫描末态</button>
      <button type="button" id="opResync" class="primary">重新扫描</button>
      <button type="button" id="opAbandon" class="light">放弃本题</button>
    </div>
    <div id="opAfter">
      <details id="opReference"><summary>参考手法</summary><code id="opReferenceAlg"></code></details>
      <button type="button" id="opRepeat" class="link">再练此图案</button>
      <button type="button" id="opDiscard" class="link">剔除本次</button>
    </div>
    <ol id="opGuide" aria-label="操作说明">
      <li data-step="prepare"><b>准备</b><span id="opNeed"></span></li>
      <li data-step="scan"><b>取景</b><span>露出黄面和两个相邻侧面的顶排。做公式时保持入镜，拍表后停稳即可。</span></li>
      <li data-step="solve"><b>执行</b><span id="opHold"></span></li>
    </ol>
    <form id="opEntry">
      <label for="opAlg">刚才执行的手序 · 黄顶绿前</label>
      <div class="op-entry-row">
        <input id="opAlg" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="例如 R U R' U R U2 R'">
        <button id="opSubmit" class="primary">判定</button>
      </div>
      <p id="opEntryError" role="alert"></p>
    </form>
  </section>
  <aside class="op-side">
    <section id="opCameraCard">
      <div class="op-card-head"><h3>相机</h3><button type="button" id="opCamera" class="link">相机设置</button></div>
      <div class="op-screen"><video id="opPreview" autoplay muted playsinline></video><svg id="opFrame" aria-hidden="true" hidden><rect/></svg><span id="opNoVideo">未连接</span></div>
      <label class="check-field"><input type="checkbox" id="opCentered">居中取景</label>
      <p class="note" id="opFramingHint"></p>
    </section>
    <section class="op-options">
      <div class="op-card-head"><h3 id="opViewTitle">观察模式</h3>
        <div class="mode" role="group" aria-labelledby="opViewTitle">
          <button type="button" data-op-view="cube">3D Cube</button>
          <button type="button" data-op-view="icon">图标</button>
        </div>
      </div>
      <label class="check-field"><input type="checkbox" id="opRandom">随机角度</label>
      <label class="check-field"><input type="checkbox" id="opStrict">严格 AUF<small id="opStrictNote"></small></label>
    </section>
    <section>
      <div id="opStats"></div>
      <div class="op-card-head"><h3>最近记录</h3><button type="button" id="opClear" class="link">清空</button></div>
      <ol id="opHistory"></ol>
      <p class="note" id="opEmpty">完成一题后显示在这里。OP 记录单独保存，不计入普通成绩。</p>
    </section>
  </aside>
</div>`

const titles={offline:'请连接相机',before:'扫描魔方当前状态',confirm:'准备魔方',ready:'准备就绪',running:'计时中',
  after:'已停表，保持魔方入镜',solving:'正在双向解算',input:'已停表，输入手序后判定',blocked:'需要重新同步'}
const timing=t=>Number.isFinite(t?.executionTps)?'观察 '+clock(t.observationMs,2)+' s · 执行 '+clock(t.executionMs,2)+' s · 执行 TPS '+t.executionTps.toFixed(2):''
const verdict=r=>r.uncertain?'未确认':r.correct?'正确':'错误'

export function mountOp({camera,processor,canOpen,onActive,connect,visionAvailable}){
  const history=new OpHistory({getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)})
  const page=el('div')
  page.id='opPage';page.hidden=true;page.tabIndex=-1
  page.setAttribute('role','region')
  page.setAttribute('aria-labelledby','opTitle')
  page.innerHTML=markup
  document.body.append(page)
  icons(page)

  let active=false,frame,ticker,rows=[],lastRow=null,warned=false,held=false
  let shownQuestion,shownRows,shownPhase
  const session=new OpSession({makeQuestion,allowed,judge,play,Scanner:OpScanner,
    solve:clip=>processor.solveOp(clip),
    connected:()=>!!visionAvailable&&!!camera.connected,changed:()=>{if(active)render()},finished:save})
  const saved=history.get('settings')||{}
  let view=saved.view==='icon'?'icon':'cube'
  if(saved.mode==='PLL')session.mode='PLL'
  session.source=visionAvailable&&saved.source!=='manual'?'camera':'manual'
  session.randomAngle=saved.randomAngle!==false
  session.strictAUF=saved.strictAUF===true
  camera.opCentered=saved.centered!==false
  // OLL 只看顶面朝向，不受顶层对齐影响，偏好留给 PLL。
  const strict=()=>session.mode==='PLL'&&session.strictAUF
  const remember=()=>{
    const {mode,randomAngle,strictAUF}=session
    // 缺少内核时只能手输，不覆盖用户原来选择的相机判定。
    stored(history.set('settings',{mode,view,randomAngle,strictAUF,centered:camera.opCentered,source:visionAvailable?session.source:saved.source}))
  }
  function stored(ok){
    if(ok||warned)return
    warned=true
    toast('浏览器未能保存 OP 数据，刷新或关闭窗口后会丢失。')
  }
  function save({question,ms,correct,trace,uncertain}){
    lastRow={id:crypto.randomUUID(),at:Date.now(),caseId:question.id,name:question.name,state:question.state,
      ms,correct,uncertain,strict:strict(),source:session.source}
    if(trace){
      const {observationMs,executionMs,steps,executionTps}=trace
      lastRow.timing={observationMs,executionMs,steps,executionTps}
    }
    stored(history.add(session.mode,lastRow))
    rows=history.read(session.mode)
  }

  const need=mode=>mode==='PLL'?'前两层需已复原，且顶面全黄。':'前两层需已复原，顶层可以是任意状态。'
  const hold=()=>view==='cube'?'黄顶绿前，左侧是左面投影，上方是背面投影。':'黄顶绿前拿好，题图下方为前面。'
  const picture=(state,mode=session.mode)=>formulaIcon({id:'op',name:mode,family:mode},'',false,state)
  function hint(){
    const {phase,mode}=session,manual=session.source==='manual'
    if(phase==='before'||phase==='after'){
      if(session.quiet)return session.frames?'识别画面已中断，正在等待恢复。持续无响应时请检查相机设置。':
        '正在等待识别画面，首次加载引擎需要一些时间。持续无响应时请检查相机设置。'
      return session.hint||'请将魔方完整放入画面'
    }
    if(phase==='offline')return session.attempt?'重新连接后继续扫描本题的结果，请不要拧动魔方。':
      '连接后先扫描魔方当前状态。没有相机时可以改用手输手序。'
    if(phase==='confirm')return need(mode)+'不必完全复原。准备好后，每题接着上一题的状态做。'
    if(phase==='running')return '做完按空格或轻触此处停表'
    if(phase==='input')return '判定前不会显示参考手法。'
    if(phase==='ready')return session.armed!=null?'松开后显示新题':manual?
      hold()+'按下空格或轻触此处，松开起表':
      '按下空格或轻触此处，松开起表。扫描后如拧动过魔方，请先点“重新扫描”。'
    return ''
  }
  function paintQuestion(){
    const {attempt,last}=session
    const source=attempt||last,question=source?.question
    const end=last&&!last.correct&&!last.uncertain?last.virtualEnd:null
    const key=question?[view,question.state,end,question.mode].join('/'):'cover/'+view+'/'+session.mode
    if(key===shownQuestion)return
    shownQuestion=key
    if(!question){
      // 起表前用固定复原态说明持方，不读取预先抽好的题目。
      if(view==='cube'){
        const demo=opCube(solvedState)
        demo.classList.add('op-sample')
        demo.setAttribute('aria-label','复原态示例，黄顶绿前，右面为橙色')
        return $('opQuestion').replaceChildren(demo)
      }
      const cover=el('div','op-cover')
      for(let i=0;i<9;i++)cover.append(el('span','',i===4?session.mode:''))
      return $('opQuestion').replaceChildren(cover)
    }
    const figure=(state,label)=>{
      const box=el('figure')
      box.append(view==='cube'?opCube(state):picture(state,question.mode))
      if(label)box.append(el('figcaption','',label))
      return box
    }
    $('opQuestion').replaceChildren(figure(question.state,end?'上一题题面':''))
    if(end)$('opQuestion').append(figure(end,'你执行后的结果'))
  }
  function paintHistory(){
    if(shownRows===rows)return
    shownRows=rows
    const s=opStats(rows)
    $('opStats').replaceChildren()
    for(const [label,value] of [['正确率',s.rate==null?'—':Math.round(s.rate*100)+'%'],['平均',clock(s.mean,2)],
      ['近 12 次',clock(s.recent,2)],['最快',clock(s.best,2)]]){
      const box=el('div')
      box.append(el('span','',label),el('b','',value))
      $('opStats').append(box)
    }
    $('opHistory').replaceChildren(...rows.slice(0,40).map(r=>{
      const item=el('li',r.correct?'':'wrong')
      if(/^[URFDLB]{54}$/.test(r.state))item.append(picture(r.state))
      item.append(el('span','',r.name),el('b','',clock(r.ms,2)),el('small','',verdict(r)))
      if(r.timing)item.append(el('div','note',timing(r.timing)))
      return item
    }))
    $('opEmpty').hidden=rows.length>0
    $('opClear').hidden=!rows.length
    $('opClear').title='共 '+rows.length+' 条 '+session.mode+' 记录'
  }
  function paintTime(){
    const {phase,attempt,last}=session
    const ms=phase==='running'?Math.max(0,performance.now()-attempt.start):attempt?.ms??last?.ms??0
    $('opTime').textContent=clock(ms,2)
  }
  function render(){
    const {phase,attempt,last,mode,source}=session
    const running=phase==='running',manual=source==='manual'
    page.dataset.phase=phase;page.dataset.mode=mode;page.dataset.source=source;page.dataset.view=view
    for(const b of page.querySelectorAll('[data-op-view]')){
      b.setAttribute('aria-pressed',String(b.dataset.opView===view));b.disabled=running
    }
    camera.opFast=!manual&&['before','running','after'].includes(phase)
    camera.opTracking=!manual&&(running||phase==='after')
    page.dataset.verdict=last?(last.uncertain?'uncertain':last.correct?'correct':'wrong'):''
    page.dataset.armed=String(session.armed!=null)
    for(const b of page.querySelectorAll('[data-op-mode]')){
      b.setAttribute('aria-pressed',String(b.dataset.opMode===mode));b.disabled=running||phase==='solving'
    }
    for(const b of page.querySelectorAll('[data-op-source]')){
      b.setAttribute('aria-pressed',String(b.dataset.opSource===source))
      b.disabled=running||phase==='solving'||b.dataset.opSource==='camera'&&!visionAvailable
      if(!visionAvailable&&b.dataset.opSource==='camera')b.title='当前版本缺少三阶识别内核'
    }
    $('opStatus').textContent=phase!=='ready'?titles[phase]:session.armed!=null?'松开起表':last?'下一题已就绪':titles.ready
    const text=[session.notice,hint()].filter(Boolean).join(' ')
    if($('opHint').textContent!==text)$('opHint').textContent=text
    paintQuestion();paintTime();paintHistory()
    $('opLast').textContent=!last?'':lastRow?'上一题':'上一题 · 已剔除'
    $('opVerdict').textContent=last?verdict(last):''
    $('opTiming').textContent=last?.uncertain?'未能还原手序，可能有误，未计入正确率。':timing(last?.trace)
    $('opTiming').hidden=!$('opTiming').textContent
    $('opName').textContent=last?.question.name||''
    $('opProgress').hidden=phase!=='before'&&phase!=='after'
    $('opProgress').max=mode==='PLL'?6:14
    $('opProgress').value=session.seen

    $('opConnect').hidden=phase!=='offline'
    $('opConfirm').hidden=phase!=='confirm'
    $('opGuide').hidden=manual||running
    $('opNeed').textContent=need(mode)
    $('opHold').textContent=hold()+'扫描完成到起表前不要拧层。'
    $('opRescan').hidden=phase!=='blocked'||!attempt
    $('opResync').hidden=!!attempt||!(phase==='blocked'||!manual&&phase==='ready')
    $('opResync').className=phase==='blocked'?'primary':'light'
    $('opAbandon').hidden=!attempt||running
    $('opEntry').hidden=phase!=='input'
    $('opAfter').hidden=!last
    $('opRepeat').hidden=phase!=='ready'
    $('opDiscard').hidden=!lastRow
    if(!last)$('opReference').open=false
    if(!$('opReference').open)$('opReferenceAlg').textContent=''
    const entered=phase!==shownPhase
    if(entered){
      shownPhase=phase
      if(phase==='input'){
        $('opAlg').value='';$('opEntryError').textContent=''
        $('opAlg').focus({preventScroll:true})
      }else if(page.contains(document.activeElement)&&document.activeElement!==page)page.focus({preventScroll:true})
    }

    $('opRandom').checked=session.randomAngle;$('opStrict').checked=strict()
    $('opRandom').disabled=session.busy
    $('opStrict').disabled=session.busy||mode!=='PLL'
    $('opStrictNote').textContent=mode==='PLL'?'末尾顶层也要对齐':'仅用于 PLL'
    $('opCamera').disabled=$('opClear').disabled=running
    $('opCameraCard').hidden=manual
    paintCamera()
    if(running&&entered)reveal()
    if(running&&!frame)frame=requestAnimationFrame(loop)
  }
  // 起表前可能停在历史记录或手输框附近，题面或时间不完整时才滚动。
  function reveal(){
    const top=$('opQuestion').getBoundingClientRect().top,bottom=$('opTime').getBoundingClientRect().bottom
    const limit=Math.max(0,$('opPad').parentElement.getBoundingClientRect().top)
    if(top<limit||bottom>innerHeight)$('opPad').scrollIntoView({block:'start',behavior:'instant'})
  }
  function paintCamera(){
    const video=$('opPreview'),stream=active&&session.source==='camera'&&camera.stream||null
    if(video.srcObject!==stream){
      video.srcObject=stream
      if(stream)video.play().catch(()=>{})
    }
    $('opNoVideo').hidden=!!stream
    const {crop,opRoi:roi}=camera,{videoWidth:w,videoHeight:h}=video
    // viewBox 与视频同尺寸，缩放和留黑边的方式同 object-fit:contain，框始终对应实际送去识别的区域。
    const frame=$('opFrame'),framed=!!(stream&&roi&&w&&h)
    frame.toggleAttribute('hidden',!framed)
    if(framed){
      const side=roi.size*Math.min(w,h),rect=frame.firstElementChild
      frame.setAttribute('viewBox',[0,0,w,h].join(' '))
      for(const [k,v] of Object.entries({x:roi.x*w-side/2,y:roi.y*h-side/2,width:side,height:side}))rect.setAttribute(k,v)
    }
    $('opCentered').checked=camera.opCentered&&!crop
    $('opCentered').disabled=!!crop||session.phase==='running'
    const text=crop?'正在使用相机设置中的固定取景。在那里点“恢复自动跟踪”后，可重新选择居中取景。':
      camera.opCentered?'将魔方放在框内，尽量占满，四周略留边。识别不到时可取消勾选，改用自动追踪。':
      '正在自动追踪魔方。识别慢或不稳时，建议勾选居中取景。'
    if($('opFramingHint').textContent!==text)$('opFramingHint').textContent=text
  }
  function loop(){
    frame=null
    if(!active||session.phase!=='running')return
    paintTime()
    frame=requestAnimationFrame(loop)
  }

  function open(){
    if(active||!canOpen())return
    active=true;held=false
    page.hidden=false
    page.scrollTop=0
    rows=history.read(session.mode);shownRows=shownQuestion=shownPhase=null;lastRow=null
    onActive(true)
    session.clear()
    session.sync()
    page.focus({preventScroll:true})
    ticker=setInterval(()=>{
      if(document.hidden||blocked())session.touch()
      session.tick()
      // 相机窗口关闭时没有通知，在这里同步取景设置。
      paintCamera()
    },500)
  }
  function close(){
    if(!active)return
    active=false
    clearInterval(ticker)
    cancelAnimationFrame(frame);frame=null
    // 未判定的题直接丢弃，不写入任何记录。
    session.clear()
    $('opPreview').srcObject=null
    page.hidden=true
    onActive(false)
    $('opOpen')?.focus({preventScroll:true})
    $('opOpen')?.blur()
  }
  function setMode(mode){
    if(session.phase==='running'||mode===session.mode)return
    rows=history.read(mode);lastRow=null
    session.setMode(mode)
    remember()
  }

  $('opOpen').onclick=open
  $('opClose').onclick=close
  for(const b of page.querySelectorAll('[data-op-mode]'))b.onclick=()=>setMode(b.dataset.opMode)
  for(const b of page.querySelectorAll('[data-op-view]'))b.onclick=()=>{
    view=b.dataset.opView
    remember();render()
  }
  for(const b of page.querySelectorAll('[data-op-source]'))b.onclick=()=>{session.setSource(b.dataset.opSource);remember()}
  $('opConnect').onclick=$('opCamera').onclick=()=>{session.release();connect()}
  $('opConfirm').onclick=()=>session.confirm()
  $('opResync').onclick=()=>session.sync()
  $('opRescan').onclick=()=>session.rescan()
  $('opAbandon').onclick=()=>session.abandon()
  $('opRepeat').onclick=()=>session.repeat()
  $('opDiscard').onclick=()=>{
    if(!lastRow)return
    stored(history.remove(session.mode,lastRow.id))
    lastRow=null;rows=history.read(session.mode)
    render()
  }
  $('opClear').onclick=()=>{
    if(!confirm('清空全部 '+session.mode+' 练习记录？此操作无法撤销。'))return
    stored(history.clear(session.mode))
    lastRow=null;rows=[]
    render()
  }
  $('opReference').ontoggle=()=>{
    const {last}=session
    $('opReferenceAlg').textContent=$('opReference').open&&last?last.question.alg:''
  }
  $('opRandom').onchange=()=>{session.configure({randomAngle:$('opRandom').checked});remember()}
  $('opStrict').onchange=()=>{session.configure({strictAUF:$('opStrict').checked});remember()}
  // 只换取景，不经过练习状态机，已拍表的成绩和已有扫描进度都保留。
  $('opCentered').onchange=()=>{camera.opCentered=$('opCentered').checked;remember();paintCamera()}
  $('opPreview').onloadedmetadata=$('opPreview').onresize=paintCamera
  $('opEntry').onsubmit=e=>{
    e.preventDefault()
    try{session.submit($('opAlg').value)}
    catch(error){$('opEntryError').textContent=error.message}
  }
  $('opAlg').oninput=()=>{$('opEntryError').textContent=''}

  const pad=$('opPad')
  pad.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return
    if(session.down(e.pointerId,e.timeStamp)){
      e.preventDefault()
      pad.setPointerCapture(e.pointerId)
    }
  }
  pad.onpointerup=e=>session.up(e.pointerId,e.timeStamp)
  pad.onpointercancel=e=>{if(session.armed===e.pointerId)session.release()}
  pad.oncontextmenu=e=>e.preventDefault()
  // 鼠标点过的控件不保留焦点，空格继续用于计时。
  page.addEventListener('click',e=>{
    if(e.detail&&e.target.closest('button,summary,input[type=checkbox]'))document.activeElement?.blur()
  })

  const blocked=()=>!active||!!document.querySelector('dialog:modal')
  const typing=e=>!!e.target.closest?.('input:not([type=checkbox]),textarea,select')
  const onControl=e=>!!e.target.closest?.('button,summary,input[type=checkbox]')&&e.target.matches(':focus-visible')
  window.addEventListener('keydown',e=>{
    // 停表后焦点会移到手输框，这次按键松开前的自动重复不能变成输入。
    if(active&&held&&e.code==='Space'){
      if(e.repeat){e.preventDefault();e.stopImmediatePropagation();return}
      held=false
    }
    if(blocked()||e.isComposing)return
    const {phase}=session
    if(e.code==='Escape'){
      e.preventDefault();e.stopImmediatePropagation()
      if(!e.repeat&&!session.escape())close()
      return
    }
    if(e.code!=='Space')return
    if(phase!=='running'&&(typing(e)||onControl(e)||e.ctrlKey||e.altKey||e.metaKey))return
    e.preventDefault();e.stopImmediatePropagation()
    if(!e.repeat)held=session.down('Space',e.timeStamp)
  },true)
  window.addEventListener('keyup',e=>{
    if(e.code!=='Space')return
    held=false
    if(!active)return
    if(session.armed==='Space'){
      e.preventDefault();e.stopImmediatePropagation()
      if(blocked())session.release()
      else session.up('Space',e.timeStamp)
    }
  },true)
  window.addEventListener('blur',()=>{held=false;session.release()})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)session.release()})

  return {
    // 相机窗口内用的是原取景，选了居中取景时不拿那里的画面判定。
    points:data=>{if(active&&!(camera.opCentered&&!camera.crop&&blocked()))session.points(data)},
    cameraChanged:()=>{
      if(!active)return
      session.cameraChanged()
      paintCamera()
    },
    close,
    get active(){return active}
  }
}
