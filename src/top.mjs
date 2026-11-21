import { spawn } from 'child_process';
import fs from 'fs';
const OUT='/home/l/aaim-agent/shots';
const W = Number(process.argv[2] || 1452), H = Number(process.argv[3] || 916);
const PORT = 9544, prof = '/home/l/aaim-agent/.tp-profile';
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', `--window-size=${W},${H}`, 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
process.on('exit', () => { try { edge.kill('SIGKILL'); } catch {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let wsUrl;
for (let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=j.find(t=>t.type==='page');if(p)wsUrl=p.webSocketDebuggerUrl;}catch{}if(!wsUrl)await sleep(400);}
const ws = new WebSocket(wsUrl); let id=0; const pend=new Map();
await new Promise(r=>ws.addEventListener('open',r));
ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const send=(m,p={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}));});
await send('Runtime.enable'); await send('Page.enable'); await sleep(2700);
const run = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  const res = r.result || {};
  if (res.exceptionDetails) return { __exc: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
  return res.result && 'value' in res.result ? res.result.value : null;
};
await run(`localStorage.clear(); document.documentElement.dataset.theme='light'; return 1;`);
await sleep(500);
console.log('=== 顶栏元素位置（viewport ' + W + '）===');
console.log(JSON.stringify(await run(`
  const bar = document.querySelector('#topbar');
  const kids = [...bar.children].map(e => {
    const r = e.getBoundingClientRect();
    return { id: e.id || e.className.slice(0,12), x: Math.round(r.x), w: Math.round(r.width),
      flex: getComputedStyle(e).flexGrow, txt: (e.innerText||'').trim().slice(0,10) };
  });
  const chip = document.querySelector('#modeChip').getBoundingClientRect();
  const barR = bar.getBoundingClientRect();
  return { vw: innerWidth, bar: {x:Math.round(barR.x), w:Math.round(barR.width)},
    kids,
    chipCenterPct: Math.round((chip.left + chip.width/2 - barR.left) / barR.width * 100) + '%' };
`), null, 1));
const s = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(OUT + '/top-' + W + '.png', Buffer.from(s.result.data, 'base64'));
ws.close(); edge.kill(); process.exit(0);
