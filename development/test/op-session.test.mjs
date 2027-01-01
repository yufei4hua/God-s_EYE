import test from 'node:test'
import assert from 'node:assert/strict'
import {OpSession,OpHistory,opStats,solvedState} from '../src/station/op-session.js'

function setup({source='camera',connected=true,...over}={}){
  const env={connected,now:10,scanners:[],finished:[],drawn:[]}
  class Scanner{
    constructor(mode){this.mode=mode;this.frames=[];env.scanners.push(this)}
    add(grid,stamp){this.frames.push(stamp);return grid}
  }
  const s=new OpSession({Scanner,connected:()=>env.connected,now:()=>env.now,
    makeQuestion:(mode,o)=>{
      const q={id:o.id??'q'+env.drawn.length,name:'题',mode,state:solvedState,alg:'R'}
      env.drawn.push({mode,...o})
      return q
    },
    allowed:state=>state!=='bad',
    judge:(q,before,after,o)=>{env.judged={q,before,after,o};return {correct:after==='good',canContinue:after!=='bad',virtualEnd:'end'}},
    play:(state,alg)=>{if(alg==='?')throw Error('记号无效');return alg},
    finished:r=>env.finished.push(r),...over})
  s.source=source
  s.sync()
  const frame=(status,state,stamp,extra={})=>s.points({grid:{status,state,seen:0,hint:'',...extra},stamp})
  return {s,env,frame}
}
const run=(s,from=20000,to=21500)=>{s.down('Space',from-100);s.up('Space',from);s.down('Space',to);s.up('Space',to+50)}

