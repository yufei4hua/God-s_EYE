import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildFormulas} from '../tools/formulas.mjs'
import {FRAMES,relativeTurn,fromCenters,opposite} from '../src/adapters/puzzles/333/review/view-math.js'
import {identity,faceOf} from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {analyze,solved,faces} from '../src/adapters/puzzles/333/review/phases.js'
import {layerKey,signature} from '../src/adapters/puzzles/333/review/last-layer.js'
import {words,fixedMoves,startOf,diagramState,topPermutation,matchKey} from '../src/adapters/puzzles/333/review/formula-math.js'
import {recognize} from '../src/adapters/puzzles/333/review/formula-samples.js'
import {aggregate,orderCases,selectRange,formulaCache} from '../src/station/formula-stats.js'
import physics from '../src/vendor/min2phase.js'

const json=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)))
globalThis.GE_PHASES=json('../src/data/phases.json')
const lib=buildFormulas(),items=Object.values(lib).flat(),index=new Map(items.map(c=>[c.key,c]))
const byId=id=>items.find(c=>c.id===id)
const t=byId('PLL-T').methods[0].alg
const auf=['','U','U2',"U'"]
const read=r=>recognize(r,index)
const turn=(s,m)=>physics.applyMove(s,m)
const rotate=(s,g)=>Array.from(g.indices,i=>g.toLocal[faces.indexOf(s[i])]).join('')
const close=(a,b)=>assert(Math.abs(a-b)<1e-9,a+' != '+b)

async function record(alg,gate=null){
  const events=fixedMoves(alg).map((move,i)=>({move,ms:200+i*100}))
  const initial=startOf(alg),duration=events.length*100+250
  if(gate)events.pop()
  const phases=await analyze(initial,events,duration,'D',undefined,25,gate)
  return {record_id:'one',mode:'standard',initial,duration_ms:duration,stopCheck:gate,result:{ok:true,events,phases}}
}

// 独立于手法的标准样本，按 csTimer scramble_333_edit.js 的 oll_map / pll_map
// 核对后转换为 URFDLB 格号和九宫格目标位置。样本不参与构建或运行。
const pieces=[[8,9,20],[6,18,38],[0,36,47],[2,45,11],[5,10],[7,19],[3,37],[1,46]]
test('80 个独立标准局面、24 种持方、前后 AUF、旧对比索引兼容',()=>{
  const standards=json('./fixtures/ll-standard.json')
  assert.equal(index.size,80)
  for(const [family,examples] of Object.entries(standards)){
    for(const [name,layout] of Object.entries(examples)){
      const item=byId(family+'-'+name),s=[...solved]
      for(const piece of pieces){
        if(family==='OLL'){
          const i=piece.findIndex(j=>layout.includes(j))
          assert(i>=0)
          piece.forEach((v,k)=>s[piece[(k+i)%piece.length]]=solved[v])
        }else{
          const source=pieces.find(p=>p[0]===+layout[piece[0]])
          piece.forEach((v,k)=>s[v]=solved[source[k]])
        }
      }
      const state=s.join('')
      assert.equal(signature(state,'D',family),item.skip?null:item.key)
      for(const frame of FRAMES){
        let q=rotate(state,frame)
        for(let i=0;i<4;i++){
          assert.equal(layerKey(q,frame.toLocal[3],family),item.key,item.id)
          q=turn(q,frame.toLocal[0])
        }
      }
    }
  }
  assert.equal(layerKey(turn(solved,'F'),'D','OLL'),null)
})

