import test from 'node:test'
import assert from 'node:assert/strict'
import {buildFormulas} from '../tools/formulas.mjs'
import {layerKey} from '../src/adapters/puzzles/333/review/last-layer.js'
import {applyTurns,startOf} from '../src/adapters/puzzles/333/review/formula-math.js'
import {solved} from '../src/adapters/puzzles/333/review/phases.js'

globalThis.GE_FORMULAS=buildFormulas()
const {makeQuestion,allowed,judge,play,toLocal,toPhysical,legal}=await import('../src/adapters/puzzles/333/op/judge.js')

const lib=globalThis.GE_FORMULAS
const cases=mode=>lib[mode].filter(c=>!c.skip)
const AUF=['','U','U2',"U'"]
const pre=(j,alg)=>(AUF[j]+' '+alg).trim()
const phys=q=>toPhysical(q.state)
// 实体复原态：白U红R绿F黄D橙L蓝B
const HOME=solved
function rng(seed){
  let x=seed>>>0
  return ()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/2**32)
}
// 用库中公式在实体复原态上叠加出 F2L 完好（PLL 还要顶面全黄）的随机末层。
function scrambleLL(mode,random,rounds=4){
  let s=HOME
  const pool=mode==='PLL'?cases('PLL'):[...cases('OLL'),...cases('PLL')]
  for(let i=0;i<rounds;i++){
    const c=pool[Math.floor(random()*pool.length)]
    s=play(s,pre(Math.floor(random()*4),c.methods[Math.floor(random()*c.methods.length)].alg))
  }
  return play(s,AUF[Math.floor(random()*4)])
}
const run=(q,alg,before=phys(q),opts)=>judge(q,before,play(before,alg),opts)
// 任一预调下能解即可，返回能解的预调序号。
const solvesWith=(q,alg,opts)=>[0,1,2,3].filter(j=>run(q,pre(j,alg),undefined,opts).correct)

test('坐标：黄顶绿前的局部视角与实体色轴对应',()=>{
  assert.equal(toLocal(HOME),HOME)
  assert.equal(toPhysical(HOME),HOME)
  // 局部 R 是实体 L（橙），局部 U 是实体 D（黄），局部 F 仍是实体 F（绿）。
  assert.equal(play(HOME,'R'),applyTurns(HOME,['L']))
  assert.equal(play(HOME,'U'),applyTurns(HOME,['D']))
  assert.equal(play(HOME,'F'),applyTurns(HOME,['F']))
  assert.equal(play(HOME,"L'"),applyTurns(HOME,["R'"]))
  const s=scrambleLL('OLL',rng(1),3)
  assert.equal(toPhysical(toLocal(s)),s)
  // 实体白面在下，黄面在上。
  assert(allowed(HOME,'OLL')&&allowed(HOME,'PLL'))
  assert.equal(toLocal(HOME).slice(0,9),'UUUUUUUUU')
})

test('78 个局面 × 4 个角度：题面准确、参考手法严格复原、角度各异',()=>{
  assert.equal(cases('OLL').length+cases('PLL').length,78)
  for(const mode of ['OLL','PLL'])for(const c of cases(mode)){
    const states=new Set()
    for(let angle=0;angle<4;angle++){
      const q=makeQuestion(mode,{id:c.id,angle})
      assert.deepEqual(Object.keys(q).sort(),['alg','id','mode','name','state'])
      assert.equal(q.id,c.id);assert.equal(q.name,c.name);assert.equal(q.mode,mode)
      assert.equal(layerKey(q.state,'D',mode),c.key,c.id)
      assert.equal(startOf(q.alg),q.state)
      // 题面就是参考手法起手局面转动顶层 angle 次。
      assert.equal(q.state,applyTurns(startOf(c.methods[0].alg),Array(angle).fill("U'")))
      assert(allowed(phys(q),mode),c.id)
      for(const strictAUF of [false,true]){
        const r=run(q,q.alg,undefined,{strictAUF})
        assert(r.correct,c.id+' '+angle+' '+q.alg)
        assert(r.canContinue)
        assert.equal(r.virtualEnd,solved)
      }
      assert.equal(play(phys(q),q.alg),HOME)
      states.add(q.state)
    }
    // 只有对称局面的角度会重合。
    assert(states.size>=1)
    if(['T','Ja','Jb','Ra','Rb','Aa','Ab','F','V','Y','Ga','Gb','Gc','Gd','Ua','Ub'].includes(c.name))
      assert.equal(states.size,4,c.id)
  }
})

