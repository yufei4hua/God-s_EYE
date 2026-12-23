import {applyNormalized,home,faces,invert} from '../blind/bld-cube.js'
import {charts} from './orientations.js'
import {motionTailMs} from './stop-rule.js'

// 三阶在固定中心色系下，单次外层转动（包括半转）可达的全部末态。
const moves=faces.flatMap(face=>['',"'",'2'].map(suffix=>face+suffix))
const turns=moves.map(move=>applyNormalized(home,move))
export function missingTurn(state,gate){
  const k=turns.indexOf(state)
  if(k<0)return null
  const move=invert(moves[k])
  return !gate?.corrections||gate.corrections.includes(move)?move:null
}
export const oneTurnAway=state=>turns.includes(state)
const patterns=turns.map(state=>Uint8Array.from(state,c=>faces.indexOf(c)))
const views=charts.flat()

function candidates(cells){
  const centers=cells.filter(([i])=>i%9===4)
  if(centers.length<2)return []
  const hits=new Set()
  for(const {indices} of views){
    if(!centers.every(([i,c])=>Math.floor(indices[i]/9)===c))continue
    for(const [k,pattern] of patterns.entries()){
      if(cells.every(([i,c])=>pattern[indices[i]]===c))hits.add(k)
    }
  }
  return [...hits]
}

// 只用单帧格网和画面时间。既不读取打乱和解算路径，也不假设任何不可见格的颜色。
function inspectFacelets(grid,ms){
  const cells=[],faces=[],dominant=new Set(),changed=[]
  let seen=0,bad=0,weak=0,uniform=-1,large=0
  for(let face=0;face<6;face++){
    const count=[0,0,0,0,0,0]
    let center=-1,n=0
    for(let i=0;i<9;i++){
      const base=(face*9+i)*6
      let sum=0,top=0
      for(let c=0;c<6;c++){
        sum+=grid[base+c]
        if(grid[base+c]>grid[base+top])top=c
      }
      const score=grid[base+top]
      if(score<.35||score<.70*sum)continue
      cells.push([face*9+i,top])
      if(i===4)center=top
      count[top]++;n++
    }
    if(n<2)continue
    const color=center>=0?center:count.indexOf(Math.max(...count))
    const mixed=n-count[color]
    const confused=color===1?count[4]:color===4?count[1]:0
    weak+=confused;bad+=mixed-confused
    if(n>=3&&dominant.has(color))weak++
    if(n>=3)dominant.add(color)
    if(center>=0&&mixed-confused>=2&&count[color]>=3)changed.push(color)
    if(n>=8&&center>=0&&!mixed)uniform=color
    seen+=n;large=Math.max(large,n);faces.push(n)
  }
  const multi=faces.length>=2&&seen>=9&&large>=4
  const clean=!bad&&!weak&&(multi||uniform>=0)
  const possible=seen>=12&&bad+weak>=2?candidates(cells):[]
  return {ms,seen,bad,weak,multi,uniform,changed,clean,possible}
}

// 限制首个支持帧的时刻。后续帧只能确认稳定程度或指出矛盾，不能把晚完成的动作变成成功。
export function checkStop(times,rows,project,mark){
  if(!mark||!Number.isFinite(mark.at))return null
  const limit=mark.slack
  const pictures=[]
  for(let i=times.length-1;i>=0;i--){
    const ms=(times[i]-mark.at)*1000
    if(ms< -280)break
    if(ms>limit+210)continue
    const grid=project(rows[i])
    if(grid)pictures.push(inspectFacelets(grid,ms))
  }
  pictures.reverse()
  const near=pictures.filter(x=>x.ms>=-90&&x.ms<=limit)
  const conflict=pictures.filter(x=>x.ms>=-75&&x.seen>=6&&x.bad>=2)
  const stats={version:1,frames:near.length,conflicts:conflict.length,slack:limit}
  const matches=pictures.filter(x=>x.clean&&x.ms>=-90&&x.ms<=limit+110)
  let partial=null
  for(const a of matches){
    if(a.ms>limit)break
    for(const b of matches){
      if(b.ms< -20||b.ms-a.ms<18||b.ms-a.ms>125)continue
      // 不跨越后续又出现混色的画面拼凑两张“通过”帧。
      if(pictures.some(x=>x.ms>a.ms&&x.ms<=limit+85&&x.seen>=6&&x.bad+x.weak>0))continue
      const hit={...stats,status:'match',ms:Math.round(a.ms),seen:Math.max(a.seen,b.seen)}
      if(a.multi&&b.multi)return hit
      // 仅一面清晰时，要求同一中心色从混色转为整面一致，并由整段手序独立复原。
      if(a.uniform>=0&&a.uniform===b.uniform&&pictures.some(x=>x.ms<a.ms&&x.changed.includes(a.uniform)))
        partial={...hit,partial:true}
    }
  }
  if(partial)return partial
  // 末段至少三帧支持同一转动。更晚的清晰反证（包括已完成）使候选失效。
  const earliest=mark.estimated?-180:-75
  const tail=pictures.filter(x=>x.ms>=earliest&&(x.clean||x.seen>=12&&x.bad+x.weak>=2))
  const last=tail.at(-1)
  if(last&&last.ms>=limit-15){
    const corrections=[]
    let support=0
    for(const move of last.possible){
      const start=tail.findLastIndex(x=>!x.possible.includes(move))+1
      if(tail.length-start>=3&&tail[start].ms<=limit&&last.ms-tail[start].ms>=60){
        corrections.push(invert(moves[move]))
        support=Math.max(support,tail.length-start)
      }
    }
    if(corrections.length)return {...stats,status:'plus2',support,seen:last.seen,corrections}
  }
  // 连续多帧存在明确混色。红橙易混，不凭这一种色差判 DNF。
  if(conflict.length>=3&&conflict[0].ms<=limit&&conflict.at(-1).ms>=limit-15&&
      conflict.at(-1).ms-conflict[0].ms>=60&&
      !matches.some(x=>x.ms>=conflict[0].ms)&&!near.some(x=>x.clean))
    return {...stats,status:'unsolved'}
  return {...stats,status:'pending'}
}


// 仅在停表画面不足或有混色时复核。补录中至少三帧清晰多面一致，才尝试用其辅助定位。
// 若原容差结束后仍有清楚的混色，不能把后续实际补拧当作帧延迟。
export function tailSupport(times,rows,project,mark,gate){
  if(!mark?.tailMs||!['unsolved','assumed'].includes(gate?.status))return false
  let count=0,latest,earliest
  for(let i=times.length-1;i>=0;i--){
    const ms=(times[i]-mark.at)*1000
    if(ms<=mark.slack+.001)break
    if(ms>mark.tailMs)continue
    const grid=project(rows[i])
    if(!grid)continue
    const x=inspectFacelets(grid,ms)
    if(x.multi&&x.bad>=2)return false
    if(ms<=motionTailMs||!x.clean||!x.multi||x.seen<12)continue
    latest??=ms
    earliest=ms
    count++
  }
  return count>=3&&latest-earliest>=60
}

export function confirmedInTime(trial,times,mark){
  return !!trial.ok&&!!trial.events?.length&&trial.events.every(e=>
    times[e.frame]<=mark.at+mark.slack/1000+.00001)
}
