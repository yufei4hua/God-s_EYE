import {reviewDock} from './review-dock.js'
import {$, el, icon, icons} from '../station/art.js'
export {$,el,icon,icons}
export const toast=message=>{
  clearTimeout(toast.timer)
  const owner=document.querySelector('dialog:modal')||document.body
  if($('toast').parentNode!==owner)owner.append($('toast'))
  $('toast').textContent=message
  $('toast').hidden=false
  toast.timer=setTimeout(()=>$('toast').hidden=true,4300)
}
export const btn=(label,fn,style='light')=>{
  const b=el('button',style,label)
  b.type='button'
  b.onclick=async e=>{
    try{await fn(e)}
    catch(error){toast(error.message)}
  }
  return b
}
export function field(title,node) {
  const label=el('label','input-field',title)
  label.append(node)
  return label
}
export const note=text=>el('p','note',text)
export const row=(...children)=>{
  const r=el('div','actions')
  r.append(...children)
  return r
}
export const select=(values,value,fn)=>{
  const s=el('select')
  for(const [v,text] of values)s.add(new Option(text,v))
  s.value=value
  if(fn)s.onchange=()=>fn(s.value)
  return s
}
export function check(title,value,fn){
  const label=el('label','check-field')
  const c=el('input')
  c.type='checkbox';c.checked=value
  if(fn)c.onchange=()=>fn(c.checked)
  label.append(c,document.createTextNode(title))
  return label
}
// 媒体元素在 close 或 seek 后仍可能排队请求片段。先让浏览器取消请求，再释放旧 Blob。
export function releaseMovie(url){
  if(url)setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export function saveFile(blob,name){
  const url=URL.createObjectURL(blob)
  const link=el('a')
  link.href=url;link.download=name;link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
// 弹窗和复盘各自持有 DOM、清理回调和异步请求版本，弹窗关闭不重建复盘。
class Dialog {
  constructor(id,title,content,dismiss,dockable=false){
    Object.assign(this,{id,title,content,dismiss,dockable})
    this.revision=0
  }
  get element(){return $(this.id)}
  get active(){return this.element.open}
  get blocking(){return !!document.querySelector('dialog:modal')||!!document.fullscreenElement}
  show(title,kind='',cleanup=null){
    this.revision++
    this.cleanup?.()
    this.cleanup=cleanup
    const d=this.element
    const dock=this.dockable&&kind.includes('dockable')&&reviewDock.available
    if(this.dockable){
      if(d.open&&dock!==reviewDock.open)d.close()
      reviewDock.setOpen(dock)
    }
    d.className=kind;$(this.title).textContent=title
    $(this.content).replaceChildren()
    d.scrollTop=0
    if(dock)d.open=true
    else if(!d.open)d.showModal()
    return $(this.content)
  }
  close(){
    this.revision++
    this.cleanup?.()
    this.cleanup=null
    if(this.dockable)reviewDock.setOpen(false)
    this.element.close();$(this.content).replaceChildren()
    document.activeElement?.blur()
  }
  bind(){
    $(this.dismiss).onclick=()=>this.close()
    this.element.oncancel=e=>{e.preventDefault();this.close()}
    this.element.onclick=e=>{
      if(!this.element.matches(':modal'))return
      const box=this.element.getBoundingClientRect()
      if(e.target===this.element&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))this.close()
    }
  }
}
export const modal=new Dialog('dialog','title','content','dismiss')
export const reviewWindow=new Dialog('reviewDialog','reviewTitle','reviewContent','reviewDismiss',true)