test('预调合并进首步 U',()=>{
  // 现有参考手法都不以 U 起手，临时换成 OLL 1 的 U 起手写法。
  const base=cases('OLL').find(c=>c.id==='OLL-1')
  const method=base.methods.find(m=>/^U\s/.test(m.alg))
  assert(method)
  const saved=globalThis.GE_FORMULAS
  globalThis.GE_FORMULAS={...saved,OLL:[{...base,methods:[method]}]}
  try{
    const algs=[0,1,2,3].map(angle=>{
      const q=makeQuestion('OLL',{id:'OLL-1',angle})
      assert(!/^U\S* U/.test(q.alg),q.alg)
      assert.equal(play(phys(q),q.alg),HOME)
      assert.equal(layerKey(q.state,'D','OLL'),base.key)
      return q.alg.split(' ')[0]
    })
    assert.deepEqual(algs,['U','U2',"U'",'R'])
  }finally{globalThis.GE_FORMULAS=saved}
})

test('库中每种替代手法都在恰当预调下判对，PLL 严格时补 AUF 也判对',()=>{
  for(const mode of ['OLL','PLL'])for(const c of cases(mode))for(let angle=0;angle<4;angle++){
    const q=makeQuestion(mode,{id:c.id,angle})
    for(const {alg} of c.methods){
      const ok=solvesWith(q,alg)
      assert(ok.length,c.id+' '+angle+' '+alg)
      if(mode==='PLL'){
        // 手法可能以 x 等换握结束，回到黄顶绿前后再补 AUF：play 每次都从固定拿法开始。
        const before=phys(q),mid=play(before,pre(ok[0],alg))
        const tail=[0,1,2,3].filter(k=>judge(q,before,play(mid,AUF[k]),{strictAUF:true}).correct)
        assert.equal(tail.length,1,c.id+' '+alg)
      }
    }
  }
})

test('宽转、中层、小写记法、转体和 Rw 写法',()=>{
  const extra=[
    ['OLL','OLL-20',"r U R' U' M2 U R U' R' U' M'"],
    ['OLL','OLL-28',"r U R' U' M U R U' R'"],
    ['OLL','OLL-57',"R U R' U' M' U R U' r'"],
    ['OLL','OLL-45',"F R U R' U' F'"],
    ['OLL','OLL-45',"F (R U R' U') F'"],
    ['OLL','OLL-44',"f R U R' U' f'"],
    ['OLL','OLL-44',"Fw R U R' U' Fw'"],
    ['OLL','OLL-44',"y2 b L U L' U' b'"],
    ['OLL','OLL-43',"Fw' L' U' L U Fw"],
    ['OLL','OLL-27',"R U R' U R U2 R'"],
    ['OLL','OLL-27',"y R U R' U R U2 R' y'"],
    ['OLL','OLL-26',"y' R U2 R' U' R U' R'"],
    ['OLL','OLL-26',"L' U' L U' L' U2 L"],
    ['OLL','OLL-21',"R U2 R' U' R U R' U' R U' R'"],
    ['PLL','PLL-H',"M2 U M2 U2 M2 U M2"],
    ['PLL','PLL-H',"M2' U' M2 U2 M2 U' M2"],
    ['PLL','PLL-Z',"M' U M2 U M2 U M' U2 M2"],
    ['PLL','PLL-Ua',"M2 U M U2 M' U M2"],
    ['PLL','PLL-Ub',"M2 U' M U2 M' U' M2"],
    ['PLL','PLL-T',"R U R' U' R' F R2 U' R' U' R U R' F'"],
    ['OLL','OLL-20',"Rw U R' U' M2 U R U' R' U' M'"],
    ['OLL','OLL-28',"Rw U R' U' r' R U R U' R'"],
    ['PLL','PLL-Jb',"R U R' F' R U R' U' R' F R2 U' R'"],
    ['PLL','PLL-Aa',"x R' U R' D2 R U' R' D2 R2 x'"],
    ['PLL','PLL-Aa',"x R' U R' D2 R U' R' D2 R2"],
    ['PLL','PLL-E',"x' R U' R' D R U R' D' R U R' D R U' R' D' x"]
  ]
  for(const [mode,id,alg] of extra)for(let angle=0;angle<4;angle++){
    const q=makeQuestion(mode,{id,angle})
    assert(solvesWith(q,alg).length,id+' '+angle+' '+alg)
  }
  // 绕 y 换个面执行：转体后按新的前面重写手法，最后不回正也算对。
  const yMap={R:'F',F:'L',L:'B',B:'R',U:'U',D:'D'}
  for(const mode of ['OLL','PLL'])for(const c of cases(mode)){
    const q=makeQuestion(mode,{id:c.id,angle:2})
    const fixedOnly=q.alg.replace(/\(([^()]*)\)(2?)/g,(_,g,twice)=>' '+g+' '+(twice?g+' ':''))
    if(/[xyzMESrufdlbw]/.test(fixedOnly))continue
    const turned=fixedOnly.trim().split(/\s+/).map(m=>yMap[m[0]]+m.slice(1)).join(' ')
    for(const tail of [''," y'"]){
      const r=run(q,'y '+turned+tail,undefined,{strictAUF:true})
      assert(r.correct,c.id+' y '+turned)
    }
  }
})

