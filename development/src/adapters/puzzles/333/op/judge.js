// OP 练习的判定核心。实体状态均为相机的 54 色 URFDLB（白U红R绿F黄D橙L蓝B），中心固定。
// 选手固定黄顶绿前执行，屏幕下方为前。虚拟题面用选手视角的局部 URFDLB 记色：
// 黄U橙R绿F白D红L蓝B。判定不看实体魔方停在哪个局面，只取前后两次实体状态之间的
// 相对贴纸置换，作用到具体角度的虚拟题面上，因此任何等价手法、宽转、中层和转体都能通过。
import {frameOf} from '../review/view-math.js'
import {fixedMoves,applyTurns,startOf} from '../review/formula-math.js'
import {faces,solved} from '../review/phases.js'
import {initialIds,inverse} from '../blind/bld-cube.js'
import physics from '../../../../vendor/min2phase.js'

export const modes=['OLL','PLL']
// 黄顶绿前：局部 i 号格对应实体 hold.indices[i] 号格，实体颜色经 toLocal 改名。
const hold=frameOf('D','F')
const side=[9,10,11,18,19,20,36,37,38,45,46,47]
const upper=new Set([0,1,2,3,4,5,6,7,8,...side])
const lower=Array.from(solved,(_,i)=>i).filter(i=>!upper.has(i))
const AUF=['','U','U2',"U'"]
const amount={'':1,'2':2,"'":3}

// min2phase 按六个中心重新命名颜色，整体换色或镜像换色都能通过 verify，所以先要求中心固定。
// 找不到对应块（如镜像角）时它会保留上次的值，因此再要求解码出的块状态能原样还原成输入。
const checker=new physics.Search()
const centered=s=>Array.from(faces).every((f,k)=>s[9*k+4]===f)
export const legal=s=>typeof s==='string'&&/^[URFDLB]{54}$/.test(s)&&centered(s)&&
  checker.verify(s)===0&&checker.cc.toFaceCube()===s
export const toLocal=physical=>Array.from(hold.indices,i=>hold.toLocal[faces.indexOf(physical[i])]).join('')
export function toPhysical(local){
  const out=Array(54)
  hold.indices.forEach((j,i)=>out[j]=hold.colors[faces.indexOf(local[i])])
  return out.join('')
}
const f2l=s=>lower.every(i=>s[i]===solved[i])
const oriented=s=>s.startsWith('UUUUUUUUU')
function finished(s,mode,strict){
  if(!f2l(s)||!oriented(s))return false
  if(mode==='OLL')return true
  if(strict)return s===solved
  for(let k=0;k<4;k++){
    if(s===solved)return true
    s=applyTurns(s,['U'])
  }
  return false
}

function library(mode){
  if(!modes.includes(mode))throw Error('练习模式应为 OLL 或 PLL')
  const cases=globalThis.GE_FORMULAS?.[mode]
  if(!Array.isArray(cases))throw Error('缺少公式库')
  return cases.filter(c=>!c.skip&&c.methods?.length)
}
// 预调与手法首个 U 合并，避免出现 U' U 这样的记法。
function withPre(k,alg){
  if(!k)return alg
  const m=alg.match(/^U(2|')?(?=\s|$)/)
  if(!m)return AUF[k]+' '+alg
  const total=(k+amount[m[1]||''])%4
  return (AUF[total]+alg.slice(m[0].length)).trim()
}

// 每题从参考手法的标准起手局面出发，再随机转动顶层作为题面角度。
// 返回的 alg 带有对应预调，执行后虚拟题面恰好完全复原（PLL 严格模式也成立）。
export function makeQuestion(mode,{randomAngle=true,id,angle,random=Math.random}={}){
  const cases=library(mode)
  const item=id==null?cases[Math.floor(random()*cases.length)%cases.length]:
    cases.find(c=>c.id===id||c.name===id)
  if(!item)throw Error('未找到局面 '+id)
  const k=Number.isInteger(angle)?((angle%4)+4)%4:randomAngle?Math.floor(random()*4)%4:0
  const alg=withPre(k,item.methods[0].alg)
  const state=startOf(alg)
  return {id:item.id,name:item.name,mode,state,alg}
}

// 实体魔方是否满足本模式前置条件：合法、黄顶绿前下前两层复原，PLL 还要求顶面全黄。
export function allowed(physical,mode){
  if(!modes.includes(mode)||!legal(physical))return false
  const s=toLocal(physical)
  return f2l(s)&&(mode==='OLL'||oriented(s))
}

// 局部视角下从 before 到 after 的位置置换：after[i]=before[map[i]]。中心固定，块颜色唯一，所以置换唯一。
export function relative(before,after){
  const a=initialIds(toLocal(before)),b=initialIds(toLocal(after)),back=inverse(a)
  return Uint8Array.from(b,id=>back[id])
}

// 只有初态和末态都满足本阶段前置条件、且虚拟题面解完才判对。条件不满足时只要两态合法，
// 仍返回 virtualEnd 供反馈。reason 为 null 或简短中文原因。
export function judge(question,before,after,{strictAUF=false}={}){
  const mode=question?.mode
  if(!modes.includes(mode)||typeof question.state!=='string'||question.state.length!==54)throw Error('题目无效')
  const canContinue=allowed(after,mode)
  if(!legal(before)||!legal(after))
    return {correct:false,canContinue,virtualEnd:null,reason:'魔方状态无效'}
  const map=relative(before,after)
  const virtualEnd=Array.from(map,i=>question.state[i]).join('')
  const solvedIt=finished(virtualEnd,mode,strictAUF)
  const reason=!allowed(before,mode)?'初态不符合'+mode+'前置条件':
    !canContinue?'末态不符合'+mode+'阶段条件':solvedIt?null:'未解开题面'
  return {correct:!reason,canContinue,virtualEnd,reason}
}

// 按黄顶绿前的相对记号执行手序，返回实体状态。支持括号、宽转、中层和转体。
export function play(physical,alg){
  if(!legal(physical))throw Error('实体状态无效')
  return toPhysical(applyTurns(toLocal(physical),fixedMoves(alg)))
}