test('每条公式经原版分段、固定轴和相对轴独立复算，图标对应具体手法',async()=>{
  for(const item of items)for(const m of item.methods){
    const alg=m.alg,state=diagramState(item.name,alg)
    const actual=words(alg).reduce(relativeTurn,identity)
    const fixed=Array.from(fromCenters(actual).reverse,i=>faceOf(actual[i])).join('')
    assert.equal(fixed,fixedMoves(alg).reduce(turn,solved),alg)
    assert.equal(layerKey(state,'D',item.family),item.key,alg)
    const final=fixedMoves(alg).reduce(turn,state)
    assert(auf.some(u=>(u?turn(final,u):final)===solved),alg)
    const row=await record([...fixedMoves(alg),...fixedMoves(item.family==='OLL'?t:'')].join(' '))
    const sample=await read(row)
    assert.equal(sample[item.family].id,item.id,alg)
    assert.equal(sample[item.family].method.match,m.match,alg)
    for(const pre of auf)for(const post of auf){
      const adjusted=pre+' '+fixedMoves(alg).join(' ')+' '+post
      assert.equal(layerKey(startOf(adjusted),'D',item.family),item.key,adjusted)
      assert.equal(matchKey(fixedMoves(adjusted)),m.match,adjusted)
    }
  }
  const source=json('../src/data/formulas.json')
  source.Aa.algorithms[0]=t
  assert.throws(()=>buildFormulas(source),/局面不符/)
  for(const a of ["x y z Rw r' E S2 M' u2 l B'","x2 U R' Fw2 D y' M2 Uw S"]){
    const actual=words(a).reduce(relativeTurn,identity)
    assert.equal(Array.from(fromCenters(actual).reverse,i=>faceOf(actual[i])).join(''),fixedMoves(a).reduce(turn,solved))
  }
})

test('独立枚举 216 个合法朝向和 288 个同奇偶性排列，对照理论权重和两组 Skip',()=>{
  const perms=a=>a.length?a.flatMap(n=>perms(a.filter(x=>x!==n)).map(p=>[n,...p])):[[]]
  const parity=a=>a.reduce((s,n,i)=>s+a.slice(i+1).filter(x=>x<n).length,0)%2
  const bins=new Map()
  function count(s,f){
    const key=layerKey(s.join(''),'D',f)
    assert(index.has(key))
    bins.set(key,(bins.get(key)||0)+1)
  }
  const choices=perms([0,1,2,3])
  for(const c of choices)for(const e of choices)if(parity(c)===parity(e)){
    const s=[...solved]
    pieces.forEach((p,i)=>p.forEach((v,j)=>s[v]=solved[pieces[i<4?c[i]:4+e[i-4]][j]]))
    count(s,'PLL')
  }
  for(let n=0;n<216;n++){
    const s=[...solved]
    let value=n
    for(const group of [pieces.slice(0,4),pieces.slice(4)]){
      const base=group[0].length
      let sum=0
      group.forEach((piece,i)=>{
        const shift=i===3?(base-sum%base)%base:value%base
        if(i!==3)value=Math.floor(value/base)
        sum+=shift
        piece.forEach((v,j)=>s[piece[(j+shift)%base]]=solved[v])
      })
    }
    count(s,'OLL')
  }
  for(const item of items)close(bins.get(item.key)/(item.family==='OLL'?216:288),item.theory)
  for(const list of Object.values(lib))close(list.reduce((s,d)=>s+d.theory,0),1)
  close(byId('OLL-Skip').theory,1/216)
  close(byId('PLL-Skip').theory,1/72)
})

test('OLL 忽略顶层排列，G 的两组三循环在相同方向互逆',()=>{
  for(const o of lib.OLL)for(const p of lib.PLL){
    const s=startOf([o,p].flatMap(c=>fixedMoves(c.methods[0]?.alg||'')).join(' '))
    assert.equal(layerKey(s,'D','OLL'),o.key)
  }
  for(const [a,b] of [['Ga','Gb'],['Gc','Gd']]){
    const get=n=>byId('PLL-'+n).methods.map(m=>{
      const p=topPermutation(diagramState(n,m.alg))
      for(const group of [[0,2,6,8],[1,3,5,7]]){
        assert.equal(group.filter(i=>p[i]!==i).length,3)
        assert(group.every(i=>p[p[p[i]]]===i))
      }
      return p
    })[0]
    const x=get(a),y=get(b)
    // 以各自的实际起手方向绘图，转到同一正面后互逆。
    assert(FRAMES.filter(g=>g.top==='U').some(g=>
      y.every((j,i)=>x[g.indices[j]]===g.indices[i])))
  }
})

