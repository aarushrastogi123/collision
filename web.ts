import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { cpus, totalmem, freemem } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { claims } from "./agents.js";
export async function snapshot(command: string, root: string) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [process.argv[1], command, root, "--json"],
    { timeout: 20000, maxBuffer: 4194304, windowsHide: true },
  );
  return JSON.parse(stdout);
}
function ticks() {
  const times = cpus().map((c) => c.times);
  return {
    idle: times.reduce((n, t) => n + t.idle, 0),
    sum: times.reduce(
      (n, t) => n + Object.values(t).reduce((a, b) => a + b, 0),
      0,
    ),
  };
}
export function serve(root: string, storage: string, port: number) {
  const key = randomBytes(20).toString("hex");
  let host = "",
    last = ticks(),
    cache = "",
    stamp = 0,
    job: Promise<void> | undefined;
  async function refresh() {
    const data = await snapshot("today", root);
    const now = ticks(),
      cpu = Math.round(
        100 * (1 - (now.idle - last.idle) / Math.max(1, now.sum - last.sum)),
      );
    last = now;
    cache = JSON.stringify({
      ...data,
      cpu,
      memory: Math.round(100 * (1 - freemem() / totalmem())),
      agents: claims(root, storage),
      time: new Date().toISOString(),
    });
    stamp = Date.now();
  }
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
    );
    if (
      req.headers.host !== host ||
      req.method !== "GET" ||
      !req.url?.startsWith("/" + key + "/")
    ) {
      res.writeHead(404).end();
      return;
    }
    if (req.url === "/" + key + "/") {
      res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(page);
      return;
    }
    if (req.url !== "/" + key + "/state") {
      res.writeHead(404).end();
      return;
    }
    try {
      if (Date.now() - stamp > 3000)
        await (job ??= refresh().finally(() => {
          job = undefined;
        }));
      res.writeHead(200, { "Content-Type": "application/json" }).end(cache);
    } catch {
      res.writeHead(503).end();
    }
  });
  server.on("error", () => {
    console.error("Dashboard unavailable. Try a different --port.");
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () => {
    const addr = server.address();
    if (!addr || typeof addr === "string") return;
    host = "127.0.0.1:" + addr.port;
    console.log("http://" + host + "/" + key + "/");
  });
}
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Collision · Workspace</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1250px;padding:28px 5vw;color:#172822;background:#f4f6f2;font:15px system-ui}header,nav,section{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{border-bottom:1px solid #ccd5cc;padding-bottom:23px}b{font-size:21px;letter-spacing:-1px}b:before{content:"◩";color:#07865d;margin-right:9px}small{margin-left:auto;font:12px monospace;color:#386653}h1{font-size:clamp(26px,4vw,44px);letter-spacing:-1.5px;margin:38px 0 20px;overflow-wrap:anywhere}section{gap:0;background:#11382e;color:white;border-radius:14px;padding:20px 0}article{padding:4px 22px;flex:1;min-width:140px;border-left:1px solid #ffffff26;color:#b9dccd;font-size:13px}strong{display:block;font:28px monospace;color:white;margin-top:8px}nav{margin:30px 0 14px;gap:6px}button,input,a{padding:10px 14px;font:inherit;border:1px solid #d7ded8;border-radius:8px;background:white;color:#17352e;cursor:pointer;text-decoration:none}button[aria-pressed=true]{background:#176b51;color:white;border-color:#176b51}input{margin-left:auto;max-width:100%;cursor:text}main{background:white;border:1px solid #dce2dc;border-radius:12px;overflow:hidden}div{display:flex;padding:17px 20px;gap:12px;flex-wrap:wrap}div+div{border-top:1px solid #e2e7e3}span{flex:1;min-width:135px;overflow-wrap:anywhere;font:14px/1.55 monospace}em{font:12px system-ui;display:block;color:#53685f;text-transform:capitalize;margin-bottom:4px}footer{margin-top:16px;color:#54675e;font-size:13px}

