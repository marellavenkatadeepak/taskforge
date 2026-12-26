const field=document.querySelector("#input"), form=document.querySelector("#run"),result=document.querySelector("#result"),type=document.querySelector("#kind"), pool=document.querySelector("#pool")
const samples={text:"A job enters the queue. A worker claims the job. If the worker disappears, another worker can retry the job.",sum:"18, 12, 16, 8, 20, 11, 31, 9, 18"}
function tokenize(){
  const value=field.value.trim()
  if(!value)return []
  return type.value==="text" ? value.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[] : value.split(/[\s,]+/).map(Number)
}
const valid=items=>items.length>0 && (type.value!=="sum"||items.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12))
const boundary=(i,total,n)=>Math.floor(i*total/n)
function preview(){
  const items=tokenize(),total=items.length
  const n=valid(items)?Math.min(Number(pool.value),total):0
  const bars=document.querySelector("#bars")
  document.querySelector("#split figcaption").textContent=n?
    total+" item"+(total===1?"":"s")+" → "+n+" worker"+(n===1?"":"s"):"Enter valid input to preview the split"
  bars.replaceChildren(...Array.from({length:n},(_,i)=>{
    const bar=document.createElement("span")
    const count=boundary(i+1,total,n)-boundary(i,total,n)
    bar.style.flexGrow=count
    bar.textContent="W"+(i+1)+" · "+count
    return bar
  }))
  result.textContent="Ready to run."
}
field.oninput=pool.onchange=preview
type.onchange=()=>{field.value=samples[type.value];preview()}
type.onchange()
form.onsubmit=async e=>{
  e.preventDefault()
  const kind=type.value
  const items=tokenize()
  if(!valid(items)){
    result.textContent="Use words or a list of finite numbers up to one trillion each.";return
  }
  const workers=[],n=Math.min(Number(pool.value),items.length),start=performance.now()
  for(const el of form.elements)el.disabled=true
  result.textContent="Starting browser workers…"
  try{
    const parts=await Promise.all(Array.from({length:n},(_,index)=>new Promise((resolve,reject)=>{
      const worker=new Worker("./worker.js")
      workers.push(worker)
      const timer=setTimeout(()=>reject(Error("Timed out")),10000)
      worker.onerror=()=>{clearTimeout(timer);reject(Error("Worker unavailable"))}
      worker.onmessage=e=>{clearTimeout(timer);resolve(e.data)}
      worker.postMessage({index,kind,items:items.slice(boundary(index,items.length,n),boundary(index+1,items.length,n))})
    })))
    let summary
    if(kind==="sum"){
      const total=parts.reduce((a,p)=>a+p.result,0)
      summary="Sum "+total+" · Mean "+(total/items.length).toLocaleString()
    } else {
      const counts=new Map()
      for(const p of parts)for(const [key,v] of p.result)counts.set(key,(counts.get(key)||0)+v)
      summary=items.length+" words · "+counts.size+" distinct\n"+[...counts].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([word,count])=>word+" × "+count).join("   ")
    }
    result.textContent=summary+"\n\n"+parts.map(p=>"Worker "+(p.index+1)+"   "+p.count+" items   "+p.elapsed.toFixed(2)+" ms compute").join("\n")+"\nCompleted in "+(performance.now()-start).toFixed(1)+" ms including startup and merge."
  } catch(err){result.textContent="Worker unavailable. Try a recent browser with Web Workers enabled."}
  finally{workers.forEach(w=>w.terminate());for(const el of form.elements)el.disabled=false}
}
