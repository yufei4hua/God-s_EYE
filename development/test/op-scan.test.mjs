import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import physics from '../src/vendor/min2phase.js'
import {OpScanner} from '../src/adapters/puzzles/333/op/scan.js'
import {home,faces,pieces} from '../src/adapters/puzzles/333/blind/bld-cube.js'

globalThis.GE_PHASES=JSON.parse(readFileSync(new URL('../src/data/phases.json',import.meta.url)))
const {rotations}=GE_PHASES
// 保留全魔方扫描器的独立回归。OP 练习只用下方的硬约束模式。
const strictScan=mode=>new OpScanner(mode,{assumeF2L:false})
const play=(state,alg)=>alg.split(' ').filter(Boolean).reduce((s,m)=>physics.applyMove(s,m),state)
// 换成黄顶持方的物理记号：绕 x2，U/D、F/B 互换。
const flip=alg=>alg.replace(/[UDFB]/g,c=>'DUBF'['UDFB'.indexOf(c)])
const sune=flip("R U R' U R U2 R'"),sexy=flip("F R U R' U' F'")
const tperm=flip("R U R' U' R' F R2 U' R' U' R U R' F'"),uperm=flip("R U' R U R U R U' R' U' R2")
function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32}}
function lastLayer(rand,mode){
  let s=home
  const algs=mode==='PLL'?[tperm,uperm]:[sune,sexy,tperm,uperm]
  for(let i=0;i<12;i++)s=play(s,algs[Math.floor(rand()*algs.length)]+' '+['','D','D2',"D'"][Math.floor(rand()*4)])
  return s
}
// 局部坐标随机持方，只露出指定的面。局部格 i 对应物理格 rot[i]。
function shot(state,view,{hide=[],rand=()=>.5,noise=0,swap={}}={}){
  const grid=new Float32Array(324),rot=rotations[Math.floor(rand()*24)]
  for(let i=0;i<54;i++){
    const j=rot[i]
    if(!view.includes(faces[Math.floor(j/9)])||hide.includes(j))continue
    const conf=.95-noise*rand(),c=faces.indexOf(swap[j]??state[j])
    for(let k=0;k<6;k++)grid[i*6+k]=k===c?conf:(1-conf)/5
  }
  return grid
}
function run(scanner,list,start=0,step=.1){
  let result
  list.forEach((g,i)=>{result=scanner.add(g,start+i*step)})
  return result
}
// 噪声下不约束恰好第几帧确认，但途中任何 ready 都必须准确。
function until(scanner,state,make,start,limit=20){
  let r
  for(let i=0;i<limit;i++){
    r=scanner.add(make(),start+i*.1)
    if(r.status==='ready'){assert.equal(r.state,state);return r}
    assert.equal(r.status,'pending',r.hint)
  }
  return r
}
const times=(n,f)=>Array.from({length:n},f)
const round=(state,opts={},n=4)=>['DFR','DBL','DFR'].flatMap(v=>times(n,()=>shot(state,v,opts)))

