// OP 练习的静态扫描。黄色末层在物理 D 层。每个局面从头累积证据，不接收也不猜测目标局面。
// 候选是「前两层完成」的全部合法末层，共 62208 种，按角块、棱块和奇偶分解计算，无需逐个展开。
// 练习默认假设 F2L 完好，严格模式额外验证所有可能的前两层。
import {orient} from '../vision/inspect.js'
import {FACELETS,pieces,cellPiece,identity,turn,names,faces} from '../blind/bld-cube.js'

const MAX_AGE=10      // 证据最长保留秒数
const GAP=3           // 魔方离开画面超过该时间，期间可能被拧动，重新累积
const PER_VIEW=8      // 同一视角只留最近几帧，静置不会压过其他角度
const MARGIN=4.5      // 最优和次优合法状态的对数似然差，单独一格的读色（至多约 3.5）不足以定论
const D=3
const color=i=>Math.floor(i/9)
const cells=Array.from(identity).filter(i=>i%9!==4)
const isRL=(a,b)=>(a===1&&b===4)||(a===4&&b===1)

// 实际转动产生的每个位置 24 种摆法，用来判断一组贴纸能否属于真实色块。
const placements=pieces.map(()=>new Map())
{
  const turns=['U','R','F','D','L','B'].map(m=>turn(identity,m))
  const queue=pieces.map((ids,at)=>({at,ids}))
  while(queue.length){
    const {at,ids}=queue.pop(),key=ids.join()
    if(placements[at].has(key))continue
    placements[at].set(key,ids.map(color))
    for(const p of turns){
      const next=cellPiece[p.findIndex(i=>i===pieces[at][0])]
      queue.push({at:next,ids:pieces[next].map(i=>ids[pieces[at].indexOf(p[i])])})
    }
  }
}
const canExist=(at,colors)=>[...placements[at].values()].some(p=>p.every((c,k)=>colors[k]==null||colors[k]===c))

// 每块从黄白格（中层棱从绿蓝格）起按同一旋向排列，基准色所在序号就是朝向。
const axisRank=i=>[0,2,1][color(i)%3]
function clockwise(ids){
  const [a,...rest]=[...ids].sort((x,y)=>axisRank(x)-axisRank(y))
  if(rest.length<2)return [a,...rest]
  const [u,v,w]=[a,...rest].map(i=>FACELETS[i].n)
  const det=u[0]*(v[1]*w[2]-v[2]*w[1])-u[1]*(v[0]*w[2]-v[2]*w[0])+u[2]*(v[0]*w[1]-v[1]*w[0])
  return det>0?[a,...rest]:[a,rest[1],rest[0]]
}
const last=pieces.filter(p=>p.some(i=>color(i)===D)).map(clockwise)
const lastCells=new Set(last.flat())
// 仅露一个中心时，使用已复原的下两排辅助定位。不在末层预填题目颜色。
const basePrior=Array.from(identity,i=>({best:color(i),max:lastCells.has(i)?0:2,total:2}))
function permutations(list){
  return list.length?list.flatMap((x,i)=>permutations(list.filter((_,j)=>i!==j)).map(p=>[x,...p])):[[]]
}
function combinations(size){
  const slots=last.filter(p=>p.length===size),rows=[]
  for(const perm of permutations([0,1,2,3])){
    let odd=0
    for(let i=0;i<4;i++)for(let j=0;j<i;j++)odd^=+(perm[j]>perm[i])
    for(let code=0;code<size**4;code++){
      const twist=[0,1,2,3].map(i=>Math.floor(code/size**i)%size)
      rows.push({odd,legal:twist.reduce((a,b)=>a+b)%size===0,keys:perm.map((p,i)=>i*4*size+p*size+twist[i])})
    }
  }
  return {size,slots,rows}
}
const corners=combinations(3),edges=combinations(2)
const colorAt=(set,piece,twist,k)=>color(set.slots[piece][(k-twist+set.size)%set.size])