test('连续多题，实体初态不复原也可判定',()=>{
  for(const mode of ['OLL','PLL'])for(let seed=1;seed<=6;seed++){
    const random=rng(seed*97)
    let before=scrambleLL(mode,random)
    let unsolved=0
    for(let round=0;round<40;round++){
      assert(allowed(before,mode))
      if(before!==HOME)unsolved++
      const q=makeQuestion(mode,{random})
      // 交替使用参考手法和替代手法，替代手法自行找预调。
      let alg=q.alg
      if(round%2){
        const c=cases(mode).find(c=>c.id===q.id),m=c.methods[round%c.methods.length].alg
        alg=pre(solvesWith(q,m)[0],m)
      }
      const after=play(before,alg)
      const r=judge(q,before,after)
      assert(r.correct,mode+' '+q.id+' '+alg)
      assert(r.canContinue)
      if(alg===q.alg){
        assert(judge(q,before,after,{strictAUF:true}).correct)
        assert.equal(r.virtualEnd,solved)
      }
      before=after
    }
    assert(unsolved>30)
  }
})

test('随机角度覆盖四个方向，可关闭随机角度',()=>{
  const seen=new Set(),random=rng(5)
  for(let i=0;i<200;i++){
    const q=makeQuestion('PLL',{id:'PLL-T',random})
    seen.add(q.state)
  }
  assert.equal(seen.size,4)
  const fixed=new Set(Array.from({length:30},()=>makeQuestion('PLL',{id:'PLL-T',randomAngle:false,random}).state))
  assert.equal(fixed.size,1)
  const ids=new Set(Array.from({length:600},()=>makeQuestion('OLL',{random}).id))
  assert.equal(ids.size,57)
  assert(!ids.has('OLL-Skip'))
  assert.equal(makeQuestion('PLL',{id:'T'}).id,'PLL-T')
  assert.throws(()=>makeQuestion('PLL',{id:'OLL-21'}))
  assert.throws(()=>makeQuestion('F2L'))
})

