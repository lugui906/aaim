import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9552, prof = '/home/l/aaim-agent/.sc3-profile';
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', '--allow-file-access-from-files', '--window-size=1460,1000', 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
process.on('exit', () => { try { edge.kill('SIGKILL'); } catch {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let wsUrl;
for (let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=j.find(t=>t.type==='page');if(p)wsUrl=p.webSocketDebuggerUrl;}catch{}if(!wsUrl)await sleep(400);}
const ws = new WebSocket(wsUrl); let id=0; const pend=new Map();
await new Promise(r=>ws.addEventListener('open',r));
ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const send=(m,p={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}));});
await send('Runtime.enable'); await sleep(2600);
const run = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  const res = r.result || {};
  if (res.exceptionDetails) return { __exc: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
  return res.result && 'value' in res.result ? res.result.value : null;
};
await run(`localStorage.clear(); State.org = Org.defaults(); Org.save(); OrgUI.applyMode(true); return 1;`);
await sleep(700);
console.log(JSON.stringify(await run(`
  const q=(s)=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();
    return{y:Math.round(r.y),h:Math.round(r.height),x:Math.round(r.x),w:Math.round(r.width),bottom:Math.round(r.bottom)};};
  // 各节点的缩进与行高
  const nodes=[...document.querySelectorAll('#orgTree .orgnode')].map(n=>{
    const r=n.getBoundingClientRect();
    const cs=getComputedStyle(n);
    const name=(n.querySelector('.org-name')||{});
    const nr=name.getBoundingClientRect?name.getBoundingClientRect():null;
    return { name:(name.textContent||'').slice(0,8), x:Math.round(r.x), w:Math.round(r.w||r.width),
      h:Math.round(r.height), y:Math.round(r.y),
      ml: cs.marginLeft, depth: cs.getPropertyValue('--depth').trim(),
      nameX: nr?Math.round(nr.x):null,
      opsOpacity: getComputedStyle(n.querySelector('.org-acts')||n).opacity };
  });
  // 统计条
  const stats=[...document.querySelectorAll('#orgStats .ostat')].map(e=>({
    t:e.innerText.replace(/\\n/g,' '), y:Math.round(e.getBoundingClientRect().y), x:Math.round(e.getBoundingClientRect().x)
  }));
  const tree=document.querySelector('#orgTree');
  return {
    panel: q('#orgPanel'), title: q('.org-title'), statsBox: q('#orgStats'),
    tree: q('#orgTree'), foot: q('.org-foot'),
    statsRows: [...new Set(stats.map(s=>s.y))].length,
    stats,
    nodes,
    treeScrollH: tree.scrollHeight, treeClientH: tree.clientHeight,
    // 底部空白
    emptyBelow: tree ? Math.round(tree.getBoundingClientRect().bottom - (nodes.length?nodes[nodes.length-1].y+32:0)) : null
  };
`), null, 1));
ws.close(); edge.kill(); process.exit(0);