button:not([aria-pressed=true]):hover,a:hover{background:#e6f3eb}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #199568;outline-offset:2px}
header b{display:flex;align-items:center}header b:before{content:"";width:21px;height:21px;border-radius:5px;background:linear-gradient(135deg,#00895f 44%,transparent 45% 55%,#133e33 56%)}
main div:hover{background:#f5faf6}main em{color:#52675e;margin-bottom:6px}
nav input{min-width:150px;flex:1;max-width:280px}article:first-child{border:0}article:first-child strong{color:#f6ce8d}
@media(max-width:1070px){nav input{flex-basis:100%;max-width:none}}
@media(max-width:800px){
 body{padding:18px 4vw;font-size:14px}
 header{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding-bottom:16px}
 header a{text-align:center}header small{font-size:11px;text-align:right}
 h1{margin:21px 0 15px;letter-spacing:-.8px}
 section{display:grid;grid-template-columns:repeat(6,1fr);padding:14px 0;row-gap:14px}
 article{grid-column:span 2;min-width:0;padding:0 8px;text-align:center;font-size:12px}
 article:nth-child(n+4){grid-column:span 3}article:nth-child(4){border:0}
 strong{font-size:22px;margin-top:4px}
 nav{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:18px 0 12px}
 nav button{min-width:0;padding:11px 2px;font-size:13px}
 nav input{width:100%;grid-column:1/-1;font-size:16px}
 main div{padding:14px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 main span{min-width:0;font-size:13px}main span:last-child:nth-child(odd){grid-column:1/-1}
}
@media(max-width:460px){nav button[data-tab=environmentHints]{font-size:0}nav button[data-tab=environmentHints]:after{content:"Env";font-size:13px}}
@media(max-width:360px){nav button{font-size:12px}article{font-size:11px;padding:0 3px}main div{padding:12px}header{grid-template-columns:1fr 1fr}}
header b:before{display:none}</style><header><b><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="29" height="29" style="margin-right:9px" aria-hidden="true" role="img" aria-label="Collision"><rect width="29" height="29" style="margin-right:9px" aria-hidden="true" rx="29" fill="#09221f"/><path fill="#41ecc0" d="M10 44 44 10h30L40 44l10 10-15 15z"/><path fill="#ffba68" d="M118 84 84 118H54l34-34-10-10 15-15z"/><path fill="#f4fff9" d="m64 47 5 12 12 5-12 5-5 12-5-12-12-5 12-5z"/></svg>Collision</b><small id="live" role="status">Connecting…</small><button id="pause">Pause</button><a id="save" download="collision.json">Export JSON</a></header>
<h1 id="title">Workspace</h1><section></section><nav><input type="search" placeholder="Filter rows" aria-label="Filter rows"></nav><main></main><footer>Local only · Host CPU and memory usage · Refreshes every five seconds</footer>
<script>
const el=s=>document.querySelector(s),node=(tag,t)=>{let n=document.createElement(tag);n.textContent=t;return n}
let data,tab='details',paused=false,busy=false,link
const tabs={details:'Resources',listeners:'Ports',inventory:'Projects',changes:'Changes',commands:'Tasks',environmentHints:'Environment',rows:'Review',agents:'Agents'}
for(const [k,v] of Object.entries(tabs)){const b=node('button',v);b.dataset.tab=k;b.setAttribute('aria-label',v);b.onclick=()=>{tab=k;el('input').value='';draw()};el('nav').insertBefore(b,el('input'))}
function draw(){
 if(!data)return
 el('h1').textContent=data.inventory[0].project.replace(/^1[/]/,'')+' / '+(data.summary.branch.startsWith('Git unavailable')?'Local folder':data.summary.branch)
 el('section').replaceChildren(...Object.entries({'Review':data.rows.length,'Changed files':data.changes.length,'Projects':data.inventory.length,'CPU':data.cpu+'%','Memory':data.memory+'%'}).map(([k,v])=>{let a=node('article',k);a.append(node('strong',v));return a}))
 document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===tab))
 const q=el('input').value.toLowerCase()
 const rows=data[tab].filter(r=>Object.values(r).join(' ').toLowerCase().includes(q))
 el('main').replaceChildren(...rows.map(row=>{let d=node('div','');for(let [k,v] of Object.entries(row)){let s=node('span','');s.append(node('em',k),String(v));d.append(s)}return d}))
 if(!rows.length)el('main').append(node('div',q?'No matching rows.':'No entries in '+tabs[tab].toLowerCase()+'.'))
}
async function load(){
 if(paused||busy)return;busy=true
 try{const r=await fetch('state');if(!r.ok)throw Error();const next=await r.json();if(paused)return;data=next;draw();el('#live').textContent='Updated '+new Date(data.time).toLocaleTimeString();if(link)URL.revokeObjectURL(link);el('#save').href=link=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))}
 catch{el('#live').textContent='Refresh failed · retrying'}finally{busy=false}
}
el('input').oninput=draw;el('#pause').onclick=()=>{paused=!paused;el('#pause').textContent=paused?'Resume':'Pause';if(!paused)load()}
load();setInterval(load,5000)
</script></html>`;
