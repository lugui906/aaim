import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9551, prof = '/home/l/aaim-agent/.sc2-profile', OUT='/home/l/aaim-agent/shots';
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', '--force-device-scale-factor=2', '--allow-file-access-from-files', '--window-size=1460,1000', 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
process.on('exit', () => { try { edge.kill('SIGKILL'); } catch {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let wsUrl;
for (let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=j.find(t=>t.type==='page');if(p)wsUrl=p.webSocketDebuggerUrl;}catch{}if(!wsUrl)await sleep(400);}
const ws = new WebSocket(wsUrl); let id=0; const pend=new Map();
await new Promise(r=>ws.addEventListener('open',r));
ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const send=(m,p={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}));});
await send('Runtime.enable'); await send('Page.enable'); await sleep(2600);
const run = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  const res = r.result || {};
  if (res.exceptionDetails) return { __exc: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
  return res.result && 'value' in res.result ? res.result.value : null;
};
await run(`localStorage.clear(); State.org = Org.defaults(); Org.save(); OrgUI.applyMode(true); return 1;`);
await sleep(700);
console.log('=== 每个节点的显示文本 ===');
console.log(JSON.stringify(await run(`
  return [...document.querySelectorAll('#orgTree .orgnode')].map(n => ({
    name: (n.querySelector('.org-name')||{}).textContent,
    roleEl: (n.querySelector('.org-role')||{}).textContent || null,
    full: n.innerText.replace(/\\n/g,' | ').trim()
  }));
`), null, 1));
const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 260, height: 470, scale: 2 } });
fs.writeFileSync(OUT + '/side-now.png', Buffer.from(s.result.data, 'base64'));
ws.close(); edge.kill(); process.exit(0);
