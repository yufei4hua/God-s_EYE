import {phaseHighlights} from './phase-highlights.js'
import {el} from '../../../../station/art.js'

const seconds=ms=>(ms/1000).toFixed(3)
const percent=(ms,total)=>(ms*100/total).toFixed(1)+'%'
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
const colors={CF:'#3e70cc',OP:'#19927c',other:'#8190a7'}
const ramp=[[214,231,251],[110,179,235],[53,118,221],[108,73,204],[207,53,143]]
function heat(tps,ink=false){
  const pos=clamp(tps/4,0,4)
  const k=Math.min(3,Math.floor(pos))
  const rgb=ramp[k].map((v,i)=>Math.round(v+(pos-k)*(ramp[k+1][i]-v)))
  return 'rgb('+rgb.map(v=>ink?Math.round(v*.84):v).join(',')+')'
}
function lowerBound(a,t){
  let lo=0,hi=a.length
  while(lo<hi){
    const mid=(lo+hi)>>1
    if(a[mid]<t)lo=mid+1
    else hi=mid
  }
  return lo
}

// 横向表格按阶段等高排列，纵向手速带按真实耗时排列。手速按执行步的原始完成时间计算。
export function phaseSeries(phases,events,duration){
  const total=phases?.spanMs
  if(!phases?.timed||!Number.isFinite(total)||total<=0)return null
  const windowMs=(duration>0?duration:total)/10
  // 观察步保留在手序和停滞色带里，滑动统计跨过阶段边界时也不计入。
  const observed=new Set()
  for(const ch of phases.chapters){
    ch.observationEnds?.forEach((_,i)=>observed.add(ch.start+i))
  }
  const moves=events.map(e=>e.ms).filter((t,i)=>!observed.has(i)&&Number.isFinite(t)&&t>=0&&t<=total)
  const segments=[]
  let cursor=0
  function part(i,type,ms){
    if(!(ms>0))return
    const a=cursor
    cursor+=ms
    segments.push({i,type,a,b:cursor,ms})
  }
  phases.chapters.forEach((ch,i)=>{
    part(i,'pause',ch.pauseMs)
    part(i,ch.name==='收尾'?'tail':'move',ch.ms)
  })
  if(!segments.length||Math.abs(cursor-total)>.5)return null
  const count=t=>lowerBound(moves,t+windowMs/2)-lowerBound(moves,t-windowMs/2)
  const speed=t=>count(t)*1000/windowMs
  return {total,windowMs,moves,segments,speed,count}
}

// 在拥挤的位置错开停滞标签，连接线仍指向原始区间的中点。
export function spread(centers,top,bottom,gap){
  const placed=[]
  for(const y of centers)placed.push(Math.max(y,placed.length?placed.at(-1)+gap:top))
  for(let i=placed.length-1;i>=0;i--)
    placed[i]=Math.min(placed[i],i===placed.length-1?bottom:placed[i+1]-gap)
  return placed
}

function svg(parent,name,attrs,text){
  const node=document.createElementNS('http://www.w3.org/2000/svg',name)
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value)
  if(text!=null)node.textContent=text
  parent.append(node)
  return node
}

