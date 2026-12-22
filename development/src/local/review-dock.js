import {$} from '../station/art.js'

// 只切换同一份复盘的显示方式。缩放窗口不重建播放器，也不重新读取原片。
let desktop
const key='godseye.modular.review.width'
let preferred=0

function resize(value=preferred,save=false){
  const max=Math.min(1160,innerWidth-740)
  const width=Math.round(Math.max(440,Math.min(max,value||innerWidth*.45)))
  document.body.style.setProperty('--review-width',width+'px')
  const grip=$('reviewGrip')
  grip.setAttribute('aria-valuemax',String(max))
  grip.setAttribute('aria-valuenow',String(width))
  if(save){
    preferred=width
    try{localStorage.setItem(key,String(width))}catch{}
  }
}
export const reviewDock={
  get available(){return desktop.matches},
  get open(){return document.body.classList.contains('review-open')},
  select(id){
    this.selected=id
    this.highlight()
  },
  highlight(){
    const rows=$('rows')
    rows.querySelector('[aria-current]')?.removeAttribute('aria-current')
    if(!this.open)return
    const current=Array.from(rows.children).find(button=>button.dataset.record===this.selected)
    current?.setAttribute('aria-current','true')
  },
  setOpen(open){
    document.body.classList.toggle('review-open',open)
    $('reviewGrip').hidden=!open
    if(!open&&!$('rows').children.length)$('reviewToggle').hidden=true
    $('reviewToggle').setAttribute('aria-expanded',String(open))
    $('reviewDismiss').setAttribute('aria-label',open?'收起复盘':'关闭')
    this.highlight()
    if(open)resize()
  },
  bind(toggle){
    desktop=matchMedia('(min-width:1200px)')
    try{preferred=Number(localStorage.getItem(key))||0}catch{}
    $('reviewToggle').onclick=()=>{$('reviewToggle').blur();toggle()}
    const grip=$('reviewGrip')
    let start
    grip.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return
      e.preventDefault()
      grip.setPointerCapture(e.pointerId)
      start=e.clientX+$('reviewDialog').offsetWidth
    }
    grip.onpointermove=e=>{
      if(grip.hasPointerCapture(e.pointerId))resize(start-e.clientX)
    }
    grip.onlostpointercapture=()=>resize($('reviewDialog').offsetWidth,true)
    grip.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return
      e.preventDefault()
      resize($('reviewDialog').offsetWidth+(e.key==='ArrowLeft'?32:-32),true)
    }
    window.addEventListener('resize',()=>{if(this.open)resize()})
    desktop.onchange=()=>{
      const d=$('reviewDialog')
      if(!d.open||!d.classList.contains('dockable'))return
      if(d.inert)return toggle()
      d.close()
      this.setOpen(this.available)
      if(this.open)d.open=true
      else d.showModal()
    }
  }
}