test('扫描初态，停表冻结成绩，末态直接作为下一题初态',()=>{
  const {s,env,frame}=setup()
  assert.equal(s.phase,'before')
  frame('ready','start',11)
  assert.equal(s.phase,'ready')
  assert.equal(s.attempt,null)
  run(s)
  assert.equal(s.phase,'after')
  assert.equal(s.attempt.ms,1500)
  frame('ready','good',22)
  assert.equal(env.judged.before,'start')
  assert.deepEqual(env.finished.map(r=>[r.ms,r.correct]),[[1500,true]])
  assert.equal(s.phase,'ready')
  assert.equal(s.before,'good')
})
test('不接受拍表前和拍表瞬间的画面',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  run(s)
  frame('ready','start',21.4)
  frame('ready','start',21.55)
  assert.equal(s.phase,'after')
  assert.equal(env.scanners.at(-1).frames.length,0)
  frame('ready','good',21.7)
  assert.equal(env.finished.length,1)
})
test('错误仍可连续，破坏前置条件则记错并要求重新扫描',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  run(s);frame('ready','other',22)
  assert.equal(s.phase,'ready')
  assert.equal(s.before,'other')
  run(s,30000,31000);frame('invalid',undefined,32,{hint:'x'})
  assert.equal(s.phase,'blocked')
  assert.equal(s.before,null)
  assert.deepEqual(env.finished.map(r=>r.correct),[false,false])
  env.now=40;s.rescan()
  assert.equal(s.phase,'before')
})
test('初态不满足前置条件时不能起表',()=>{
  const {s,frame}=setup()
  frame('ready','bad',11)
  assert.equal(s.phase,'blocked')
  assert.equal(s.down('Space',12000),false)
})
test('扫描期间按住的键在就绪后松开不会起表，失焦取消待起表',()=>{
  const {s,frame}=setup()
  s.down('Space',10500)
  frame('ready','start',11)
  s.up('Space',11500)
  assert.equal(s.phase,'ready')
  s.down('Space',12000);s.release();s.up('Space',12100)
  assert.equal(s.phase,'ready')
  s.down('Space',13000);s.up(1,13100)
  assert.equal(s.phase,'ready')
})
test('起表后的按键抖动不停表',()=>{
  const {s,frame}=setup()
  frame('ready','start',11)
  s.down('Space',12000);s.up('Space',12100);s.down('Space',12130)
  assert.equal(s.phase,'running')
})
test('末态长时间没有新色块时可重扫，成绩不变',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  run(s)
  frame('pending',undefined,22,{seen:9})
  frame('pending',undefined,50,{seen:4})
  frame('pending',undefined,60,{seen:9})
  s.tick(60);assert.equal(s.phase,'after')
  s.tick(68);assert.equal(s.phase,'blocked')
  env.now=70;s.rescan()
  frame('ready','old',70.1)
  assert.equal(s.phase,'after')
  frame('ready','good',70.2)
  assert.equal(env.finished[0].ms,1500)
})
test('从未收到画面也会提示并超时，恢复后可重扫',()=>{
  const {s,env,frame}=setup()
  s.tick(12);assert.equal(s.quiet,false)
  s.tick(15);assert.equal(s.quiet,true)
  frame('pending',undefined,16);assert.equal(s.quiet,false)
  frame('ready','start',17)
  run(s)
  s.tick(60);assert.equal(s.phase,'after')
  s.touch(60);s.tick(100);assert.equal(s.phase,'after','打开相机设置时不计时')
  s.tick(106);assert.equal(s.phase,'blocked')
  assert.match(s.notice,/没有收到识别结果/)
  assert.equal(s.attempt.ms,1500)
  env.now=110;s.rescan()
  frame('ready','good',111)
  assert.equal(env.finished[0].ms,1500)
})
test('识别异常保留待判成绩，末态不合法时说明原因',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  run(s)
  s.scanner.add=()=>{throw Error('坏帧')}
  frame('pending',undefined,22)
  assert.equal(s.phase,'blocked');assert.match(s.notice,/坏帧.*重新扫描/)
  env.now=30;s.rescan()
  frame('invalid',undefined,31,{hint:'前两层未完成'})
  assert.match(s.notice,/^前两层未完成。本题记为错误/)
  assert.equal(env.finished[0].correct,false)
})
test('断开相机后初态作废，已停表的题保留并在重连后继续',()=>{
  const {s,env,frame}=setup()
  const link=on=>{env.connected=on;s.cameraChanged()}
  frame('ready','start',11)
  link(false)
  assert.equal(s.phase,'offline');assert.equal(s.before,null)
  link(true)
  assert.equal(s.phase,'before')
  frame('ready','start',12)
  s.down('Space',12000);s.up('Space',12100)
  link(false)
  assert.equal(s.phase,'running')
  s.down('Space',13100)
  assert.equal(s.phase,'offline');assert.equal(s.attempt.ms,1000)
  env.now=20;env.connected=true;s.tick()
  assert.equal(s.phase,'after')
  frame('ready','good',21)
  assert.equal(env.finished[0].ms,1000)
})
test('Esc 放弃计时，不写记录并重新扫描',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  s.down('Space',12000);s.up('Space',12100)
  assert.equal(s.setMode('PLL'),false)
  assert.equal(s.setSource('manual'),false)
  assert.equal(s.escape(),true)
  assert.equal(s.phase,'before')
  assert.equal(env.finished.length,0)
  assert.equal(s.escape(),false)
})
test('切换模式继承合格状态，待判题直接丢弃',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  s.setMode('PLL')
  assert.equal(s.phase,'ready');assert.equal(env.drawn.at(-1).mode,'PLL')
  run(s);s.setMode('OLL')
  assert.equal(s.phase,'before');assert.equal(s.attempt,null)
  assert.equal(env.scanners.at(-1).mode,'OLL')
  assert.equal(env.finished.length,0)
})
test('手输手序维护实体状态，非法公式可以改正',()=>{
  const {s,env}=setup({source:'manual',connected:false})
  assert.equal(s.phase,'confirm')
  s.confirm()
  assert.equal(s.before,solvedState)
  run(s)
  assert.equal(s.phase,'input')
  assert.throws(()=>s.submit(' '))
  assert.throws(()=>s.submit('?'),/记号无效/)
  assert.equal(s.phase,'input')
  s.submit('good')
  assert.equal(s.before,'good')
  s.setMode('PLL')
  assert.equal(s.phase,'confirm','实体顶面是否全黄需要重新确认')
  s.confirm();s.setMode('OLL')
  assert.equal(s.phase,'ready')
  run(s,30000,31000)
  s.abandon()
  assert.equal(s.phase,'confirm')
  s.confirm()
  assert.equal(s.before,solvedState)
  run(s,40000,41000);s.submit('bad')
  assert.equal(s.phase,'confirm');assert.match(s.notice,/前两层.*记为错误/)
  assert.deepEqual(env.finished.map(r=>r.correct),[true,false])
})
test('设置只作用于下一题，可重练同一图案',()=>{
  const {s,env,frame}=setup()
  frame('ready','start',11)
  s.configure({randomAngle:false,strictAUF:true})
  assert.equal(env.drawn.at(-1).randomAngle,false)
  s.down('Space',12000);s.up('Space',12100)
  assert.equal(s.configure({randomAngle:true}),false)
  const {id}=s.attempt.question
  s.down('Space',13100);frame('ready','good',14)
  assert.equal(env.judged.o.strictAUF,true)
  s.repeat()
  assert.equal(s.next.id,id)
})
test('记录按模式独立保存，无法存储时仅留在内存',()=>{
  const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)}
  const h=new OpHistory(storage)
  h.add('OLL',{id:'a',ms:1000,correct:true});h.add('OLL',{id:'b',ms:3000,correct:false})
  assert.deepEqual(new OpHistory(storage).read('OLL').map(r=>r.id),['b','a'])
  assert.deepEqual(h.read('PLL'),[])
  h.remove('OLL','b')
  assert.equal(h.read('OLL').length,1)
  data.set('godseye.op.v1.OLL','{坏')
  assert.equal(h.read('OLL').length,0)
  h.add('OLL',{id:'a',ms:1000,correct:true})
  const write=storage.setItem
  storage.setItem=()=>{throw Error('空间不足')}
  assert.equal(h.add('OLL',{id:'d',ms:2000,correct:true}),false)
  assert.deepEqual(h.read('OLL').map(r=>r.id),['d','a'],'写入失败后不能读回旧值')
  h.remove('OLL','a')
  assert.deepEqual(h.read('OLL').map(r=>r.id),['d'])
  storage.setItem=write
  assert.equal(h.add('OLL',{id:'e',ms:1,correct:true}),true)
  assert.deepEqual(new OpHistory(storage).read('OLL').map(r=>r.id),['e','d'])
  const no=()=>{throw Error('禁止存储')}
  const temp=new OpHistory({getItem:no,setItem:no})
  assert.equal(temp.add('PLL',{id:'c',ms:1,correct:true}),false)
  assert.equal(temp.read('PLL').length,1)
  assert.deepEqual(opStats([{ms:1000,correct:true},{ms:9000,correct:false},{ms:2000,correct:true}]),
    {count:3,rate:2/3,mean:1500,recent:1500,best:1000})
  assert.equal(opStats([]).rate,null)
})