export function phaseChart(side,table,row,jump){
  const {events,phases}=row.result
  const data=phaseSeries(phases,events,row.duration_ms)
  if(!data){side.append(table);return}
  const {total,moves,segments,speed,count}=data
  const rows=[...table.tBodies[0].rows]
  const summary=el('div','phase-summary')
  const {executionMs,pauseMs,executionTps,chapters}=phases
  for(const [label,value] of [['总耗时 / s',seconds(total)],['执行 / s',seconds(executionMs)],
    ['停滞 / s',seconds(pauseMs)],['执行 TPS',Number.isFinite(executionTps)?executionTps.toFixed(2):'—']]){
    const item=el('div')
    item.append(el('span','',label),el('strong','',value))
    summary.append(item)
  }
  const main=el('div','phase-layout')
  const chart=el('div','phase-plot')
  const root=svg(chart,'svg',{'aria-hidden':'true'})
  const hit=el('div','phase-hit')
  hit.tabIndex=0
  for(const [k,v] of Object.entries({role:'slider','aria-label':'手速时间轴','aria-orientation':'vertical',
    'aria-valuemin':0,'aria-valuemax':seconds(total)}))hit.setAttribute(k,v)
  const tip=el('div','phase-tooltip')
  tip.hidden=true
  chart.append(hit,tip)
  main.append(table,chart)
  const breakdown=el('div','phase-breakdown'),bar=el('div','phase-bar')
  for(const [title,ms] of [['执行',executionMs],['停滞',pauseMs],['收尾',Math.max(0,total-executionMs-pauseMs)]]){
    const label=el('span','',title+' '+percent(ms,total))
    label.title=seconds(ms)+' 秒'
    breakdown.append(label)
    const piece=el('span')
    piece.style.flexGrow=ms
    bar.append(piece)
  }
  rows.forEach((tr,i)=>{
    const ch=chapters[i]
    tr.style.setProperty('--stage',colors[ch.group]||colors.other)
    tr.classList.toggle('empty-stage',!ch.steps&&!ch.ms)
    const cell=tr.cells[4]
    if(Number.isFinite(ch.tps))cell.style.color=heat(Math.max(7,ch.tps),true)
    tr.cells[1].title='停滞 '+tr.cells[1].textContent+' 秒'
  })
  side.classList.add('phase-panel')
  side.append(summary,main,breakdown,bar)
  const highlights=phaseHighlights(side,table,row)
  let drawAt,position=0
  function tick(ms){
    position=clamp(ms,0,total)
    drawAt?.(position)
  }
  function draw(){
    const box=chart.getBoundingClientRect()
    const width=box.width,height=box.height
    if(!width||!height)return
    const compact=width<172
    const font=width<136?10:compact?11:12
    const bounds=table.tBodies[0].getBoundingClientRect()
    const top=bounds.top-box.top+4,bottom=bounds.bottom-box.top-4
    const y=t=>top+(bottom-top)*t/total
    const axis=13+(Math.ceil(total/1000).toString().length+(total<1000?3.5:2.5))*font*.57
    const right=width-axis
    const left=right-clamp(width*.24,26,76)
    const middle=(left+right)/2
    const tagW=Math.max(0,Math.min(72,left-6))
    const tagX=left*.5
    const line=(x,y,x2,y2,stroke,w=1)=>svg(root,'line',{x1:x,y1:y,x2,y2,stroke,'stroke-width':w})
    const rect=(x,y,w,h,fill,rx=0)=>svg(root,'rect',{x,y,width:w,height:h,fill,rx})
    const text=(x,y,value,fill='#687a94',size=font,weight=500,anchor='middle')=>
      svg(root,'text',{x,y,fill,'font-size':size,'font-weight':weight,'text-anchor':anchor,'dominant-baseline':'central'},value)
    root.replaceChildren()
    const head=(top-4)/2,foot=(bottom+4+height)/2
    text(tagX,head,'停滞 / s')
    text(middle,head,'手速')
    text(right+axis/2,head,'秒')
    line(0,top-4,width,top-4,'#e1e8f1')
    line(0,bottom+4,width,bottom+4,'#d7e0ec',1.5)
    text(tagX,foot,seconds(pauseMs),'#c7616a',font+1,650)
    text((left+width)/2,foot,percent(pauseMs,total)+' 停滞','#ae6068',font)
    rect(left,top,right-left,bottom-top,'#f3f5f8')
    const pauses=segments.filter(s=>s.type==='pause')
    const labels=spread(pauses.map(s=>y((s.a+s.b)/2)),top+9,bottom-9,20)
    const centers=rows.map(tr=>{const r=tr.getBoundingClientRect();return r.top-box.top+r.height/2})
    for(const seg of segments){
      const {i,type}=seg
      if(type==='pause')continue
      const ch=chapters[i],cy=centers[i],a=y(seg.a),b=y(seg.b),mid=(a+b)/2
      const color=colors[ch.group]||colors.other
      const edge=left-6,c1=edge*.32,c2=edge*.68
      const path=(d,attrs)=>svg(root,'path',{d,...attrs})
      path('M2 '+(cy-10)+' C'+c1+' '+(cy-10)+' '+c2+' '+a+' '+edge+' '+a+
        ' V'+b+' C'+c2+' '+b+' '+c1+' '+(cy+10)+' 2 '+(cy+10)+' Z',{fill:color,opacity:.09})
      path('M2 '+cy+' C'+c1+' '+cy+' '+c2+' '+mid+' '+edge+' '+mid,{fill:'none',stroke:color,opacity:.45})
      rect(edge-1,a,compact?3:4,Math.max(1,b-a),color,1)
      if(type==='tail'){rect(left,a,right-left,b-a,'#cbd4df');continue}
      // 按显示像素采样，长录像也不会因步数增加而创建成千上万个色块。
      let from=a,previous
      for(let p=a;p<b;p++){
        const ms=(Math.min(b,p+.5)-top)*total/(bottom-top)
        const current=speed(ms)
        if(previous!=null&&previous!==current){
          rect(left,from,right-left,Math.min(b,p+.3)-from,heat(previous))
          from=p
        }
        previous=current
      }
      if(b>from)rect(left,from,right-left,b-from,heat(previous))
      for(let k=lowerBound(moves,seg.a);k<moves.length&&moves[k]<=seg.b+.001;k++)
        line(left+1,y(moves[k]),left+Math.min(11,(right-left)*.2),y(moves[k]),'#ffffffc9',1.25)
      const label=ch.name.replace('F2L ','F')
      if(b-a>19&&right-left>label.length*font*.57+3){
        const name=text(middle,mid,label,'white',font,650)
        name.style.paintOrder='stroke'
        name.setAttribute('stroke','#22497b55')
        name.setAttribute('stroke-width',2)
      }
    }
    pauses.forEach((seg,i)=>{
      const a=y(seg.a),b=y(seg.b),cy=(a+b)/2
      rect(left,a,right-left,Math.max(.7,b-a),'#fae4e5')
      for(const ms of chapters[seg.i].observationEnds??[]){
        if(ms<=seg.a||ms>seg.b+.001)continue
        const tick=line(left+1,y(ms),left+Math.min(11,(right-left)*.2),y(ms),'#c45b64',1.5)
        tick.classList.add('observation-step')
      }
      line(tagX+tagW/2-2,labels[i],left,cy,'#e49da2')
      const tag=svg(root,'g',{'data-pause':seg.i})
      tag.append(rect(tagX-tagW/2,labels[i]-9,tagW,18,'#fff3f3',5),
        text(tagX,labels[i],seconds(seg.ms),'#c45b64',font,600))
      if(b-a>36&&right-left>=34){
        text(middle,cy-8,'停滞','#af565e',font)
        text(middle,cy+8,percent(seg.ms,total),'#af565e',font-1)
      }
    })
    highlights.labels(root)
    const minStep=total*43/(bottom-top)
    const scale=10**Math.floor(Math.log10(minStep))
    const step=[1,2,5,10].find(k=>k*scale>=minStep)*scale
    const axisText=(t,last=false)=>{
      line(right+3,y(t),right+10,y(t),last?'#8192ab':'#b4c3d6')
      const digits=total<1000?3:total<10000?2:1
      text(right+12,y(t),(t/1000).toFixed(last?Math.max(2,digits):digits),last?'#425770':'#72839c',font,last?650:450,'start')
    }
    for(let i=0;i*step/2<total;i++){
      const t=i*step/2
      if(bottom-y(t)<16)break
      if(i%2===0)axisText(t)
      else line(right+3,y(t),right+7,y(t),'#c6d2e0')
    }
    axisText(total,true)
    const cursor=svg(root,'g',{'pointer-events':'none'})
    svg(cursor,'line',{x1:left-4,x2:right+4,y1:0,y2:0,stroke:'#20324b','stroke-width':1.6})
    svg(cursor,'circle',{cx:right+4,cy:0,r:3,fill:'#20324b'})
    const hover=line(left,0,right,0,'#20324b')
    hover.setAttribute('stroke-dasharray','3 2')
    hover.setAttribute('visibility','hidden')
    drawAt=ms=>{
      cursor.setAttribute('transform','translate(0 '+y(ms)+')')
      hit.setAttribute('aria-valuenow',seconds(ms))
    }
    tip.hidden=true
    tick(position)
    Object.assign(hit.style,{top:top+'px',height:(bottom-top)+'px',left:left+'px'})
    const inspect=(e,seek)=>{
      const bounds=hit.getBoundingClientRect()
      const ms=clamp((e.clientY-bounds.top)/bounds.height,0,1)*total
      const seg=segments.find(s=>ms<s.b)||segments.at(-1)
      const n=chapters[seg.i].name
      const move=seg.type==='move'
      const title=el('span','',seconds(ms)+' s · '+n+(seg.type==='pause'?' 前停滞':''))
      const value=el('strong','',move?speed(ms).toFixed(2)+' TPS':seconds(seg.ms)+' s')
      const detail=el('span','',move?'区间内 '+count(ms)+' 步':percent(seg.ms,total)+' 总耗时')
      tip.replaceChildren(title,value,detail)
      tip.hidden=false
      tip.style.right=(width-left+10)+'px'
      tip.style.top=clamp(y(ms)-tip.offsetHeight/2,0,height-tip.offsetHeight)+'px'
      if(seek)jump(ms)
      hover.setAttribute('transform','translate(0 '+y(ms)+')')
      hover.setAttribute('visibility',seek?'hidden':'visible')
    }
    function hide(){tip.hidden=true;hover.setAttribute('visibility','hidden')}
    hit.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return
      hit.setPointerCapture(e.pointerId)
      inspect(e,true)
    }
    hit.onpointermove=e=>{if(e.isPrimary)inspect(e,hit.hasPointerCapture(e.pointerId))}
    hit.onpointerleave=hit.onpointercancel=hide
    hit.onpointerup=e=>{if(e.pointerType!=='mouse')hide()}
    hit.onkeydown=e=>{
      const to={ArrowDown:position+100,ArrowRight:position+100,ArrowUp:position-100,ArrowLeft:position-100,Home:0,End:total}[e.key]
      if(to==null)return
      e.preventDefault()
      hide()
      jump(clamp(to,0,total))
    }
  }
  const observer=new ResizeObserver(draw)
  observer.observe(table)
  observer.observe(chart)
  return {tick,setHistory:highlights.setHistory,close:()=>{observer.disconnect();highlights.close()}}
}