function rank(set,score,oriented){
  const {size,slots,rows}=set,table=new Float64Array(16*size)
  for(let at=0;at<4;at++)for(let piece=0;piece<4;piece++)for(let twist=0;twist<size;twist++){
    let sum=0
    for(let k=0;k<size;k++)sum+=score[slots[at][k]*6+colorAt(set,piece,twist,k)]
    table[at*4*size+piece*size+twist]=sum
  }
  const best=[[],[]]
  let free=null
  for(const row of rows){
    if(oriented&&row.keys.some(k=>k%size))continue
    const [a,b,c,d]=row.keys,value=table[a]+table[b]+table[c]+table[d]
    if(!free||value>free.value)free={row,value}
    if(!row.legal)continue
    const top=best[row.odd]
    if(!top[0]||value>top[0].value){top[1]=top[0];top[0]={row,value}}
    else if(!top[1]||value>top[1].value)top[1]={row,value}
  }
  return {best,free}
}
function paint(corner,edge){
  const state=Array.from(identity,color)
  for(const [set,row] of [[corners,corner],[edges,edge]])row.keys.forEach((key,at)=>{
    const rest=key%(4*set.size),piece=Math.floor(rest/set.size)
    for(let k=0;k<set.size;k++)state[set.slots[at][k]]=colorAt(set,piece,rest%set.size,k)
  })
  return state
}
function infer(score,oriented=false){
  const c=rank(corners,score,oriented),e=rank(edges,score,oriented),rows=[]
  for(const odd of [0,1])for(const [i,j] of [[0,0],[0,1],[1,0]]){
    const x=c.best[odd][i],y=e.best[odd][j]
    rows.push({x,y,value:x.value+y.value})
  }
  rows.sort((a,b)=>b.value-a.value)
  return {state:paint(rows[0].x.row,rows[0].y.row),margin:rows[0].value-rows[1].value,
    free:paint(c.free.row,e.free.row),gain:c.free.value+e.free.value-rows[0].value}
}

// 末层以外的可能也要排除。按位置逐个放块，在全部合法三阶状态中求最高和次高得分。
// 状态是已用块集合、朝向和、置换奇偶，因此结果精确，不依赖「漏看几块没关系」一类经验。
const whole=[3,2].map(size=>({size,slots:pieces.filter(p=>p.length===size).map(clockwise)}))
const bits=Uint8Array.from({length:4096},(_,n)=>{let c=0;for(;n;n&=n-1)c++;return c})
function topTwo(set,score){
  const {size,slots}=set,n=slots.length,width=2*size
  const best=new Float64Array((2*width)<<n).fill(-Infinity)
  best[0]=0
  for(let mask=0;mask<(1<<n)-1;mask++){
    const cell=slots[bits[mask]]
    for(let piece=0;piece<n;piece++){
      if((mask>>piece)&1)continue
      const odd=bits[mask>>(piece+1)]&1,to=(mask|(1<<piece))*2*width
      for(let twist=0;twist<size;twist++){
        let gain=0
        for(let k=0;k<size;k++)gain+=score[cell[k]*6+colorAt(set,piece,twist,k)]
        for(let sum=0;sum<size;sum++)for(let parity=0;parity<2;parity++){
          const a=2*(mask*width+sum*2+parity),b=to+2*(((sum+twist)%size)*2+(parity^odd))
          for(let r=0;r<2;r++){
            const value=best[a+r]+gain
            if(value>best[b]){best[b+1]=best[b];best[b]=value}
            else if(value>best[b+1])best[b+1]=value
          }
        }
      }
    }
  }
  const end=((1<<n)-1)*2*width
  return [0,1].map(odd=>[best[end+2*odd],best[end+2*odd+1]])
}
function proven(score,state){
  const [c,e]=whole.map(set=>topTwo(set,score))
  const values=[0,1].flatMap(odd=>[c[odd][0]+e[odd][0],c[odd][0]+e[odd][1],c[odd][1]+e[odd][0]])
    .sort((a,b)=>b-a)
  const own=cells.reduce((sum,i)=>sum+score[i*6+state[i]],0)
  return own>=values[0]-1e-6&&own-values[1]>=MARGIN
}

