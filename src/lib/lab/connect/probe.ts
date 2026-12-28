import { buildDocument } from "../sandbox";
import type { Spec, TestResult } from "../types";
export type Inspection = { variant: string; width: number; tests: TestResult[]; renderMs: number };

// This fixed test only runs inside a throwaway copy of the offline document.
const check = `<script>
(function(){
 const root=document.getElementById("app")
 const width=document.documentElement.scrollWidth
 const tests=[]
 const record=(name,pass,detail)=>tests.push({name,pass,status:pass?"pass":"fail",detail})
 record("Page fits viewport",width<=innerWidth+1,width+" px in "+innerWidth+" px")
 const button=root.querySelector('button[data-fid="add"],button[data-fid="star"],button[data-fid^="a"],input[type="checkbox"],button[data-fid="data"]')
 const control=root.querySelector('input:not([type="checkbox"]),textarea,select')
 const before=root.innerHTML
 let ok=false,note="No usable control found"
 if(button){
   const checked=button.checked
   note=button.getAttribute("data-fid")||button.tagName
   button.click()
   ok=root.innerHTML!==before||button.checked!==checked
 }else if(control){
   const old=control.value
   if(control.tagName==="SELECT")control.selectedIndex=control.selectedIndex===0?1:0
   else control.value=control.type==="number"?String(Number(old)+1):old+"?"
   control.dispatchEvent(new Event("input",{bubbles:true}))
   control.dispatchEvent(new Event("change",{bubbles:true}))
   note=control.getAttribute("data-fid")||control.tagName
   ok=control.value!==old
 }
 record("Control responds",ok,note)
 parent.postMessage({q:"???",type:"inspection",tests},"*")
})()
</script>`;
export function inspectable(s: Spec) {
  return buildDocument(s).replace("</body>", () => check + "</body>");
}
// Also serialised into a fresh, provider-owned about:blank tab. No closures or external URLs.
export function inspectFrame(html: string, width: number, variant: string): Promise<Inspection> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText =
      "position:fixed;top:0;left:-5000px;height:840px;border:0;width:" + width + "px";
    let ready: Inspection | undefined;
    const end = () => {
      clearTimeout(timer);
      window.removeEventListener("message", message);
      frame.remove();
    };
    const timer = setTimeout(() => {
      end();
      reject(new Error("Check timed out."));
    }, 10000);
    function message(e: MessageEvent) {
      if (e.source !== frame.contentWindow || e.data?.q !== "???" || !Array.isArray(e.data.tests))
        return;
      if (e.data.type === "ready")
        ready = { width, variant, renderMs: e.data.renderMs, tests: e.data.tests };
      if (ready && e.data.type === "inspection") {
        ready.tests.push(...e.data.tests);
        end();
        resolve(ready);
      }
    }
    window.addEventListener("message", message);
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
export const inspectAll = (specs: Spec[], run = inspectFrame) =>
  Promise.all(specs.flatMap((s, i) => [375, 1280].map((w) => run(inspectable(s), w, "ABC"[i]!))));