test('两种模式都能从多视角恢复合法末层，单视角不会提前确认',()=>{
  const rand=rng(7),kinds=new Set()
  for(const mode of ['OLL','PLL'])for(let n=0;n<60;n++){
    const state=lastLayer(rand,mode),opts={rand,noise:.35},s=strictScan(mode)
    const front=run(s,times(12,()=>shot(state,'DFR',opts)))
    assert.equal(front.status,'pending')
    assert(!('state' in front)&&/整体转动/.test(front.hint))
    const r=until(s,state,()=>shot(state,'DBL',opts),2)
    assert.equal(r.status,'ready',r.hint)
    assert.equal(r.state,state)
    // 噪声格证据不足时不计入，首次确认的格数不固定。无噪声时五面除中心外恰好 40 格。
    assert(r.seen<=40)
    const clean=run(strictScan(mode),round(state,{rand}))
    assert.equal(clean.state,state)
    assert.equal(clean.seen,40)
    kinds.add(state)
  }
  assert(kinds.size>60)
})
test('手指遮挡少量格时用合法性推断，遮挡过多时等待',()=>{
  const rand=rng(9)
  const back=pieces.filter(p=>p.length===3&&p.includes(33)||p.length===2&&p.includes(34)).flat()
  const fingers=[...pieces.find(p=>p.length===3&&p.includes(0)),12,21,37]
  for(const mode of ['OLL','PLL'])for(let n=0;n<40;n++){
    const state=lastLayer(rand,mode)
    // 一个末层角和一条末层棱从未露出，未看白色面时仍有另一种合法解释。看到白色面后可推断。
    const s=strictScan(mode),first=run(s,round(state,{rand,hide:back}))
    assert.equal(first.status,'pending')
    assert(!('state' in first)&&/白色面/.test(first.hint),first.hint)
    const r=until(s,state,()=>shot(state,'UFR',{rand,hide:back}),1.3)
    assert.equal(r.status,'ready',r.hint)
    // 白层角和末层角各挡一格，其余贴纸足以直接推断。
    const direct=run(strictScan(mode),round(state,{rand,hide:[9,33]}))
    assert.equal(direct.status,'ready',direct.hint)
    assert.equal(direct.state,state)
    // 中层棱挡一格时，FR、UF、UR 三循环只与一格可见读色矛盾，要补看白色面。
    const one=strictScan(mode)
    assert.equal(run(one,round(state,{rand,hide:[12]})).status,'pending')
    assert.equal(until(one,state,()=>shot(state,'UFR',{rand,hide:[12]}),1.3).status,'ready')
    // 三条中层棱各挡一格则有歧义（反例见下）。看到白色面后，这三条棱循环互换
    // 仍只与一格读色矛盾，不足以定论。再露出其中一格才确认。
    const f=strictScan(mode),hide=[21,39,12],before=run(f,round(state,{rand,hide}))
    assert.equal(before.status,'pending')
    assert.match(before.hint,/白色面/)
    assert.equal(run(f,times(8,()=>shot(state,'UFR',{rand,hide})),1.3).status,'pending')
    assert.equal(until(f,state,()=>shot(state,'UFR',{rand,hide:[21,39]}),2.2).status,'ready')
    assert.equal(run(strictScan(mode),round(state,{rand,hide:[...back,...fingers]})).status,'pending')
  }
  // UF 与 FR、UL 与 FL 各对换一次：合法，且上述遮挡下的可见格与前两层完好时完全相同。
  const a=[...home];a[7]='R';a[12]='U';a[3]='F';a[21]='U'
  const broken=a.join(''),s=strictScan('OLL'),hide=[21,39,12]
  for(let i=9;i<54;i++)if(!hide.includes(i))assert.equal(broken[i],home[i])
  assert.equal(run(s,round(broken,{rand,hide})).status,'pending')
  for(let i=0;i<8;i++)assert.notEqual(s.add(shot(broken,'UFR',{rand,hide}),1.3+i*.1).status,'ready')
  const exposed=run(s,times(8,()=>shot(broken,'UFR',{rand})),2.2)
  assert.equal(exposed.status,'invalid',exposed.hint)
  // 只看末层，没有前两层证据。
  const lower=pieces.filter(p=>!p.some(i=>i>26&&i<36)).flat()
  assert.equal(run(strictScan('OLL'),round(home,{hide:lower})).status,'pending')
})
test('黄色面不全黄时 PLL 报前置错误，OLL 正常返回真实状态',()=>{
  const rand=rng(3)
  let count=0
  for(let n=0;n<60;n++){
    const state=lastLayer(rand,'OLL')
    if(state.slice(27,36)==='DDDDDDDDD')continue
    count++
    const pll=run(strictScan('PLL'),round(state,{rand,noise:.2}))
    assert.equal(pll.status,'invalid',pll.hint)
    assert.match(pll.hint,/OLL/)
    assert.equal(run(strictScan('OLL'),round(state,{rand,noise:.2})).state,state)
  }
  assert(count>30)
})
test('前两层被破坏时绝不返回 ready，稳定确认后报 invalid',()=>{
  const rand=rng(5),algs=['R',"L'",'F2','U','B',"R D R'","F' D F","R D R' D'","R D R' D R D2",'R2 L2',"R U R' U'",
    sune.slice(0,-3),tperm.slice(0,-3)]
  for(const mode of ['OLL','PLL'])for(const alg of algs)for(let n=0;n<5;n++){
    const state=play(lastLayer(rand,mode),alg)
    let r
    const s=strictScan(mode)
    round(state,{rand,noise:.2}).forEach((g,i)=>{r=s.add(g,i*.1);assert.notEqual(r.status,'ready',alg)})
    assert.equal(r.status,'invalid',alg+' '+r.hint)
  }
})
test('只坏三条棱且关键格未露出时，不把唯一可见的差异当成红橙误读',()=>{
  // UB、BR、BL 三棱循环，露出的只有 L3 一格红色。
  const a=[...home];a[1]='L';a[14]='U';a[39]='R'
  const state=a.join(''),s=strictScan('OLL')
  for(const [i,g] of round(state,{hide:[14]},8).entries()){
    const r=s.add(g,i*.1)
    assert.notEqual(r.status,'ready')
  }
  for(let i=0;i<20;i++)assert.notEqual(s.add(shot(state,'UBL'),2.5+i*.1).status,'ready')
})
test('拧角、翻棱和单独对换不会被补成合法状态',()=>{
  const rand=rng(21),last=pieces.filter(p=>p.some(i=>i>26&&i<36))
  for(const mode of ['OLL','PLL'])for(const p of last){
    const a=[...lastLayer(rand,mode)],colors=p.map(i=>a[i])
    p.forEach((i,k)=>{a[i]=colors[(k+1)%p.length]})
    const r=run(strictScan(mode),round(a.join(''),{rand}))
    assert.equal(r.status,'invalid',p.join()+' '+r.hint)
  }
  for(const p of pieces.filter(p=>!last.includes(p))){
    const a=[...home],colors=p.map(i=>a[i])
    p.forEach((i,k)=>{a[i]=colors[(k+1)%p.length]})
    assert.notEqual(run(strictScan('OLL'),round(a.join(''),{rand})).status,'ready')
  }
  // DF 与 DR、DR 与 DL 单独对换，后者的侧面差异全是红橙。
  for(const [x,y] of [[25,16],[16,43]]){
    const s=[...home];[s[x],s[y]]=[s[y],s[x]]
    assert.notEqual(run(strictScan('PLL'),round(s.join(''))).status,'ready')
  }
})
test('红橙互混用合法性消歧，稳定错读和多处冲突则等待',()=>{
  const state=lastLayer(rng(12),'PLL'),other={R:'L',L:'R'}
  const hit=[15,16,17,24,25,26,42,43,44,51,52,53].filter(i=>other[state[i]])
  const swap={[hit[0]]:other[state[hit[0]]]}
  let n=0
  const mixed=['DFR','DBL','DFR'].flatMap(v=>times(8,()=>shot(state,v,{swap:n++%4===1?swap:{}})))
  assert.equal(run(strictScan('PLL'),mixed).state,state)
  const all=Object.fromEntries(hit.map(i=>[i,other[state[i]]]))
  assert.notEqual(run(strictScan('PLL'),round(state,{swap:all})).status,'ready')
  // 白色层棱块稳定读成白色，可能真是翻棱，不能当反光忽略。
  const glare=run(strictScan('OLL'),round(home,{swap:{19:'U'}}))
  assert.equal(glare.status,'pending')
  assert.match(glare.hint,/白色面/)
})
test('单帧异常不影响结论，首帧异常也会被多数帧排除',()=>{
  const rand=rng(17),state=lastLayer(rand,'OLL'),bad=play(state,'R F D')
  for(const place of [0,1,3,5,7]){
    const list=round(state,{rand})
    list.splice(place,0,shot(bad,place<4?'DFR':'DBL',{rand}))
    const r=run(strictScan('OLL'),list)
    assert.equal(r.status,'ready',place+' '+r.hint)
    assert.equal(r.state,state)
  }
  const s=strictScan('OLL')
  run(s,round(state,{rand}))
  assert.equal(s.add(shot(bad,'DFR',{rand}),2).status,'pending')
  assert.equal(run(s,times(2,()=>shot(state,'DFR',{rand})),2.1).state,state)
})
test('扫描中拧动会淘汰旧视角，过期证据不与新画面拼接',()=>{
  const rand=rng(41),s=strictScan('PLL'),before=play(home,tperm),after=play(before,'D')
  assert.equal(run(s,round(before,{rand})).state,before)
  const results=times(8,(_,i)=>s.add(shot(after,'DFR',{rand}),1.3+i*.1))
  assert(results.every(r=>r.status==='pending'))
  assert.equal(run(s,times(5,()=>shot(after,'DBL',{rand})),2.2).state,after)
  // 旧正面和拧动后的背面没有重叠侧面，也不能拼成合法状态。
  const split=strictScan('PLL')
  run(split,times(6,()=>shot(home,'DFR',{rand})))
  assert.notEqual(run(split,times(6,()=>shot(play(home,'D'),'DBL',{rand})),.7).status,'ready')
  // 离开画面过久，单靠之后的背面不能确认。
  const old=strictScan('PLL')
  run(old,times(6,()=>shot(home,'DFR',{rand})))
  assert.equal(run(old,times(6,()=>shot(home,'DBL',{rand})),4).status,'pending')
})
test('空画面、坏数据、重复时间戳不累积证据',()=>{
  const s=strictScan('OLL'),g=shot(home,'DFR')
  assert.equal(s.add(null,0).seen,0)
  assert.equal(s.add(new Float32Array(324),.1).status,'pending')
  assert.equal(s.add(new Float32Array(324).fill(NaN),.2).status,'pending')
  assert.equal(s.add(new Float32Array(12),.3).status,'pending')
  for(let i=0;i<20;i++)s.add(g,.4)
  s.add(g,.1);s.add(g,NaN)
  assert.equal(s.seen,0)
  s.add(g,.5)
  assert.equal(s.seen,24)
  assert.throws(()=>strictScan('F2L'))
})
test('连续扫描保持实时',()=>{
  const s=strictScan('OLL'),rand=rng(8),state=lastLayer(rand,'OLL')
  const views=['DFR','DRB','DBL','DLF','UFR','UBL']
  const list=times(600,(_,i)=>shot(state,views[Math.floor(i/20)%6],{rand,noise:.3}))
  const start=performance.now()
  const r=run(s,list,0,.085)
  const ms=(performance.now()-start)/list.length
  assert.equal(r.state,state)
  assert(ms<12,'平均 '+ms+' 毫秒')
})