// 每格换算成颜色比例和置信度，模型输出幅度不影响投票。
function normalize(grid,stamp){
  const vote=new Float32Array(324),pick=new Int8Array(54).fill(-1)
  let view=0,count=0
  for(let i=0;i<54;i++){
    let total=0,best=0
    for(let c=0;c<6;c++){
      const v=grid[i*6+c]
      if(!Number.isFinite(v)||v<0)return null
      total+=v
      if(v>grid[i*6+best])best=c
    }
    if(total<.25)continue
    const scale=Math.min(1,total)/total
    for(let c=0;c<6;c++)vote[i*6+c]=grid[i*6+c]*scale
    if(grid[i*6+best]>=.62*total)pick[i]=best
    if(i%9===4)view|=1<<color(i)
    else count++
  }
  return count>=5?{vote,pick,view,stamp}:null
}
function tally(frames){
  const sum=new Float32Array(324),picks=new Uint16Array(324),support=new Uint16Array(54)
  for(const f of frames)for(let i=0;i<54;i++){
    if(f.pick[i]>=0){support[i]++;picks[i*6+f.pick[i]]++}
    for(let c=0;c<6;c++)sum[i*6+c]+=f.vote[i*6+c]
  }
  const rows=Array.from({length:54},(_,i)=>{
    let best=0,total=0
    for(let c=0;c<6;c++){
      total+=sum[i*6+c]
      if(sum[i*6+c]>sum[i*6+best])best=c
    }
    const max=sum[i*6+best],share=total?max/total:0
    return {best,max,total,share,support:support[i],
      firm:support[i]>=2&&total>=1.1&&share>=.7,
      strong:support[i]>=3&&total>=1.7&&share>=.76}
  })
  return {sum,picks,rows}
}
// 稳定重叠格里有多处读色不同，说明这一帧异常或魔方已改变。
function differs(frame,ref,own=false){
  let overlap=0,miss=0
  for(const i of cells){
    const a=frame.pick[i],row=ref.rows[i]
    if(a<0||row.support-(own?1:0)<2||row.share<.62)continue
    overlap++
    if(a!==row.best)miss+=isRL(a,row.best)?.5:1
  }
  return miss>=Math.max(2,.08*overlap)
}
function consensus(frames){
  let rows=frames,ref=tally(rows)
  for(let n=0;n<3;n++){
    const keep=rows.filter(f=>!differs(f,ref,true))
    if(keep.length===rows.length||!keep.length)break
    rows=keep;ref=tally(rows)
  }
  return {frames:rows,ref}
}
// 单帧概率分散但多帧一致时，主要依据一致程度。红橙误读比其他颜色常见，扣分较轻。
function likelihood({sum,picks,rows}){
  const out=new Float64Array(324)
  for(const i of cells){
    const {total,support}=rows[i]
    if(!total)continue
    const share=c=>support>1?.4*sum[i*6+c]/total+.6*picks[i*6+c]/support:sum[i*6+c]/total
    for(let c=0;c<6;c++){
      const mate=c===1?4:c===4?1:-1
      const p=share(c)+(mate<0?0:.05*share(mate))
      out[i*6+c]=Math.min(1,total/2)*Math.log((p+.03)/1.18)
    }
  }
  return out
}

const sideFaces=[1,2,4,5]
const show=f=>'请整体转动魔方，让'+names[faces[f]]+'色面朝向镜头，勿拧动任何层'
const guide='请保持魔方在画面中，勿拧动任何层'
function missingView(rows){
  const count=f=>cells.filter(i=>color(i)===f&&rows[i].firm).length
  const least=sideFaces.map(f=>({f,n:count(f)})).sort((a,b)=>a.n-b.n)[0]
  if(count(D)<6&&least.n>=3)return show(D)
  // 侧面和顶面都看清仍有另一种解释时，差别只可能在白色面。
  return least.n>=6&&count(0)<6?show(0):show(least.f)
}

