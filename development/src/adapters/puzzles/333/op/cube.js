import {FACES,modelBasis,NORMAL,dot} from '../review/model-state.js'
import {formulaColors} from '../../../../station/formula-icon.js'

// 贴纸按本地 URFDLB 顺序放在六个平面上。浏览器对整个立方体做三维变换，
// 切题只换颜色。两个半透明投影使用同一相机，随视角跟踪当前背向镜头的侧面。
const turns=['rotateX(90deg)','rotateY(90deg)','rotateY(0deg)','rotateX(-90deg)','rotateY(-90deg)','rotateY(180deg)']
const rad=Math.PI/180
const clampPitch=p=>Math.max(-85,Math.min(85,p))
function layer(name,parent){
  const node=document.createElement('div')
  node.className=name
  parent.append(node)
  return node
}
function panel(parent){
  const face=layer('op-face',parent)
  for(let i=0;i<9;i++)face.append(document.createElement('span'))
  return face
}
function locate(face,i){
  face.dataset.face=FACES[i]
  face.style.setProperty('--plane',turns[i])
}
function paint(face,state){
  const start=9*FACES.indexOf(face.dataset.face)
  for(let i=0;i<9;i++)face.children[i].style.backgroundColor=formulaColors[state[start+i]]
}

export function opCube(parent,saved,remember){
  const root=layer('op-cube',parent)
  root.tabIndex=0
  root.setAttribute('role','img')
  root.setAttribute('aria-label','三维魔方，拖动调整视角。未计时时也可用方向键调整，Home 键复位')
  const projections=layer('op-projections',root)
  const ghosts=[panel(projections),panel(projections)]
  const solid=layer('op-solid',root)
  const faces=Array.from(FACES,(_,i)=>{
    const face=panel(solid)
    locate(face,i)
    return face
  })
  let yaw=Number.isFinite(saved?.yaw)?saved.yaw:30
  let pitch=Number.isFinite(saved?.pitch)?clampPitch(saved.pitch):30
  let state,drag
  function rotate(){
    root.style.setProperty('--orbit','rotateX('+(-pitch)+'deg) rotateY('+(-yaw)+'deg)')
    const [right,,eye]=modelBasis('D',yaw*rad,pitch*rad)
    // 分别选取左右轴、前后轴上远离观察者的那一面。接近棱线时淡出，避免翻面跳变。
    for(const [k,ghost] of ghosts.entries()){
      const near=k+1,depth=dot(NORMAL[near],eye)
      const i=depth>=0?near+3:near
      if(ghost.dataset.face!==FACES[i]){
        locate(ghost,i)
        if(state)paint(ghost,state)
      }
      const horizontal=dot(NORMAL[i],right)
      const vertical=(1-horizontal*horizontal)*Math.cos(pitch*rad)
      ghost.style.setProperty('--dx',1.22*horizontal)
      ghost.style.setProperty('--dy',-1.32*vertical*Math.sign(pitch))
      ghost.style.opacity=.66*Math.min(1,Math.abs(depth)*6,Math.abs(pitch)/12)
    }
  }
  function save(){
    yaw=(yaw%360+360)%360
    remember({yaw,pitch})
  }
  function reset(){
    yaw=pitch=30
    rotate();save()
  }
  function cancel(){
    if(drag&&root.hasPointerCapture(drag.id))root.releasePointerCapture(drag.id)
    drag=null
  }
  root.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||drag)return
    e.preventDefault()
    root.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,
      speed:150/Math.max(180,root.clientWidth)}
  }
  root.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!drag.moved&&Math.hypot(dx,dy)<2)return
    drag.moved=true
    yaw=drag.yaw-dx*drag.speed
    pitch=clampPitch(drag.pitch+dy*drag.speed)
    rotate()
  }
  root.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return
    const d=drag
    drag=null
    if(d.moved)save()
  }
  root.onpointercancel=root.onlostpointercapture=cancel
  root.onkeydown=e=>{
    const d={ArrowLeft:[2,0],ArrowRight:[-2,0],ArrowUp:[0,-2],ArrowDown:[0,2]}[e.key]
    if(!d&&e.key!=='Home')return
    e.preventDefault()
    if(!d)return reset()
    yaw+=d[0];pitch=clampPitch(pitch+d[1])
    rotate();save()
  }
  rotate()
  return {root,reset,cancel,show(next,sample){
    root.hidden=false
    root.classList.toggle('op-sample',sample)
    if(next===state)return
    state=next
    for(const face of [...faces,...ghosts])paint(face,state)
  }}
}
