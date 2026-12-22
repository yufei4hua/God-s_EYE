// 单文件页面不能假设 SharedArrayBuffer 可用。CPU 实时批次的两帧分别在独立
// ONNX 会话上计算，调用方仍按采集顺序解包。辅助线程只收到模型和 192×192 裁剪。
export function parallelCPU(script,assets,model){
  if(!(navigator.hardwareConcurrency>=4)||typeof Worker!=='function')return null
  let worker,pending,timeout,reason
  const stop=e=>{
    reason=e?.message||'辅助线程未响应'
    clearTimeout(timeout)
    worker?.terminate()
    worker=null
    pending?.(null)
    pending=null
  }
  function ask(message,ms){
    return new Promise(resolve=>{
      pending=resolve
      timeout=setTimeout(stop,ms)
      try{worker.postMessage(message)}catch(e){stop(e)}
    })
  }
  try{
    // file:// 页面和子线程的源可能相互隔离，在这里为同一段内嵌脚本创建本地 URL。
    const url=URL.createObjectURL(script)
    try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
    worker.onerror=worker.onmessageerror=stop
    worker.onmessage=({data})=>{
      if(data.type!=='done')return stop(data)
      clearTimeout(timeout)
      const done=pending
      pending=null
      done?.(data.value)
    }
    const files=Object.fromEntries(['runtime.wasm','runtime.mjs',model+'.onnx'].map(k=>[k,assets[k]]))
    ask({type:'initNetwork',assets:files,model},15000)
  }catch(e){stop(e)}
  return {
    model,
    get reason(){return reason},
    get ready(){return !!worker&&!pending},
    predict:rgba=>ask({type:'predict',rgba,model},1000),
    stop
  }
}
