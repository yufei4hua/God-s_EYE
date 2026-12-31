// 仅供测试。由 op-camera.mjs 用 esbuild 打包后注入页面，产品代码不引用此文件。
import * as c from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {drawCube} from '../src/adapters/puzzles/333/blind/bld-scene.js'
import {orient} from '../src/adapters/puzzles/333/vision/inspect.js'
import {LocalWorker} from '../src/core/client.js'

const cfg=c.defaultScheme() // 黄顶绿前
const canvas=document.createElement('canvas')
canvas.width=1280;canvas.height=720
const ctx=canvas.getContext('2d',{alpha:false})
const view={state:c.home,yaw:33,pitch:31,scale:.8,jitter:1}
// 模拟选手拿着整个魔方转一圈俯视、再转一圈仰视，不拧层。
let sweepAt=null
function sweep(on){
  sweepAt=on?performance.now():null
  if(!on)Object.assign(view,{yaw:33,pitch:31})
}
function move(){
  if(sweepAt==null)return
  const yaw=(performance.now()-sweepAt)/1000*50,turn=yaw/360%2
  const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
  const low=ease((turn-.95)/.1)-ease((turn-1.95)/.1)
  view.yaw=33+yaw%360;view.pitch=34-65*low
}
let raw,rawOf
function ids(state){
  if(rawOf!==state){raw=c.relabel(c.initialIds(state),c.basis(cfg));rawOf=state}
  return raw
}
let tick=0
export function draw({state,yaw,pitch,scale,jitter}=view){
  tick++
  ctx.fillStyle='#534e49';ctx.fillRect(0,0,1280,720)
  if(view.cover)return
  drawCube(ctx,1280,720,cfg,{yaw:yaw+jitter*Math.sin(tick*.21),pitch:pitch+jitter*Math.sin(tick*.13),
    showShadow:false,modelScale:scale,state:ids(state),guide:false,letters:false})
}

// 虚拟摄像头。逐帧重绘保证 captureStream 持续出帧。
function install(){
  const device={kind:'videoinput',deviceId:'op-fixture',groupId:'op',label:'USB 测试视频'}
  const md=navigator.mediaDevices
  md.enumerateDevices=async()=>[device]
  md.getUserMedia=async()=>{
    const stream=canvas.captureStream(29),track=stream.getVideoTracks()[0]
    const settings=track.getSettings()
    track.getSettings=()=>({...settings,width:1280,height:720,frameRate:29,deviceId:device.deviceId})
    Object.defineProperty(track,'label',{value:device.label})
    const timer=setInterval(()=>{if(stream.active){move();draw()}else clearInterval(timer)},34)
    draw()
    return stream
  }
}

// 校准：同一姿态连续送帧（取景跟踪器需要收敛），只用真值评估 Worker 返回的格心。
async function calibrate({states,poses,frames=4}){
  const worker=new LocalWorker()
  const meta=await worker.init('wasm','A',true)
  const opts={model:'A',locator:'auto',roi:null,cameraSide:'front',session:1,previewHz:0}
  const rows=[]
  try{
    for(const [k,state] of states.entries())for(const pose of poses){
      for(let n=0;n<frames;n++){
        draw({state,jitter:1,...pose})
        const start=performance.now(),stamp=start/1000
        const image=new VideoFrame(canvas,{timestamp:Math.round(start*1000)})
        const out=await worker.ask('preview',{image,stamp,opts},[image])
        const row={k,n,...pose,ms:Math.round(performance.now()-start),stampEcho:out.stamp===stamp,
          grid:!!out.grid,length:out.grid?.length??0,cells:0,centers:0,oriented:false,seen:0,wrong:[],roi:out.roi}
        if(out.grid)for(let i=0;i<54;i++){
          const max=Math.max(...out.grid.subarray(i*6,i*6+6))
          if(max>.35){row.cells++;if(i%9===4)row.centers++}
        }
        const world=orient(out.grid)
        if(world){
          row.oriented=true
          for(let i=0;i<54;i++){
            const v=[...world.subarray(i*6,i*6+6)],max=Math.max(...v),sum=v.reduce((a,b)=>a+b,0)
            if(max<.35||max<.7*sum)continue
            row.seen++
            const got='URFDLB'[v.indexOf(max)]
            if(got!==state[i])row.wrong.push('URFDLB'[i/9|0]+i%9+':'+state[i]+'>'+got)
          }
        }
        rows.push(row)
      }
    }
  }finally{worker.close()}
  return {meta:{provider:meta.provider,reason:meta.reason},rows}
}
const yellow=c.palette.D
const glare=on=>{c.palette.D=on?c.palette.U:yellow}
window.opFixture={glare,view,sweep,draw,install,calibrate,canvas}
