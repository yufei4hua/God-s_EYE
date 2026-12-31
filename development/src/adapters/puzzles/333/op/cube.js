// 使用复盘魔方的三维贴纸坐标和视角。题目已按黄顶绿前换轴，直接投影局部 URFDLB。
import {FACELETS,modelBasis,add,dot,cross} from '../review/model-state.js'
import {formulaColors} from '../../../../station/formula-icon.js'

const camera=modelBasis('D',Math.PI/6,Math.PI/6)
const sides=['L','B','F','R','U']
// 将看不到的面平移到轮廓外，保留从相机方向看到的贴纸顺序。
const offsets={L:[-1.12,-.29],B:[.5,-.88]}
const corners=[[-1,-1],[1,-1],[1,1],[-1,1]]
function quad({pos,n,face},size,inside=false){
  const center=add(pos,n,.5),u=n[1]?[1,0,0]:[0,1,0],v=cross(u,n)
  const [dx,dy]=!inside&&offsets[face]||[0,0]
  return corners.map(([a,b])=>{
    const point=add(add(center,u,a*size),v,b*size)
    const [x,y,z]=camera.map(axis=>dot(point,axis))
    const k=100/(1-.052*z)
    return [x*k+dx*100,-y*k+dy*100].map(Math.round)
  })
}
const panels=sides.map(face=>{
  const cells=FACELETS.filter(c=>c.face===face)
  return {face,ghost:!!offsets[face],body:quad(cells[4],1.5),
    tiles:cells.map(c=>({i:c.index,points:quad(c,.441)}))}
})
// 从正面的透明缝隙能看到背后贴纸的内侧。底面留在本体内部。
const inner=FACELETS.filter(c=>'LBD'.includes(c.face)).map(c=>({i:c.index,points:quad(c,.455,true)}))
const points=panels.flatMap(p=>p.body)
const range=k=>[Math.min(...points.map(p=>p[k]))-5,Math.max(...points.map(p=>p[k]))+5]
const [x,x1]=range(0),[y,y1]=range(1)
const viewBox=[x,y,x1-x,y1-y].join(' ')

function svg(tag,attributes){
  const el=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value)
  return el
}

// 静止题面共用几何，出题时只需改变颜色，无需新建 WebGL 上下文。
export function opCube(state){
  const root=svg('svg',{class:'op-cube',viewBox,role:'img','aria-label':'三维魔方，正面朝前，左面投影在左侧，背面投影在上方',
    'stroke-linejoin':'round'})
  for(const {face,ghost,body,tiles} of panels){
    if(face==='F'){
      const back=svg('g',{opacity:'.64','aria-hidden':'true'})
      for(const {i,points} of inner)back.append(svg('polygon',{points:points.join(' '),fill:formulaColors[state[i]]}))
      root.append(back)
    }
    const panel=svg('g',{'data-face':face})
    if(ghost)panel.setAttribute('opacity','.66')
    else panel.append(svg('polygon',{points:body.join(' '),fill:'#0b1019','fill-opacity':'.68'}))
    for(const {i,points} of tiles){
      const fill=formulaColors[state[i]]
      const tile=svg('polygon',{points:points.join(' '),fill,stroke:fill,'stroke-width':2})
      panel.append(tile)
    }
    root.append(panel)
  }
  return root
}