test('频率、独立执行和计时分开统计，双 Skip、AUF、ZBLL、+2 和不可靠样本',async()=>{
  const both=await read(await record("R U R' U2"))
  assert.equal(both.OLL.id,'OLL-Skip')
  assert.equal(both.PLL.id,'PLL-Skip')
  const single=await record("F R U R' U' F' U'")
  assert.equal((await read(single)).PLL.id,'PLL-Skip')
  const z=await record("R U R' U R U2 R'")
  const ch=z.result.phases.chapters
  ch[5].name='ZBLL'
  assert.deepEqual(await read(z),{OLL:{id:'OLL-27'}})
  const plus=await read(await record(t,{status:'plus2'}))
  assert.equal(plus.PLL.id,'PLL-T')
  assert(!plus.PLL.timing&&!plus.PLL.method)
  const r=await record(t)
  for(const flag of [{dnf:true},{wrong:true},{demo:true},{stopCheck:{status:'unsolved'}}])assert.equal(await read({...r,...flag}),null)
  r.result.phases.ambiguous=true
  r.result.phases.manual=false
  assert.equal(await read(r),null)
  r.result.phases.manual=true
  const normal=await read(r)
  delete r.result.events[0].ms
  const legacy=await read(r)
  assert(legacy.PLL.method&&!legacy.PLL.timing)
  const stats=aggregate(lib,[normal,legacy,both,await read(z),plus])
  assert.equal(stats.OLL.count,5)
  assert.equal(stats.PLL.count,4)
  const d=stats.PLL.cases.find(c=>c.name==='T')
  assert.equal(d.n,3);assert.equal(d.timed,1);assert.equal(d.exec.std,0)
  assert.equal(d.frequency,.75)
  const empty=aggregate(lib,[])
  assert.equal(empty.OLL.cases.length,58)
  assert(empty.PLL.cases.every(c=>!c.timed&&!c.n&&!c.frequency))
})

test('保留已验证的公式首尾、去除重复调整和记号差异，排除撤销手序',async()=>{
  const item=byId('PLL-Jb')
  const alg=item.methods[0].alg
  const r=await record("U U' U2 "+alg+' U')
  const sample=(await read(r)).PLL
  assert.equal(sample.method.alg,alg)
  const ch=r.result.phases.chapters.find(c=>c.name==='PLL')
  assert.equal(sample.timing.steps,ch.steps-2)
  assert.equal(sample.timing.pause,ch.pauseMs/1000)
  assert.equal(sample.timing.exec,ch.ms/1000)
  const undo=await record("R R' "+t)
  assert(!(await read(undo)).PLL.method)
  assert.equal(matchKey(fixedMoves("r U R' U' r' F R F'")),matchKey(fixedMoves("Rw U R3 U' Rw' F R F'")))
  const base=await record(t)
  for(const g of FRAMES){
    const row=structuredClone(base)
    row.initial=rotate(row.initial,g)
    row.result.phases.bottom=opposite(g.toLocal[0])
    for(const e of row.result.events)e.move=g.toLocal[faces.indexOf(e.move[0])]+e.move.slice(1)
    assert.equal((await read(row)).PLL.method.alg,t)
  }
})

