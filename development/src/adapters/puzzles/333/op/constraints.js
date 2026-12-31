// 只在练习的静止端点使用。物理轴为白 U、黄 D；做公式途中不要求 F2L 成立。
import {basis,faces} from '../blind/bld-cube.js'

const D=3
const rotations=faces.flatMap((top,i)=>faces.flatMap((front,j)=>
  i%3===j%3?[]:[basis({top,front}).map]))
const centers=[4,13,22,31,40,49]
const face=i=>Math.floor(i/9)
const rim=i=>face(i)%3!==0&&i%9>=6
// PLL 只观察侧面的顶排，OLL 还观察顶面。其余位置全由约束给定。
export const variable=(i,mode)=>rim(i)||mode==='OLL'&&face(i)===D&&i!==31

// 黄白中心只确定轴，不能用反光下的白色直接断定顶底。
// 两个相邻侧面中心足以定向。中心被挡时，用已知的前两层配色选择持方。
function orientation(grid,centersOnly=false){
  const anchors=[]
  for(const i of centers){
    const row=grid.subarray(i*6,i*6+6)
    const peak=Math.max(...row)
    if(peak>.52&&row.indexOf(peak)%3!==0)anchors.push([i,row.indexOf(peak)])
  }
  const options=rotations.filter(map=>anchors.every(([i,c])=>face(map[i])===c))
  if(options.length===1)return options[0]
  if(centersOnly)return null
  let best=-Infinity,second=-Infinity,choice
  for(const map of options){
    let score=0
    for(let i=0;i<54;i++){
      const j=map[i],f=face(j)
      if(i%9===4){
        const axis=grid[i*6]+grid[i*6+D]
        score+=axis*(f%3===0?2:-2)
      }else if(f%3!==0&&!rim(j)){
        // 侧面被高光洗白时不拿它作持方依据。
        score+=grid[i*6+f]
      }
    }
    if(score>best){second=best;best=score;choice=map}
    else if(score>second)second=score
  }
  return best>=4&&best-second>=2?choice:null
}

// 只保留真实可见格的证据，不给被遮住的位置补票。末层块不含白色，
// OLL 中黄白概率相加；PLL 侧面不含黄白，过曝时等待其他格或下一帧。
export function endpointGrid(grid,mode,local=false){
  if(!grid.every(v=>Number.isFinite(v)&&v>=0))return null
  const map=orientation(grid)
  if(!map)return null
  const out=new Float32Array(324)
  for(let i=0;i<54;i++){
    const j=map[i],at=6*(local?i:j),row=grid.subarray(i*6,i*6+6)
    if(variable(j,mode)){
      out.set(row,at)
      out[at+D]=mode==='OLL'?row[0]+row[D]:0
      out[at]=0
    }else if(local||i%9===4){
      // 只校正可见的固定格，不允许它们参与末层投票或跨帧冲突检测。
      out[at+face(j)]=row.reduce((sum,v)=>sum+v,0)
    }
  }
  return out
}

// 转动途中只用侧面中心确定黄白轴，不能假设某层已经复原。
// 多帧都把黄中心读成白色时，允许第二遍搜索降低黄白区分的权重。
export function softenGlare(local){
  const copy=local.slice()
  let washed=0
  for(let base=0;base<copy.length;base+=324){
    const grid=copy.subarray(base,base+324),map=orientation(grid,true)
    if(!map)continue
    const center=6*map.indexOf(31)
    if(grid[center]>.45&&grid[center]>grid[center+D]*2)washed++
    for(let i=0;i<54;i++){
      const p=6*i,f=face(map[i]),mass=grid[p]+grid[p+D]
      if(!mass)continue
      if(i%9===4){
        if(f%3!==0)continue
        grid[p+D]=f===D?mass:0
      }else if(grid[p]>grid[p+D]){
        grid[p+D]=mass*.5
      }else continue
      grid[p]=mass-grid[p+D]
    }
  }
  return washed>=2?copy:null
}