test('负例：错题公式、镜像、逆公式、错误角度、不动、破坏 F2L',()=>{
  // 其他局面的手法在任何预调下都不能解本题。
  for(const mode of ['OLL','PLL']){
    const list=cases(mode)
    for(const a of list){
      const q=makeQuestion(mode,{id:a.id,angle:1})
      const before=phys(q)
      const still=judge(q,before,before)
      assert(!still.correct,a.id)
      assert.equal(still.virtualEnd,q.state)
      assert(still.canContinue)
      for(const b of list){
        if(b===a)continue
        for(let j=0;j<4;j++)assert(!run(q,pre(j,b.methods[0].alg)).correct,a.id+' <- '+b.id)
      }
    }
  }
  // 题面角度必须保留：不对称局面若不做预调则不对。
  for(const [mode,id] of [['PLL','PLL-T'],['PLL','PLL-Jb'],['OLL','OLL-45'],['OLL','OLL-27']]){
    const c=cases(mode).find(c=>c.id===id),q=makeQuestion(mode,{id,angle:1})
    assert(!run(q,c.methods[0].alg).correct,id)
    assert(run(q,q.alg).correct,id)
  }
  // Sune 的镜像和逆序不能当成同一局面。
  const sune=makeQuestion('OLL',{id:'OLL-27',angle:0})
  assert(solvesWith(sune,"R U R' U R U2 R'").length)
  assert(!solvesWith(sune,"L' U' L U' L' U2 L").length)
  assert(!solvesWith(sune,"R U2 R' U' R U' R'").length)
  // PLL 严格模式：多转一次顶层只在默认模式下算对。
  const t=makeQuestion('PLL',{id:'PLL-T',angle:2})
  assert(run(t,t.alg+' U').correct)
  assert(!run(t,t.alg+' U',undefined,{strictAUF:true}).correct)
  assert(run(t,t.alg,undefined,{strictAUF:true}).correct)
  // 打乱 F2L：不对，也不能接着练。
  for(const mode of ['OLL','PLL']){
    const q=makeQuestion(mode,{id:mode==='OLL'?'OLL-1':'PLL-Y',angle:0})
    const r=run(q,q.alg+" R U R'")
    assert(!r.correct);assert(!r.canContinue)
    const r2=run(q,"R U R'")
    assert(!r2.correct);assert(!r2.canContinue)
  }
  // OLL 题解完但在 PLL 模式下不复原；PLL 题做了 OLL 公式破坏朝向后不能继续。
  const y=makeQuestion('PLL',{id:'PLL-Y',angle:0})
  const r=run(y,"F R U R' U' F'")
  assert(!r.correct);assert(!r.canContinue)
})

test('前置条件：非法状态、F2L 未好、PLL 顶面未全黄',()=>{
  assert(!allowed(HOME,'F2L'))
  assert(!allowed('',  'OLL'))
  assert(!allowed(HOME.slice(1)+'U','OLL'))
  assert(!allowed(HOME.replace('U','X'),'OLL'))
  const s=[...HOME]
  // 拧一个角：实体 UFR 角三贴纸轮换。
  ;[s[8],s[9],s[20]]=[s[9],s[20],s[8]]
  assert(!allowed(s.join(''),'OLL'))
  const e=[...HOME]
  ;[e[7],e[19]]=[e[19],e[7]]
  assert(!allowed(e.join(''),'OLL'))
  // 交换两条棱：奇偶错误。
  const p=[...HOME]
  ;[p[1],p[46],p[7],p[19]]=[p[7],p[19],p[1],p[46]]
  assert(!allowed(p.join(''),'OLL'))
  // 实体白面层（选手的底）被打乱。
  assert(!allowed(play(HOME,'D'),'OLL'))
  assert(!allowed(applyTurns(HOME,['U']),'OLL'))
  assert(allowed(play(HOME,'U'),'PLL'))
  assert(!allowed(play(HOME,'R'),'OLL'))
  const oll=toPhysical(makeQuestion('OLL',{id:'OLL-33',angle:0}).state)
  assert(allowed(oll,'OLL'));assert(!allowed(oll,'PLL'))
  // 非法状态作为 after：不判对，也不能继续。
  const q=makeQuestion('OLL',{id:'OLL-33',angle:0})
  const bad=judge(q,phys(q),e.join(''))
  assert.deepEqual(bad,{correct:false,canContinue:false,virtualEnd:null,reason:'魔方状态无效'})
  assert.throws(()=>judge({mode:'X',state:solved},HOME,HOME))
  assert.throws(()=>play(e.join(''),'R'))
})