test('总体标准差、加权 TPS、手法排序、优先练习、日期及缓存失效',async()=>{
  const [a,b]=byId('PLL-T').methods
  const sample=(method,pause,exec,steps)=>({PLL:{id:'PLL-T',method,timing:{pause,exec,total:pause+exec,steps}}})
  const list=[sample(a,1,2,13),sample(a,2,1,14),sample(b,1.5,1.5,15),sample(b,1.5,1.5,14)]
  const get=()=>aggregate(lib,list).PLL.cases.find(c=>c.name==='T')
  const d=get()
  assert.equal(d.total.std,0)
  close(d.pause.std,Math.sqrt(.125))
  close(d.tps,56/6)
  assert.equal(d.methods[0].alg,b.alg)
  assert.equal(d.gain,null)
  list.push(sample(a,1,4,14))
  close(get().gain,.4)
  assert.equal(get().methods[0].alg,a.alg)
  assert.equal(orderCases(aggregate(lib,list).PLL.cases,'tps')[0].name,'T')
  const rows=Array.from({length:110},(_,i)=>({stopped_at:+new Date(2026,1,15-i,23,59,59)}))
  assert.equal(selectRange(rows,{range:'100'}).length,100)
  assert.equal(selectRange(rows,{range:'n',count:5}).length,5)
  assert.equal(selectRange(rows,{range:'date',from:'2026-02-14',to:'2026-02-15'}).length,2)
  let calls=0
  const cache=formulaCache(lib,(...args)=>{calls++;return recognize(...args)})
  const collect=rows=>cache.collect(rows,()=>true,()=>{})
  const r=await record(t)
  await collect([r]);await collect([structuredClone(r)])
  assert.equal(calls,1)
  const alt=await record(b.alg)
  assert.equal((await collect([alt])).PLL.cases.find(c=>c.name==='T').methods[0].alg,b.alg)
  assert.equal((await collect([{...alt,dnf:true}])).PLL.count,0)
  const changed=structuredClone(alt);changed.result.phases.bottom='F'
  assert.equal((await collect([changed])).PLL.count,0)
  cache.prune([])
  assert.equal((await collect([])).PLL.count,0)
  await collect([r]);assert.equal(calls,5)
})

test('相对记号的事件边界保留，M2 只占一次真实事件，x 转体不计步',async()=>{
  for(const name of ['PLL-H','PLL-Aa','PLL-V']){
    const m=byId(name).methods[0],events=words(m.alg).map((move,i)=>({move,ms:100+i*100}))
    const chapters=[{name:'OLL',start:0,end:0,steps:0},{name:'PLL',start:0,end:events.length,steps:events.length}]
    const r={initial:startOf(m.alg),duration_ms:2300,result:{ok:true,events,phases:{bottom:'D',chapters}}}
    const result=await read(r)
    assert.equal(result.PLL.id,name)
    assert.equal(result.PLL.method.alg,m.alg)
    assert.equal(result.PLL.timing.steps,m.referenceSteps)
    assert.equal(r.result.phases.timed,undefined)
  }
})

test('未收录但有效的手序、重复观察与负时间、不完整分段和旧版边界',async()=>{
  const a=await record("F R U R' U' F' "+t)
  const b=await record("F R U R' U' F' "+t+" U'")
  for(const e of a.result.events)e.ms-=1000
  assert(!(await read(a)).OLL.timing)
  const timing=await read(b)
  delete b.result.phases.executionSteps
  assert.deepEqual(await read(b),timing)
  b.result.phases.chapters[6].start++
  assert.equal(await read(b),null)
  // 以 Aa 后接 Ub 作为一个复合置换，不能仅按净效果并入库手法。
  const alt=await record(['Aa','Ub'].flatMap(n=>fixedMoves(byId('PLL-'+n).methods[0].alg)).join(' '))
  const sample=(await read(alt)).PLL
  assert(sample.method)
  const item=byId(sample.id)
  assert(!item.methods.some(m=>m.match===sample.method.match))
  assert.equal(layerKey(startOf(sample.method.alg),'D','PLL'),item.key)
})

