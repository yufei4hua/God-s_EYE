import {test} from 'node:test'
import assert from 'node:assert/strict'
import {phaseSeries,spread} from '../src/adapters/puzzles/333/review/phase-chart.js'
import {timePhases} from '../src/adapters/puzzles/333/review/phase-timing.js'

test('手速按原始计时的十分之一居中统计，包含同帧步骤，忽略起表前动作',()=>{
  const events=[-120,500,500,1499,1500,10040].map(ms=>({ms}))
  const chapters=[
    {name:'XC',start:0,end:3,steps:3},
    {name:'F2L 1',start:3,end:3,steps:0},
    {name:'PLL',start:3,end:6,steps:3},
    {name:'收尾',start:6,end:6,steps:0}
  ]
  const phases=timePhases({chapters,htm:6},events,10000,25)
  const data=phaseSeries(phases,events,10000)
  assert.equal(data.total,10040)
  assert.equal(data.windowMs,1000)
  assert.equal(data.count(0),0)
  assert.equal(data.speed(1000),3)
  assert.equal(data.speed(1001),2)
  assert.deepEqual(data.segments.map(s=>[s.i,s.type,s.a,s.b]),[
    [0,'move',0,500],[2,'pause',500,1459],[2,'move',1459,10040]
  ])
})

test('单步、收尾和无时间戳旧记录',()=>{
  const events=[{ms:700}]
  const chapters=[{name:'Cross',start:0,end:1,steps:1},{name:'收尾',steps:0}]
  const phases=timePhases({chapters,htm:1},events,13630,25)
  const data=phaseSeries(phases,events,13630)
  assert.equal(data.windowMs,1363)
  assert.equal(data.speed(700),1000/1363)
  assert.deepEqual(data.segments.map(s=>[s.type,s.ms]),[['pause',660],['move',40],['tail',12930]])
  assert.equal(phaseSeries(timePhases({chapters,htm:1},[{}],13630),[{}],13630),null)
})

test('时间轴两端密集停滞标签仍按先后顺序互相错开',()=>{
  assert.deepEqual(spread([2,4,50,91,92],9,91,20),[9,29,50,71,91])
})

test('每组 F2L 和末层公式只保留首串顶层转动的最后一步用于执行计时',()=>{
  const examples=["U U'","U U U","U' U' U'","U U2","U2 U'","U2 U2 U2"]
  for(const name of ['F2L 1','F2L 2','F2L 3','F2L 4','OLL','PLL','ZBLL']){
    for(const prefix of examples){
      const moves=("D "+prefix+" R U U' R'").split(' ')
      const events=moves.map((move,i)=>({move,ms:200*(i+1)}))
      const n=moves.length,observed=n-6
      const chapters=[{name:'Cross',start:0,end:1,steps:1},
        {name,start:1,end:n,steps:n-1},{name:'收尾',start:n,end:n,steps:0}]
      const p=timePhases({bottom:'D',htm:n,chapters},events,2000,25)
      const ch=p.chapters[1]
      assert.deepEqual(ch.observationEnds,events.slice(1,1+observed).map(e=>e.ms))
      assert.equal(ch.pauseMs,160+200*observed)
      assert.equal(ch.ms,840)
      assert.equal(ch.steps,n-1)
      assert.equal(ch.tps,5000/840)
      assert.equal(p.executionTps,6000/880)
      assert.equal(p.executionSteps,6)
      assert.equal(p.tps,n/2)
      assert.equal(p.subtotals.CF+p.subtotals.OP,n*200)
      assert.equal(p.executionMs+p.pauseMs+p.chapters.at(-1).ms,2000)
      const data=phaseSeries(p,events,2000)
      assert.equal(data.moves.length,6)
      for(const ms of ch.observationEnds)assert.equal(data.speed(ms),0)
      assert.equal(data.speed(ch.observationEnds.at(-1)+200),5)
    }
  }
})

test('白底和侧色底使用实际顶层，同帧观察步与末次对齐步均分采样间隔',()=>{
  for(const [bottom,top] of Object.entries({U:'D',D:'U',L:'R',R:'L',B:'F',F:'B'})){
    const events=[top+"'",top+'2'].map(move=>({move,ms:200}))
    const chapters=[{name:'PLL',start:0,end:2,steps:2},{name:'收尾',steps:0}]
    const p=timePhases({bottom,htm:2,chapters},events,250,25)
    assert.deepEqual(p.chapters[0].observationEnds,[180])
    assert.equal(p.pauseMs,180)
    assert.equal(p.executionMs,20)
    assert.equal(p.executionTps,50)
    assert.equal(p.chapters[0].tps,50)
    assert.deepEqual(phaseSeries(p,events,250).moves,[200])
  }
})

test('Cross、AUF、单次对齐、非顶层和公式中途的重复转动不改计时',()=>{
  for(const [name,words] of [['Cross','U U R'],['AUF','U U'],['OLL','U R U U'],['F2L 1','R R U U'],['PLL','U2']]){
    const events=words.split(' ').map((move,i)=>({move,ms:200*(i+1)}))
    const n=events.length
    const p=timePhases({bottom:'D',htm:n,chapters:[{name,start:0,end:n,steps:n}]},events,1000,25)
    assert.equal(p.pauseMs,160)
    assert.equal(p.executionSteps,n)
    assert.deepEqual(p.chapters[0].observationEnds,[])
  }
})