test('练习模式用单个视角识别末层，不要求露出背面或白底',()=>{
  const rand=rng(141)
  for(const mode of ['OLL','PLL'])for(const view of ['DFR','DRB','DBL','DLF']){
    for(let i=0;i<60;i++){
      const state=lastLayer(rand,mode),scanner=new OpScanner(mode)
      const r=run(scanner,times(5,()=>shot(state,view,{rand,noise:.15})),0,.033)
      assert.equal(r.state,state,mode+' '+view+' '+r.hint)
    }
  }
})
test('高帧率下两个侧面中心被手指挡住，前两层可以辅助定位',()=>{
  const rand=rng(5)
  for(const mode of ['OLL','PLL']){
    const s=new OpScanner(mode),state=lastLayer(rand,mode)
    const r=run(s,times(18,()=>shot(state,'DFR',{hide:[13,22],noise:.2,rand})),0,1/120)
    assert.equal(r.state,state)
  }
})

test('练习时黄白读反、前两层反光，仍须还原相同末层并可与解算末态核对',()=>{
  const rand=rng(413)
  for(const mode of ['OLL','PLL'])for(const view of ['DFR','DRB','DBL','DLF']){
    for(let n=0;n<18;n++){
      const state=lastLayer(rand,mode),scanner=new OpScanner(mode)
      let r
      for(let f=0;f<7;f++){
        const swap={}
        for(let i=0;i<54;i++){
          if(state[i]==='D')swap[i]='U' // 包含中心和侧面的黄色
          if(i%9!==4&&Math.floor(i/9)%3&&i%9<6)swap[i]=f%2?'U':'D'
          if(mode==='PLL'&&i>=27&&i<36&&i!==31)swap[i]='URFLB'[f%5]
        }
        r=scanner.add(shot(state,view,{rand,swap}),f/30)
        assert.notEqual(r.status,'invalid')
        if(r.status==='ready')assert.equal(r.state,state)
      }
      assert.equal(r.state,state,mode+' '+view)
      assert.ok(scanner.compatible(state))
    }
  }
})

test('PLL 可以只靠两个侧面顶排和中心解出，固定颜色不充当缺失证据',()=>{
  const rand=rng(89),state=lastLayer(rand,'PLL')
  const s=new OpScanner('PLL')
  const hide=Array.from({length:54},(_,i)=>i).filter(i=>i%9<6&&i%9!==4)
  assert.equal(run(s,times(6,()=>shot(state,'FR',{rand,hide}))).state,state)
  const hidden=new OpScanner('PLL')
  const r=run(hidden,times(8,()=>shot(state,'DFR',{rand,hide:[15,16,17,24,25,26]})))
  assert.equal(r.status,'pending')
  assert.equal(r.seen,0)
})
