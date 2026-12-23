import {el,icon} from '../../../../station/art.js'
import {FACES,shading,timedPose,firstSlot} from './model-state.js'
import {renderer} from './model-renderer.js'

const names={U:'白',F:'绿',R:'红',D:'黄',L:'橙',B:'蓝'}
export function modelPage(box,screen,events,times,states,phases,media,changed){
  const sample=timedPose(events,times)
  // 末态的中心色决定当前选手视角下该转哪一面，提示不加入时间轴。
  const missing=phases?.unfinished?.missing
  const side=missing&&Array.from(FACES).find((_,i)=>states.at(-1)[i*9+4]===missing[0])
  const finish=side?'还差 '+side+missing.slice(1)+' · +2':phases?'已复原':'回放结束'
  const bar=el('div','model-tabs'), group=el('div','mode')
  group.setAttribute('role','group');group.setAttribute('aria-label','复盘视图')
  const original=el('button','',media?'原片':'展开图'), model=el('button','','模型魔方')
  group.append(original,model)
  const tools=el('div','model-tools')
  const shade=el('button','model-switch','阴影'), lamp=el('i')
  lamp.setAttribute('aria-hidden','true')
  shade.append(lamp)
  const reset=el('button','icon')
  reset.title='重置视角';reset.setAttribute('aria-label',reset.title);reset.append(icon('refresh'))
  tools.append(shade,reset)
  bar.append(group,tools)
  const panel=el('div','model-view')
  const status=el('div','model-caption')
  const step=el('strong'),peek=el('span')
  status.append(step,peek)
  const legend=el('div','model-legend')
  for(const [key,label] of [['active','进行中'],['normal','原色'],['waiting','待复原']]){
    const item=el('span',key,label);item.prepend(el('i'));legend.append(item)
  }
  const help=el('span','model-help','拖动旋转 · 滚轮缩放')
  panel.append(status,legend,help)
  box.append(bar,screen,panel)
  const bottom=phases?.relative?'D':phases?.bottom||'D'
  let active=false,dim=false,scene,at=0,force=0,view='D'
  let last=-1,oldAmount=-1
  try{dim=localStorage.getItem('godseye.modular.model.shadow')==='1'}catch{}
  const preset=el('button','model-orient')
  if(bottom!=='D')tools.prepend(preset)
  function applyView(){
    preset.textContent=names[view]+'底'
    preset.title=view==='D'?'按分段底色查看':'改为白顶绿前'
    // 相对手序已经换算到选手坐标。固定观察左前角，首对槽位不再改变初始取景。
    const slot=view==='D'?'LF':firstSlot(phases)
    panel.dataset.bottom=view
    panel.dataset.frontSlot=slot||''
    scene?.reset(view,slot)
  }
  function home(){view='D';applyView()}
  function draw(){
    if(!active||!scene)return
    const [i,amount]=sample(at,force)
    if(i===last&&amount===oldAmount)return
    oldAmount=amount;last=i
    const {levels,next,upcoming}=shading(states[i],i,phases,events.length)
    const shaded=dim&&levels.some(level=>level!==1)
    legend.hidden=!shaded;help.hidden=shaded
    const move=events[i]?.move
    panel.dataset.turn=move||''
    panel.dataset.step=String(i)
    step.textContent=events[i]?.setup?'起手调整':i===events.length?finish:next?.name||'手序回放'
    if(next?.slot)step.textContent+=' · '+next.slot
    peek.textContent=dim&&upcoming?'下一对 '+upcoming.slot:move?'下一步 '+(events[i].label||move):''
    scene.render({state:states[i],levels:shaded?levels:null,move,amount,reverseHalf:events[i]?.displayQuarter?.endsWith("'")})
  }
  function select(on){
    const switched=on!==active
    active=on;tools.hidden=panel.hidden=!on;screen.hidden=on
    original.setAttribute('aria-pressed',String(!on));model.setAttribute('aria-pressed',String(on))
    if(on&&!scene){scene=renderer(panel);home()}
    shade.setAttribute('aria-pressed',String(dim))
    last=-1;draw()
    if(switched)changed?.(active)
  }
  reset.onclick=home
  preset.onclick=()=>{view=view==='D'?phases.bottom:'D';applyView()}
  original.onclick=()=>select(false)
  model.onclick=()=>select(true)
  shade.onclick=()=>{
    dim=!dim
    try{localStorage.setItem('godseye.modular.model.shadow',dim?'1':'0')}catch{}
    select(true)
  }
  select(!media)
  return {
    get active(){return active},
    select,
    relabel(){last=-1;draw()},
    tick(t,index){at=t;force=index;draw();return active?last:null},
    close(){scene?.close()}
  }
}
