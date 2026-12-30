import {Input,BlobSource,ALL_FORMATS,VideoSampleSink,BufferTarget,Output,Mp4OutputFormat,VideoSample,VideoSampleSource} from 'mediabunny'
import * as c from '../src/adapters/puzzles/333/blind/bld-cube.js'
import {drawCube} from '../src/adapters/puzzles/333/blind/bld-scene.js'
import {examples} from '../src/adapters/puzzles/333/blind/bld-examples.js'
import {LocalWorker} from '../src/core/client.js'
import {finishBlind} from '../src/adapters/puzzles/333/blind/bld-finish.js'
import phys from '../src/vendor/min2phase.js'
const client=new LocalWorker()
window.init=()=>client.init('auto','A')
window.generate=async function({words=examples.join(' '),cfg=c.defaultScheme(),cut=null,inspection=.9,hold=6,tilt=31,yaw=33,scale=.66,rate=30,mask=false,stopMask=false,jitter=2.5}={}){
 const seq=c.parseMoves(words),inv=[...seq].reverse().map(c.invert).reduce(c.turn,c.identity)
 const initial=c.toPhysical(c.aligned(inv),c.basis(cfg))
 const scramble=c.parseMoves(phys.solve(initial)).reverse().map(c.invert).join(' ')
 if(phys.fromScramble(scramble)!==initial)throw Error('scramble')
 const expected=seq.slice(0,cut??seq.length)
 const path=c.walk(initial,expected.map((move,i)=>({move,ms:i*hold/rate*1000})),cfg,true)
 const canvas=document.getElementById('render')
 const ctx=canvas.getContext('2d',{alpha:false})
 const target=new BufferTarget,output=new Output({target,format:new Mp4OutputFormat({fastStart:'in-memory'})})
 const video=new VideoSampleSource({codec:'avc',bitrate:3500000,latencyMode:'quality',keyFrameInterval:1})
 output.addVideoTrack(video);await output.start()
 const lead=Math.round(rate*inspection),tail=Math.round(rate*(stopMask ? .76 : .54)),N=lead+hold*expected.length+tail
 const mark=stopMask?{at:(N-Math.round(rate*.60))/rate,slack:160,tailMs:600,start:.5}:
   {at:(N-Math.round(rate*.38))/rate,slack:160,blind:true}
 const roi={x:.5,y:.5,size:Math.min(1.3,scale*1.55)}
 for(let i=0;i<N;i++){
  const pos=(i-lead)/hold,step=Math.max(0,Math.min(Math.floor(pos),expected.length))
  const u=pos<0||pos>=expected.length?0:Math.max(0,Math.min(1,(pos-step-.1)*1.66))
  const angle=u*u*(3-2*u)
  ctx.fillStyle='#534e49';ctx.fillRect(0,0,640,360)
  drawCube(ctx,640,360,cfg,{yaw:yaw+jitter*Math.sin(i*.048),pitch:tilt+jitter*Math.sin(i*.084),showShadow:false,modelScale:scale,
    state:path.states[step],move:expected[step],amount:angle,guide:false,letters:false})
  if(mask){
    ctx.fillStyle='#c49478'
    for(const x of [-1,1]){
      ctx.beginPath();ctx.ellipse(320+100*x,198+20*Math.sin(i*.06),46,85,x*.13,0,Math.PI*2);ctx.fill()
    }
  }
  if(stopMask&&i/rate>=mark.at-.12&&i/rate<mark.at+.41){
    ctx.fillStyle='#c49478'
    ctx.fillRect(0,0,640,360)
  }
  const sample=new VideoSample(canvas,{timestamp:i/rate,duration:1/rate})
  await video.add(sample);sample.close()
 }
 await output.finalize()
 const file=new Blob([target.buffer],{type:'video/mp4'})
 window.movie={file,mark,initial,expected,roi,N,cfg,scramble}
 return {size:file.size,N,initial,scramble,at:mark.at,expected:expected.join(' ')}
}
window.testCase=async function(auto=true,imported=false){
 const {file,mark,initial,expected,roi,N,cfg}=window.movie
 const opts={model:'A',locator:'auto',roi:auto?null:roi}
 const answer=await client.ask('video',{file,initial,opts,deep:true,mark:imported?{...mark,slack:35}:mark})
 if(!mark.blind)return {ok:answer.ok,gate:answer.stopCheck,last:answer.events?.at(-1)?.sec,
   actual:c.walk(initial,answer.events||[],cfg).steps.map(e=>e.display).join(' '),reason:answer.reason}
 const out=finishBlind({initial,scheme:cfg,sync:{start:0},duration_ms:mark.at*1000},answer)
 const b=out.result.blind
 return {ok:out.result.ok,gate:answer.stopCheck,method:answer.method,source:answer.info.locator,ms:Math.round(answer.info.wall),net:answer.info.points,
   note:out.result.reason,score:answer.track?.quality,actual:out.result.events?.map(e=>e.display).join(' '),candidate:c.walk(initial,answer.events||[],cfg).steps.map(e=>e.display).join(' '),
   chapters:b?.chapters.map(ch=>[ch.kind,ch.end]),cut:b?.cut}
}

