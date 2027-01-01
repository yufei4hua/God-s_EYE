import test from 'node:test'
import assert from 'node:assert/strict'
import {buildFormulas} from '../tools/formulas.mjs'
import {aggregateOp,selectRange} from '../src/station/formula-stats.js'
import {opMethod} from '../src/adapters/puzzles/333/review/formula-samples.js'
import {fixedMoves} from '../src/adapters/puzzles/333/review/formula-math.js'

const library=buildFormulas()
const camera=alg=>fixedMoves(alg).map(m=>({move:'DLFURB'['URFDLB'.indexOf(m[0])]+m.slice(1)}))

test('OP 手输和相机按执行路径归类，允许预调和不同持方',()=>{
  for(const family of ['OLL','PLL'])for(const item of library[family])for(const method of item.methods){
    assert.equal(opMethod(item,null,method.alg).grip,method.grip)
    const actual=opMethod(item,camera('U '+method.alg))
    const known=item.methods.filter(m=>m.match===method.match)
    assert.equal(actual.grip,known[0].grip)
    assert.equal(actual.equivalent,known.length>1)
  }
})

test('OP 独立分组、按实际步数加权，错误和未确认仅计次数，旧参考公式不算执行证据',()=>{
  const item=library.PLL.find(c=>c.methods.length>=2)
  const [first,other]=item.methods
  const row={caseId:item.id,correct:true,alg:first.alg,timing:{observationMs:600,executionMs:1200,steps:12}}
  const rows=[
    {...row,correct:false},{...row,correct:false,uncertain:true},row,
    {...row,method:{grip:other.grip},timing:{observationMs:400,executionMs:2800,steps:16}},
    {...row,method:{grip:other.grip},timing:null}
  ]
  const stats=aggregateOp(library,'PLL',rows).PLL
  assert.equal(stats.cases.length,21)
  assert.equal(aggregateOp(library,'OLL',rows).OLL.cases.length,57)
  assert.equal(aggregateOp(library,'OLL',rows).OLL.count,0)
  const c=stats.cases.find(x=>x.id===item.id)
  assert.equal(c.n,5)
  assert.deepEqual(c.practice,{correct:3,uncertain:1})
  assert.equal(c.timed,2)
  assert.equal(c.exec.mean,2)
  assert.equal(c.pause.mean,.5)
  assert.equal(c.total.mean,2.5)
  assert.equal(c.tps,7)
  assert.equal(c.methods[0].grip,other.grip)
  assert.equal(c.methods[0].n,2)
  assert.equal(c.methods[0].timed,1)
  assert.equal(c.methods.find(m=>m.grip===first.grip).n,0)
  const recent=selectRange(rows,{range:'n',count:2})
  assert.equal(aggregateOp(library,'PLL',recent).PLL.cases.find(x=>x.id===item.id).timed,0)
})
