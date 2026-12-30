import {FRAMES,HOME,advance,opposite,permutation,relativeRE} from './view-math.js'
import {faces,solved,canonical} from './phases.js'
import {initialIds,invert,reframe} from '../blind/bld-cube.js'

export function words(alg){
  // 括号标出连贯动作，组后的 2 表示重复。只在计算时消去半转方向。
  const expanded=alg.replace(/\(([^()]*)\)(2?)/g,(_,group,twice)=>{
    if(!group.trim())throw Error('公式分组为空')
    return ' '+group+' '+(twice?group+' ':'')
  }).trim()
  if(!expanded)return []
  return expanded.split(/\s+/).map(token=>{
    const word=token.replace(/[’′]/g,"'").replace(/(?:2'|'2)$/,'2').replace(/3$/,"'")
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
    // canonical 在同轴段内把 U 排在 D 前，末尾追加的 AUF 可能落在倒数第二位。
    const last=core.length-(core.at(-1)?.[0]==='D'?2:1)
    if(core[last]?.[0]==='U')core.splice(last,1)
    return {local,core,key:core.join(' ')}
  })
}
export const matchKey=(moves,bottom='D')=>variants(moves,bottom).map(v=>v.key).sort()[0]

// 保留左右手、宽转、中层及中途转体。同一路径下忽略偏航、回正和顶层调整。
export function gripKey(tokens){
  const steps=[]
  for(const word of tokens){
    if(!steps.length&&/^(?:y|U)[2']?$/.test(word))continue
    if(word===steps.at(-1)&&!word.endsWith('2')&&!/^[xyz]/.test(word)){
      steps.pop()
      steps.push(word.replace("'",'')+'2')
    }else steps.push(word)
  }
  while(steps.length&&/^[xyz]/.test(steps.at(-1)))steps.pop()
  if(/^U[2']?$/.test(steps.at(-1))&&steps.reduce(advance,HOME).top==='U')steps.pop()
  // 相邻对面外层可同时拨动，采集顺序不区分手法。
  for(let i=1;i<steps.length;i++){
    const a=steps[i-1],b=steps[i]
    if(/^[DLB][2']?$/.test(a)&&/^[URF][2']?$/.test(b)&&opposite(a[0])===b[0]){
      steps[i-1]=b
      steps[i]=a
    }
  }
  return steps.join(' ')
}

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
