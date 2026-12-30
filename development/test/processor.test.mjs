import test from 'node:test'
import assert from 'node:assert/strict'
import {Processor,LocalWorker} from '../src/core/client.js'
import {SessionLedger} from '../src/storage/ledger.js'
import {platform} from '../src/core/platform.js'

globalThis.GE_BUILD={classic:true}
const initial='URFDLB'.repeat(9),opts={model:'A'}
const file=new Blob(['fixture'])
const job=id=>({id,initial,opts,file})
const output=source=>({ok:true,info:{source},events:[{move:'R'}]})

// 精确控制消息返回顺序，验证收尾、冷启动和离线任务不会抢占彼此的会话。
function setup(t){
  const events=[],held=new Map()
  const hold=key=>{
    const gate=Promise.withResolvers()
    held.set(key,gate)
    return gate
  }
  t.mock.method(LocalWorker.prototype,'init',function(){
    return this.ready??=held.get('init')?.promise??Promise.resolve({provider:'wasm'})
  })
  t.mock.method(LocalWorker.prototype,'ask',async function(name,args){
    events.push({worker:this,name,args})
    if(held.has(name))await held.get(name).promise
    return output(name==='end'?'live':'file')
  })
  t.mock.method(LocalWorker.prototype,'frame',function(type,video,opts,stamp){
    return this.ask(type,{stamp})
  })
  const processor=new Processor({points(){},progress(){},status(){},preference:()=> 'auto'})
  return {processor,events,hold}
}

test('首帧在预热期间入队，连续两把和离线任务使用独立线程',async t=>{
  const {processor:p,events,hold}=setup(t)
  const cold=hold('init'),slow=hold('video'),end=hold('end')
  const offline=p.submit(job('import'))
  const a=p.begin(opts,29)
  p.feed(a,{},.01)
  assert.deepEqual(events.map(e=>e.name),['begin','frame'])
  cold.resolve({provider:'wasm'})
  await a.ready
  p.detach(a)
  const b=p.begin(opts,29)
  const first=p.submit({...job('first'),live:a})
  await b.ready
  p.feed(b,{},.03)
  const second=p.submit({...job('second'),live:b})
  assert.equal(new Set(events.map(e=>e.worker)).size,3)
  assert.match(p.begin(opts,29).error.message,/收尾/)
  end.resolve()
  for(const answer of await Promise.all([first,second]))assert.equal(answer.info.source,'live')
  assert(p.offlineBusy)
  slow.resolve()
  assert.equal((await offline).info.source,'file')
  assert(!p.busy)
})

test('跳帧过多但手序已复原时不等待录像封装，帧队列有上限',async t=>{
  const {processor:p,hold}=setup(t)
  const frame=hold('frame')
  const run=p.begin(opts,29)
  for(let i=0;i<100;i++)p.feed(run,{},i/29)
  assert.equal(run.unread,platform.inferenceQueue)
  assert.equal(run.drops,100-platform.inferenceQueue)
  frame.resolve()
  const result=await p.submit({...job('live'),live:run,file:new Promise(()=>{})})
  assert(result.reviewNeeded)
  assert.equal(result.info.source,'live')
  assert(!p.busy)
})

test('实时异常保留原因，离线复查排队和取消不影响下一把',async t=>{
  const {processor:p,hold}=setup(t)
  const slow=hold('video')
  const a=p.begin(opts,29)
  a.error=Error('测试异常')
  const task=p.submit({...job('fallback'),live:a})
  await a.ready
  const review=p.submit({...job('review:x'),review:true})
  p.cancel('review:x')
  await assert.rejects(review,/已取消/)
  const b=p.begin(opts,29)
  const next=await p.submit({...job('next'),live:b})
  assert.equal(next.info.source,'live')
  slow.resolve()
  const fallback=await task
  assert.match(fallback.fallback,/测试异常/)
  assert.equal(fallback.info.source,'file')
})

test('复查只能补充对应结果，不覆盖手序、不复活已删除记录',async()=>{
  const store=new SessionLedger()
  const row={record_id:'r',mode:'standard',analysis:'ready',jobStarted:1,result:{reviewRequested:true,events:[{move:'R'}]}}
  await store.insert(row)
  assert(await store.addReview('r',1,{same:false}))
  assert.deepEqual((await store.get('r')).result.events,row.result.events)
  await store.update('r',{jobStarted:2})
  assert(!await store.addReview('r',1,{same:true}))
  await store.remove('r')
  assert(!await store.addReview('r',2,{same:true}))
})

test('跳过等待封装的录像后立即处理下一把，移除排队任务不影响实时识别',async t=>{
  const {processor:p,events}=setup(t)
  const pending=Promise.withResolvers()
  const first=p.submit({...job('first'),file:pending.promise})
  const second=p.submit(job('second'))
  const review=p.submit({...job('review:r'),review:true})
  const live=p.begin(opts,29)
  assert.deepEqual(p.videoJobs.map(j=>j.recordId),['first','second','r'])
  const skip=new DOMException('跳过','AbortError')
  p.cancel('second',skip)
  await assert.rejects(second,e=>e===skip)
  p.cancel('first',skip)
  await assert.rejects(first,e=>e===skip)
  assert.equal((await review).info.source,'file')
  assert.equal(p.live,live)
  assert.equal((await p.submit({...job('live'),live})).info.source,'live')
  pending.resolve(file)
  assert.equal(events.filter(e=>e.name==='video').length,1)
  assert(!p.busy)
})

test('自动任务共用绝对截止时间，排队、等录像、实时收尾均能取消，手动重算不受影响',async t=>{
  const {processor:p,hold}=setup(t)
  const pending=new Promise(()=>{})
  const {autoSolveMs,solveTimeout}=await import('../src/core/client.js')
  assert.equal(autoSolveMs,30000)
  const manual=p.submit({...job('manual'),file:pending})
  const deadline=()=>performance.now()+35
  const expired=promise=>assert.rejects(promise,e=>e===solveTimeout)
  await expired(p.submit({...job('queued'),deadline:deadline()}))
  assert.deepEqual(p.videoJobs.map(j=>j.id),['manual'])
  p.cancel('manual')
  await assert.rejects(manual,/取消/)
  await expired(p.submit({...job('capture'),file:pending,deadline:deadline()}))
  const live=p.begin(opts,29)
  await expired(p.submit({...job('expired'),live,deadline:performance.now()-1}))
  assert(!p.busy)
  const run=p.begin(opts,29)
  const gate=hold('end')
  const timer=setTimeout(()=>gate.resolve(),75)
  t.mock.method(LocalWorker.prototype,'close',()=>gate.resolve())
  await expired(p.submit({...job('end'),live:run,deadline:deadline()}))
  clearTimeout(timer)
  assert(!p.busy)
  assert.equal((await p.submit(job('again'))).info.source,'file')
})

test('排队前的必要解算抢占低优先级复查，未触碰现场任务',async t=>{
  const {processor:p}=setup(t)
  const live=p.begin(opts,29)
  const check=p.submit({...job('review:r'),review:true,file:new Promise(()=>{})})
  const next=p.submit(job('next'))
  await assert.rejects(check,/优先处理/)
  assert.equal((await next).info.source,'file')
  assert.equal(p.live,live)
  p.cancelLive()
})