test('执行段只留本题有效帧，解算期间不能重复起表，取消后晚到的结果不会入库',async()=>{
  let finish,clip
  const {s,frame,env}=setup({solve:data=>new Promise(resolve=>{finish=resolve;clip=data})})
  frame('ready','start',11)
  s.down('Space',12000);s.up('Space',12100)
  for(const stamp of [12,12.2,12.2,12.4])s.points({stamp,row:{}})
  s.down('Space',13000);frame('ready','good',13.2)
  assert.deepEqual(clip.times,[100,300])
  assert.equal(clip.before,'start')
  assert.equal(clip.after,'good')
  assert.equal(s.phase,'solving')
  assert.equal(s.down('Space',13500),false)
  s.escape()
  finish({end:'good'})
  await Promise.resolve()
  assert.equal(env.finished.length,0)
  assert.equal(s.phase,'before')
})

test('端点吻合但手序解算失败，未确认的成绩不参与正确率或平均',async()=>{
  const {s,frame,env}=setup({solve:async()=>null})
  frame('ready','start',11);run(s);frame('ready','good',22)
  await Promise.resolve()
  assert.equal(s.phase,'ready')
  assert.equal(s.before,'good')
  assert.equal(env.finished[0].uncertain,true)
  const stats=opStats(env.finished)
  assert.equal(stats.rate,null)
  assert.equal(stats.mean,null)
})

test('拍表时遮挡，双向推断的末态还需满足实测色块和模式约束',async()=>{
  for(const [end,compatible,ok] of [['good',true,true],['good',false,false],['bad',true,false]]){
    const {s,frame,env}=setup({solve:async()=>({end})})
    frame('ready','start',11);run(s)
    s.scanner.compatible=()=>compatible
    frame('pending',null,22)
    await Promise.resolve()
    assert.equal(s.phase,ok?'ready':'after')
    assert.equal(env.finished.length,ok?1:0)
    if(!ok){s.tick(25);assert.equal(s.phase,'blocked');assert.equal(s.attempt.ms,1500)}
  }
})

test('自动起表仅在正确判定后启动，沿用末态并从解算结束开始计时',async()=>{
  const {s,env,frame}=setup({autoStart:()=>true,solve:async()=>({steps:9})})
  frame('ready','initial',11)
  assert.equal(s.phase,'ready')
  run(s)
  env.now=23
  frame('ready','good',22)
  await Promise.resolve()
  assert.equal(s.phase,'running')
  assert.equal(s.attempt.start,23000)
  assert.equal(s.attempt.before,'good')
  assert.equal(s.attempt.question.id,'q1')
  assert.equal(env.finished[0].ms,1500)
  s.down('KeyA',24500)
  frame('ready','wrong',25)
  await Promise.resolve()
  assert.equal(s.phase,'ready')
  assert.equal(s.last.correct,false)
  s.solve=async()=>null
  run(s,26000,28000)
  frame('ready','good',29)
  await Promise.resolve()
  assert.equal(s.phase,'ready')
  assert.equal(s.last.uncertain,true)
  assert.equal(env.finished.length,3)
})