function decide(ref,mode){
  const {rows}=ref,score=likelihood(ref),{state,margin,free,gain}=infer(score)
  const firm=cells.filter(i=>rows[i].firm)
  const wrong=firm.filter(i=>rows[i].best!==state[i])
  const possible=i=>canExist(cellPiece[i],pieces[cellPiece[i]].map(j=>rows[j].firm?rows[j].best:null))
  const real=wrong.filter(i=>!isRL(rows[i].best,state[i]))
  const hard=real.filter(i=>rows[i].strong&&possible(i))
  const types=new Set(hard.map(i=>rows[i].best*6+state[i])).size
  const unseen=pieces.filter(p=>!p.some(i=>rows[i].firm))

  // 去掉奇偶和朝向约束后能完整解释末层，而合法状态不能，说明有拧角、翻棱或拆装。
  if(gain>=6&&hard.length>=2&&hard.every(i=>lastCells.has(i))&&firm.every(i=>rows[i].best===free[i])&&
      !unseen.length)
    return {status:'invalid',hint:'魔方状态不合法，请检查是否拧角或翻棱'}
  if(hard.length>=3&&types>=2&&real.length-hard.length<=hard.length)
    return {status:'invalid',hint:'前两层未完成，请先复原前两层'}
  if(mode==='PLL'&&margin>=MARGIN&&!real.length){
    const off=cells.filter(i=>color(i)===D&&state[i]!==D&&rows[i].strong&&rows[i].best===state[i])
    if(off.length>=2)return {status:'invalid',hint:'黄色面未全部朝上，请先完成 OLL'}
  }

  // 真实色块不可能出现的读色至多容许一格。其余冲突都要换角度复核。
  const red=wrong.filter(i=>isRL(rows[i].best,state[i]))
  if(real.length>1||real.some(possible)||red.length>2||red.filter(i=>!lastCells.has(i)).length>1){
    // 冲突多在前两层时，白色面往往是唯一没看到的证据。
    const white=real.some(i=>!lastCells.has(i))&&cells.filter(i=>color(i)===0&&rows[i].firm).length<5
    const spot=real[0]??red[0]
    return {status:'pending',hint:white?show(0):'读色有冲突，请换角度展示'+names[faces[color(spot)]]+'色面，避开反光'}
  }
  // 漏看两个角或两条棱时必有同时扭转的另一解，先排除，省去完整证明。
  const hidden=size=>unseen.filter(p=>p.length===size).length
  if(margin<MARGIN||hidden(3)>1||hidden(2)>1||!proven(score,state))
    return {status:'pending',hint:missingView(rows)}
  if(mode==='PLL'&&state.slice(27,36).some(c=>c!==D))return {status:'pending',hint:show(D)}
  return {status:'ready',state:state.map(c=>faces[c]).join(''),hint:'识别完成'}
}

// 练习时只推断末层。侧面下两排仅作明显冲突检测，不要求看清背面或白底。
function quick(ref,mode){
  const {rows}=ref,pll=mode==='PLL'
  const seen=[...lastCells].filter(i=>rows[i].firm)
  const off=cells.filter(i=>!lastCells.has(i)&&rows[i].strong&&rows[i].best!==color(i))
  if(off.length>=4&&off.some(i=>!isRL(rows[i].best,color(i))))
    return {status:'invalid',hint:'疑似前两层未完成，请检查后重新识别'}
  if(pll&&seen.filter(i=>color(i)===D&&rows[i].strong&&rows[i].best!==D).length>=2)
    return {status:'invalid',hint:'黄色面未全部朝上，请先完成 OLL'}
  const partial={status:'pending',hint:'斜对镜头，露出黄面和两个相邻侧面的顶排，稍微调整角度'}
  if(seen.length<7)return partial
  const {state,margin}=infer(likelihood(ref),pll)
  // 单视角下，最后两条棱有时只差一格证据。允许由置换奇偶确定顺序。
  const conflicts=seen.filter(i=>rows[i].best!==state[i])
  if(margin<1.6||conflicts.length>1||conflicts.some(i=>!isRL(rows[i].best,state[i])))
    return partial
  return {status:'ready',state:state.map(c=>faces[c]).join(''),hint:'识别完成'}
}

