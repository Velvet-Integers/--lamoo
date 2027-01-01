const el=id=>document.getElementById(id)
const code=el('code'), result=el('result'), run=el('run')
let worker,timeout,theorem,ready=false,checking=false
function report(msg,pass=false){result.textContent=msg;result.className=pass?'pass':''}
function done(){checking=false;clearTimeout(timeout);run.disabled=false;code.readOnly=false;el('reset').disabled=false}
function stop(message){worker?.terminate();worker=null;ready=false;done();report(message)}
async function reset(){
 try{
 const r=await (await fetch('/sol2lean/native.json')).json()
 const {transactions,fidelity,lamports}=r.replay.baseline
 if(![transactions,fidelity,lamports].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e7))throw Error()
 code.value='theorem checkHistory :\n    '+fidelity+' + '+(transactions-fidelity)+' = '+transactions+' ∧\n    '+lamports+' + '+(transactions-lamports)+' = '+transactions+' := by\n  decide'
 report('Historical outcomes and balance checks · slot '+r.replay.lastSlot+' · ready')
 }catch{report('Receipt unavailable. Enter your own theorem.')}
 run.disabled=false
}
function send(){worker.postMessage({type:'check',code:code.value.trim()+'\n#print axioms '+theorem+'\n',path:'/workspace/Check.lean',id:1});report('Checking with Lean…')}
function receive({data:m}){
 if(m.type==='error')return stop(m.data)
 if(m.type==='download')report((ready?'Loading Init':'Loading Lean')+' · '+m.done+' / '+m.total)
 if(m.type==='worker_ready'){ready=true;worker.postMessage({type:'load_snapshot',name:'init.snap'})}
 if(m.type==='snapshot_loaded'){if(!m.success)return stop(m.error||'Init failed');send()}
 if(m.type!=='check_result')return
 const lines=m.messages.map(x=>x.data||x.message||JSON.stringify(x)).join('\n')
 const ok=m.success && !m.messages.some(x=>x.severity==='error') && !/sorryAx|uses .sorry./.test(lines) && (lines.includes("'"+theorem+"' does not depend on any axioms")||lines.includes("'"+theorem+"' depends on axioms:"))
 done();report((ok?'CHECKED · ':'UNCHECKED · ')+theorem+'\n'+(lines||m.error||'No axiom inventory returned.'),ok)
}
run.onclick=()=>{
 const match=/^theorem\s+([a-zA-Z][a-zA-Z0-9_]*)\b/.exec(code.value.trim())
 if(!match||/\b(axiom|sorry|admit|unsafe|import|run_tac|run_cmd|initialize|macro|syntax|elab|def|example|instance|set_option|opaque|partial|native_decide)\b|#|--|\/[-]|["\u0000-\u0008]/.test(code.value)||code.value.match(/\btheorem\b/g)?.length!==1)return report('Enter one named theorem. Imports, extra commands, comments and admitted proofs are disabled.')
 theorem=match[1];checking=true;run.disabled=true;code.readOnly=true;el('reset').disabled=true
 timeout=setTimeout(()=>stop('Check timed out. Retry on a desktop browser.'),180000)
 if(ready)return send()
 report('Starting isolated worker…')
 try{worker=new Worker('/lean-check/worker.js');worker.onerror=e=>stop(e.message||'Worker stopped. Check browser memory and isolation.');worker.onmessage=receive;worker.postMessage({type:'start_worker'})}catch(e){stop(e.message)}
}
code.oninput=()=>report('Source edited · check again')
el('reset').onclick=reset
if(!crossOriginIsolated&&'serviceWorker' in navigator&&!sessionStorage.getItem('lean-isolation')){
 sessionStorage.setItem('lean-isolation','1')
 navigator.serviceWorker.register('/lean-check/isolate.js').then(()=>navigator.serviceWorker.ready).then(()=>location.reload()).catch(()=>report('Isolation unavailable in this browser. Open in a new tab.'))
}else if(!crossOriginIsolated){report('Cross-origin isolation unavailable. Open in a new tab on HTTPS.');el('reset').disabled=true}
else {
 sessionStorage.removeItem('lean-isolation')
 const puzzle=leanPuzzle(new URLSearchParams(location.search))
 if(puzzle){code.value=puzzle;run.disabled=false;report('Daily puzzle loaded from an allowlisted link · nothing has run · press Check with Lean')}
 else reset()
}
