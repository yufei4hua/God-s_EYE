import {FRAMES,HOME,advance,opposite,permutation,relativeRE} from './view-math.js'
import {faces,solved,canonical} from './phases.js'
import {initialIds,invert,reframe} from '../blind/bld-cube.js'

export function words(alg){
  if(!alg.trim())return []
  return alg.trim().split(/\s+/).map(token=>{
    const word=token.replace(/[’′]/g,"'").replace(/2'$/,'2').replace(/3$/,"'")
      .replace(/^[urfdlb]/,f=>f.toUpperCase()+'w')
    if(!relativeRE.test(word))throw Error('公式记号无效 '+token)
    return word
  })
}

// 把相对记号还原为相机存储的固定色轴动作。宽转等价于转体加对面转动，
// 中层等价于转体加两个外层反向补偿。逐步跟随中心变换，不把转体计步。
export function fixedSteps(tokens){
  let frame=HOME
  return tokens.map(m=>{
    const moves=[]
    const a=m[0],slice=({M:'L',E:'D',S:'F'})[a]
    const add=word=>moves.push(reframe(word,frame.colors))
    if(slice){
      add(invert(slice+m.slice(1)))
      add(opposite(slice)+m.slice(1))
    }else if(m[1]==='w')add(opposite(a)+m.slice(2))
    else if(faces.includes(a))add(m)
    frame=advance(frame,m)
    return moves
  })
}
export const fixedMoves=alg=>fixedSteps(words(alg)).flat()

// 只做贴纸置换。历史手序最后必须精确回到 54 格复原态。
export function applyTurns(state,moves){
  for(const m of moves){
    const map=permutation(m)
    let next=''
    for(let i=0;i<54;i++)next+=state[map[i]]
    state=next
  }
  return state
}
// AUF 总是在原顶层，即便手法以 x 或 z 的换握结束。
export function startOf(alg,post=''){
  const moves=fixedMoves(alg)
  if(post)moves.push(post)
  return applyTurns(solved,moves.reverse().map(invert))
}
export const topPermutation=s=>Array.from(initialIds(s).slice(0,9))

// 只在同轴内合并可交换的动作，不按末态合并不同手序。
// 忽略两端顶层调整的键仅用于查找同 Case 下已经验证过的公式。
export function variants(moves,bottom){
  const top=opposite(bottom)
  return FRAMES.filter(g=>g.top===top).map(g=>{
    const local=moves.map(m=>g.toLocal[faces.indexOf(m[0])]+m.slice(1))
    const normalized=canonical(local)
    const core=normalized.slice()
    if(core[0]?.[0]==='U')core.shift()
    if(core.at(-1)?.[0]==='U')core.pop()
    return {local,core,key:core.join(' ')}
  })
}
export const matchKey=(moves,bottom='D')=>variants(moves,bottom).map(v=>v.key).sort()[0]

const auf=['','U','U2',"U'"]
// 图标保留具体手法的起手角度。只选择解完后的 AUF 来确定箭头指向。
export function diagramState(name,alg){
  if(!alg)return solved
  if(name.startsWith('OLL'))return startOf(alg)
  let best,least=Infinity
  for(const post of auf){
    const state=startOf(alg,post),p=topPermutation(state)
    if(/^G[a-d]$/.test(name)&&![[0,2,6,8],[1,3,5,7]].every(ids=>
      ids.filter(i=>p[i]!==i).length===3&&ids.every(i=>p[p[p[i]]]===i)))continue
    const count=p.filter((j,i)=>j!==i).length
    if(count<least){best=state;least=count}
  }
  if(!best)throw Error('未找到标准置换 '+name+' '+alg)
  return best
}