test('回归：初态不满足前置条件时，即使做对手法也不判对，但仍给出 virtualEnd',()=>{
  const bads={
    OLL:['F','R',"R U R' U'",'D','M',"x R U R' x'"],
    PLL:['F','R',"R U R' U'",'D','M',"R U R' U R U2 R'","F R U R' U' F'"]
  }
  for(const mode of ['OLL','PLL'])for(const scramble of bads[mode]){
    const bad=play(HOME,scramble)
    assert(!allowed(bad,mode),mode+' '+scramble)
    for(const c of cases(mode))for(const angle of [0,3]){
      const q=makeQuestion(mode,{id:c.id,angle})
      for(const strictAUF of [false,true]){
        const r=judge(q,bad,play(bad,q.alg),{strictAUF})
        assert.equal(r.correct,false,mode+' '+scramble+' '+c.id)
        assert.equal(r.virtualEnd,solved)
        assert.equal(r.canContinue,false)
        assert.equal(r.reason,'初态不符合'+mode+'前置条件')
      }
    }
  }
  // 协调者复现：随机题目 + F 打乱的初态。
  const random=rng(11)
  for(const mode of ['OLL','PLL'])for(let i=0;i<50;i++){
    const bad=play(HOME,'F'),q=makeQuestion(mode,{random})
    assert.equal(judge(q,bad,play(bad,q.alg)).correct,false)
  }
  // OLL 前置满足但 PLL 不满足：OLL 局面拿去做 PLL 题。
  const oll=toPhysical(makeQuestion('OLL',{id:'OLL-27',angle:0}).state)
  const t=makeQuestion('PLL',{id:'PLL-T',angle:0})
  assert(allowed(oll,'OLL'))
  assert.equal(judge(t,oll,play(oll,t.alg)).correct,false)
  // 末态不符合：解完后又拧乱 F2L。
  for(const mode of ['OLL','PLL']){
    const q=makeQuestion(mode,{id:mode+'-'+(mode==='OLL'?'45':'Y'),angle:1})
    const r=judge(q,phys(q),play(phys(q),q.alg+" R U R'"))
    assert.equal(r.correct,false);assert.equal(r.canContinue,false)
    assert.equal(r.reason,'末态不符合'+mode+'阶段条件')
    assert.equal(typeof r.virtualEnd,'string')
    const ok=judge(q,phys(q),play(phys(q),q.alg))
    assert.equal(ok.correct,true);assert.equal(ok.reason,null)
    const miss=judge(q,phys(q),phys(q))
    assert.equal(miss.reason,'未解开题面')
  }
})

test('回归：中心必须固定，整体换色、镜像换色和镜像角均判为非法',()=>{
  const rename=(s,map)=>[...s].map(ch=>map[ch]).join('')
  const scrambled=scrambleLL('OLL',rng(3))
  // 按 y 转体重命名颜色：几何上合法，但中心不在相机约定的位置。
  const yName={U:'U',D:'D',R:'F',F:'L',L:'B',B:'R'}
  // R、L 名字互换：镜像魔方，min2phase 按中心重命名后同样会放行。
  const mirrorName={U:'U',D:'D',R:'L',L:'R',F:'F',B:'B'}
  for(const s of [HOME,scrambled])for(const map of [yName,mirrorName]){
    const odd=rename(s,map)
    assert.equal(legal(odd),false)
    for(const mode of ['OLL','PLL'])assert.equal(allowed(odd,mode),false)
    assert.throws(()=>play(odd,'R'))
    const q=makeQuestion('OLL',{id:'OLL-27',angle:0})
    const r=judge(q,odd,odd)
    assert.equal(r.correct,false);assert.equal(r.virtualEnd,null)
  }
  // 镜像角：UFR 角的 R、F 贴纸互换，颜色集合不变。先校验一个合法态，确认不会沿用上次的解码。
  const mirrorCorner=[...HOME]
  ;[mirrorCorner[9],mirrorCorner[20]]=[mirrorCorner[20],mirrorCorner[9]]
  assert(legal(scrambled))
  assert.equal(legal(mirrorCorner.join('')),false)
  // 只挪动中心（等价于整体转体但未重新标定）。
  const moved=[...HOME]
  ;[moved[13],moved[40]]=[moved[40],moved[13]]
  assert.equal(legal(moved.join('')),false)
  // 正常状态均合法。
  for(let seed=1;seed<20;seed++)assert(legal(scrambleLL('OLL',rng(seed))))
})