// 用同一段合成录像测实际直播批次的吞吐量。逐帧等待，不受摄像头限速，不丢帧。
window.benchmark=async preference=>{
 const worker=new LocalWorker()
 const {file,initial}=window.movie
 const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS})
 try{
  const meta=await worker.init(preference,'A',true)
  if(meta.provider!==preference)return {skipped:meta.reason||meta.provider}
  const track=await input.getPrimaryVideoTrack()
  const sink=new VideoSampleSink(track)
  const runs=[]
  for(let pass=0;pass<3;pass++){
   await worker.ask('begin',{opts:{model:'A',locator:'auto'},hz:29})
   for await(const sample of sink.samples()){
    const image=sample.toVideoFrame()
    try{await worker.ask('frame',{image,stamp:sample.timestamp},[image])}
    finally{sample.close();image.close()}
   }
   const {info,events,ok,reason}=await worker.ask('end',{initial})
   if(!ok)throw Error(reason)
   const {frames,inference,tracking,search,wall}=info
   runs.push({frames,issue:info.parallelIssue,parallel:info.parallelFrames,steps:events.length,fps:Math.round(1000*frames/inference),
    inference:Math.round(inference),tracking:Math.round(tracking),search:Math.round(search),wall:Math.round(wall)})
  }
  return {provider:meta.provider,adapter:meta.adapter,runs}
 }finally{input.dispose();worker.close()}
}

// 用错误初态触发真实的实时失败，再用正确初态检查两次 Worker 转交后的原始观测。
window.resumeTest=async()=>{
  const worker=new LocalWorker(),offline=new LocalWorker()
  const {file,initial}=window.movie
  const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS})
  try{
    await Promise.all([worker.init('wasm','A',true),offline.init('wasm','A')])
    const sink=new VideoSampleSink(await input.getPrimaryVideoTrack())
    const opts={model:'A',locator:'auto'}
    await worker.ask('begin',{opts,hz:29})
    for await(const sample of sink.samples()){
      const image=sample.toVideoFrame()
      try{await worker.ask('frame',{image,stamp:sample.timestamp},[image])}
      finally{sample.close();image.close()}
    }
    const fail=await worker.ask('end',{initial:phys.fromScramble("L D F R2 D' U B2 F2 L2 R2"),reuse:true})
    if(!fail.seed)throw Error('未进入续搜 '+JSON.stringify(fail.attempts))
    const {seed}=fail
    const result=await offline.ask('resume',{initial,opts,seed},seed.buffers)
    return {ok:result.ok,detached:seed.rows[0].surface.byteLength===0,
      steps:result.events?.length,ms:result.info?.resumeMs,first:fail.attempts.map(t=>t.name),
      next:result.attempts.map(t=>t.name),points:result.perception?.size}
  }finally{input.dispose();worker.close();offline.close()}
}
window.offlineTest=async(mark,automatic=true)=>{
  const {file,initial}=window.movie
  const opts={model:'A',locator:'auto'}
  const answer=await client.ask('video',{file,initial,opts,deep:true,mark,policy:automatic?{until:performance.timeOrigin+performance.now()+30000}:null})
  const {info,events,ok,reason,stopCheck}=answer
  return {info,ok,reason,stopCheck,events,viewTrace:answer.viewTrace,aligned:events?.every(e=>e.sec===answer.times[e.frame])}
}
