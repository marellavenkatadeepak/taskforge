// Each worker receives one disjoint slice. Inputs stay in the current browser.
self.onmessage = ({data: {items, kind, index}}) => {
  const t = performance.now()
  let result
  if (kind === "text") {
    const counts = new Map()
    for (const word of items) counts.set(word,(counts.get(word)||0)+1)
    result = [...counts]
  } else {
    result = items.reduce((a,b)=>a+b,0)
  }
  self.postMessage({index,result,count:items.length,elapsed:performance.now()-t})
}
