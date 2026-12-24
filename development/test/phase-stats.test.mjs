import test from 'node:test'
import assert from 'node:assert/strict'
import {phaseHistory,phaseFields,phaseBands,comparePhase} from '../src/station/phase-stats.js'

function row(i){
  const step=(name,group,ms,pauseMs,end)=>({name,group,ms,pauseMs,steps:1,end,start:end-1})
  const chapters=[step('Cross','CF',1200+i,200,1),
    ...[1,2,3,4].map(j=>step('F2L '+j,'CF',600+100*j+i,100*j+i,j+1)),
    step('OLL','OP',1100+i,240+i,6),step('PLL','OP',1600+i,200+i,7),step('AUF',null,180+i,60,8)]
  return {record_id:'r'+i,num:i,stopped_at:i,duration_ms:10000+i,result:{ok:true,phases:{
    timed:true,chapters,subtotals:{CF:5800+i*9,OP:3140+i*4}}}}
}
function skip(ch){Object.assign(ch,{steps:0,start:ch.start,end:ch.start,ms:null,pauseMs:null})}
const find=(r,i,slot='execution')=>phaseFields(r.result.phases).find(f=>f.i===i&&f.slot===slot)
const close=(a,b)=>assert(Math.abs(a-b)<1e-8,a+' vs '+b)
test('四对混合统计，整把排除，均值和总体标准差按有效样本计算',()=>{
  const a=row(0),b=row(100),c=row(200)
  const h=phaseHistory([c,b,a])
  assert.equal(h.all.cross.n,3);assert.equal(h.all.cross.mean,1300)
  close(h.all.cross.std,Math.sqrt(20000/3))
  const s=h.excluding(c.record_id)
  assert.deepEqual(s.cross,{n:2,mean:1250,std:50})
  assert.equal(s.f.n,8)
  close(s.f.mean,900);close(s.f.std,Math.sqrt(15000))
  assert.equal(s.fPause.n,8);assert.equal(s.fPause.mean,300)
  assert.equal(h.all.f.n,12)
  assert.equal(comparePhase(find(c,0),s,3).kind,'')
  assert.equal(comparePhase(find(c,0),s,2.5).kind,'slow')
  assert.equal(comparePhase(find(a,0),h.excluding(a.record_id),2).kind,'fast')
  const points=phaseBands(h.entries,2)
  assert.equal(points[0].row.num,0)
  assert.equal(points[2].stats.f.n,8)
  assert.equal(points[2].stats.f.mean,1000)
})
test('XC、XXC 和 XXXC 按对数叠加均值与方差，不污染十字、单对或 CF',()=>{
  const s=phaseHistory([row(0),row(100)]).all
  for(let n=1;n<=3;n++){
    const r=row(200),ch=r.result.phases.chapters
    ch[0].name='X'.repeat(n)+'C'
    for(let i=1;i<=n;i++)skip(ch[i])
    const c=comparePhase(find(r,0),s,1)
    close(c.mean,1250+n*900);close(c.std,Math.sqrt(2500+n*15000))
    const {cross,f,fPause,cf,op}=phaseHistory([r]).all
    assert.equal(cross,null);assert.equal(cf,null);assert.equal(f.n,4-n);assert.equal(fPause.n,4-n)
    assert.equal(op.n,1)
    assert.equal(find(r,0,'subtotal').sample,false)
  }
})
test('同时归位的两对或三对仅比较一次停滞，初态已有不并入下一对',()=>{
  const s=phaseHistory([row(0),row(100)]).all
  for(let n=2;n<=3;n++){
    const r=row(150),ch=r.result.phases.chapters
    for(let j=2;j<=n;j++){skip(ch[j]);ch[j].end=ch[1].end}
    assert.equal(comparePhase(find(r,1),s,1).mean,900*n)
    close(comparePhase(find(r,1),s,1).std,Math.sqrt(n*15000))
    assert.equal(comparePhase(find(r,1,'pause'),s,1).mean,300)
    const h=phaseHistory([r]).all
    assert.equal(h.f.n,4-n);assert.equal(h.fPause.n,4-n)
    assert.equal(h.cf,null);assert.equal(h.cross.n,1)
  }
  const r=row(0)
  skip(r.result.phases.chapters[1])
  assert.deepEqual(find(r,2).keys,['f'])
  assert.equal(phaseHistory([r]).all.f.n,3)
})
test('ZBLL、跳过、零停滞及异常成绩，样本不足或标准差为零不高亮',()=>{
  const r=row(0),ch=r.result.phases.chapters
  ch[5].name='ZBLL';ch[5].ms=2700;ch[1].pauseMs=0
  skip(ch[6]);skip(ch[7])
  const s=phaseHistory([r,{...row(50),dnf:true},{...row(100),estimated:true},
    {...row(150),wrong:true},{...row(200),stopCheck:{status:'plus2'}}]).all
  assert.deepEqual(find(r,5).keys,['o','p'])
  assert.equal(s.op,null);assert.equal(s.o,null);assert.equal(s.auf,null)
  assert.equal(s.fPause.mean,225)
  assert.equal(comparePhase(find(r,0),s,.5),null)
  assert.equal(comparePhase(find(r,0),phaseHistory([r,r]).all,.5),null)
})