export class OpScanner {
  constructor(mode,{assumeF2L=false}={}){
    if(mode!=='OLL'&&mode!=='PLL')throw Error('无效的 OP 练习类型')
    this.mode=mode
    this.quick=assumeF2L
    this.stamp=-Infinity
    this.seen=0
    this.clear()
  }
  clear(){
    this.frames=[];this.changed=[];this.ref=null;this.key=null
    this.at=null
  }
  pending(hint){return {status:'pending',hint,seen:this.seen}}
  compatible(state){
    if(!this.ref)return true
    const mismatch=cells.filter(i=>this.ref.rows[i].firm&&faces[this.ref.rows[i].best]!==state[i])
    return mismatch.length<=1
  }
  add(grid,stamp){
    if(!Number.isFinite(stamp)||stamp<=this.stamp)return this.pending(guide)
    this.stamp=stamp
    if(this.at!=null&&stamp-this.at>GAP)this.clear()
    this.frames=this.frames.filter(f=>stamp-f.stamp<=(this.quick ? .65 : MAX_AGE))
    this.changed=this.changed.filter(f=>stamp-f.stamp<=1.5)
    this.refresh()
    const prior=this.ref?.rows
    const placed=grid?.length===324?(orient(grid,prior)??(this.quick?orient(grid,basePrior,undefined,.23):null)):null
    const frame=placed&&normalize(placed,stamp)
    if(!frame){
      this.key=null
      return this.pending(this.ref&&!this.quick?missingView(this.ref.rows):'请将魔方完整放入画面，露出黄色面和相邻侧面')
    }
    this.at=stamp
    if(this.ref&&differs(frame,this.ref)){
      this.key=null
      this.changed.push(frame)
      // 三帧互相印证的新状态替换全部旧证据，旧视角也可能是拧动前的画面。
      if(this.changed.length>=3){
        const next=tally(this.changed)
        const agreed={pick:next.rows.map(r=>r.support>=2&&r.share>=.62?r.best:-1)}
        if(differs(agreed,this.ref)){this.frames=this.changed;this.changed=[];this.refresh()}
      }
      return this.pending('画面有变化，请停稳，勿拧动任何层')
    }
    this.changed=[]
    this.frames.push(frame)
    const same=this.frames.filter(f=>f.view===frame.view)
    if(same.length>(this.quick?14:PER_VIEW))this.frames.splice(this.frames.indexOf(same[0]),1)
    this.refresh()
    const result=this.quick?quick(this.ref,this.mode):decide(this.ref,this.mode)
    if(result.status==='pending'){
      this.key=null
      return {...result,seen:this.seen}
    }
    // 结论要连续两帧一致，并有最短观察时间。
    const key=result.status+'/'+(result.state||result.hint),stable=this.key===key
    this.key=key
    if(!stable||stamp-this.frames[0].stamp<(this.quick ? .075 : .25))return this.pending('正在确认，请保持稳定')
    return {...result,seen:this.seen}
  }
  refresh(){
    if(!this.frames.length){this.ref=null;this.seen=0;return}
    const {frames,ref}=consensus(this.frames)
    this.frames=frames;this.ref=ref
    this.seen=cells.filter(i=>(!this.quick||lastCells.has(i))&&ref.rows[i].firm).length
  }
}