test('GAN 与 J Perm 覆盖全部非 Skip 局面，消除起手偏航，保留转体、重复组与半转方向',()=>{
  const methods=items.flatMap(c=>c.methods)
  for(const [source,count] of [['GAN',80],['J Perm',152]]){
    // J Perm 两条 Ub 仅有 R3 与 R' 的记号区别。
    assert.equal(methods.filter(m=>m.source.includes(source)).length,count)
    for(const c of items.filter(c=>!c.skip)){
      assert(c.methods.some(m=>m.source.includes(source)),c.id)
      assert(c.methods[0].source.includes('GAN'))
      assert.equal(new Set(c.methods.map(m=>m.grip)).size,c.methods.length)
    }
  }
  assert(methods.every(m=>!words(m.alg)[0].startsWith('y')))
  assert.deepEqual(words("(R'2 u M2')2"),['R2','Uw','M2','R2','Uw','M2'])
  assert.throws(()=>words('(U R'),/记号无效/)
  const [right,left]=byId('PLL-Aa').methods
  assert.equal(right.alg,"x' R2 D2 (R' U' R) D2 (R' U R')")
  assert.equal(right.match,left.match)
  assert.notEqual(right.grip,left.grip)
  // J Perm 原表从同一张图用 y2 换到右手。删掉 y2 后必须按右手起手重画。
  assert.equal(startOf('y2 '+right.alg),startOf(left.alg))
  assert.notEqual(diagramState('Aa',right.alg),diagramState('Aa',left.alg))
  const ga=byId('PLL-Ga').methods
  assert.equal(ga[0].alg,"(R2 u R') (U R' U' R u') (R'2 F' U F)")
  assert(ga.some(m=>m.match===ga[0].match&&m.alg.includes(" y' ")))
})

test('Ga 消步和 Aa 左右手等价时优先 GAN，保留原始时间与步数；明确手法只计一次',async()=>{
  for(const [name,alg] of [
    ['Ga',"F2 D R' U R' U' R2 R' D' F2 L' U L"],
    ['Aa',"x L2 D2 L' U' L D2 L' U L' x'"]
  ]){
    const c=byId('PLL-'+name)
    const row=await record(alg),saved=structuredClone(row)
    const sample=await read(row)
    assert.equal(sample.PLL.method.alg,c.methods[0].alg)
    assert(sample.PLL.method.equivalent)
    assert.equal(sample.PLL.timing.steps,fixedMoves(alg).length)
    assert.deepEqual(row,saved)
    const alt=c.methods.find(m=>m.match===c.methods[0].match&&m!==c.methods[0])
    const events=words("y2 "+alt.alg).map((move,i)=>({move,ms:100+i*100}))
    const chapters=[{name:'OLL',start:0,end:0,steps:0},{name:'PLL',start:0,end:events.length,steps:events.length}]
    const exact=await read({initial:startOf("y2 "+alt.alg),duration_ms:2300,result:{ok:true,events,phases:{bottom:'D',chapters}}})
    assert.equal(exact.PLL.method.alg,alt.alg)
    const stats=aggregate(lib,[exact,exact,sample]).PLL.cases.find(x=>x.id===c.id)
    assert.equal(stats.methods[0].alg,alt.alg)
    assert.equal(stats.methods[0].n,2)
    assert.equal(stats.methods[0].equivalentCount,0)
    assert.equal(stats.methods[1].equivalentCount,1)
    assert.equal(stats.methods.reduce((n,m)=>n+m.n,0),3)
  }
})

test('从相机持方判别 Aa 左右手，即使 x 换握已在阶段开始前完成',async()=>{
  const {packPose}=await import('../src/adapters/puzzles/333/vision/view-evidence.js')
  const {advance,HOME,viewBasis,mul}=await import('../src/adapters/puzzles/333/review/view-math.js')
  const methods=byId('PLL-Aa').methods
  for(const m of methods){
    const row=await record(m.alg)
    row.cameraSide='backLeft'
    for(const e of row.result.events)e.sec=e.ms/1000
    const frame=advance(HOME,words(m.alg)[0])
    const pose=mul(viewBasis(row.cameraSide,27),frame.rows)
    const times=Array.from({length:36},(_,i)=>i/30)
    row.result.viewTrace=packPose(times.flatMap(()=>[...pose,1]),times)
    const sample=await read(row)
    assert.equal(sample.PLL.method.alg,m.alg)
    assert(!sample.PLL.method.equivalent)
  }
})
