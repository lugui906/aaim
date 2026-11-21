import { spawn } from 'child_process';
import fs from 'fs';
const OUT='/home/l/aaim-agent/shots';
const W = Number(process.argv[2] || 600), H = Number(process.argv[3] || 700), TAG = process.argv[4] || 'x';
const PORT = 9543, prof = '/home/l/aaim-agent/.nr2-profile';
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
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n, Buffer.from(s.result.data, 'base64')); };
await run(`localStorage.clear(); document.documentElement.dataset.theme='light'; return 1;`);
await sleep(500);
const m = await run(`
  const q=(s)=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();
    const cs=getComputedStyle(e);return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),fs:cs.fontSize};};
  const cta=document.querySelector('.org-cta');
  if(!cta) return {err:'no cta'};
  const sp=cta.querySelector('.org-cta-tx span'), go=cta.querySelector('.org-cta-go');
  const sr=sp.getBoundingClientRect(), gr=go.getBoundingClientRect();
  return {
    vw: innerWidth, vh: innerHeight,
    sidebarVisible: getComputedStyle(document.querySelector('#sidebar')).transform,
    cta: q('.org-cta'), ico: q('.org-cta-ico'), title: q('.org-cta-tx b'), sub: q('.org-cta-tx span'),
    subLines: Math.round(sr.height / parseFloat(getComputedStyle(sp).lineHeight)),
    overlapArrow: sr.right > gr.left,
    subClipped: sp.scrollWidth > sp.clientWidth + 1,
    scrollW: sp.scrollWidth, clientW: sp.clientWidth,
    pills: q('.empty .pills'),
    pillWrap: (()=>{const p=document.querySelector('.empty .pills');return p?Math.round(p.getBoundingClientRect().height):null})()
  };
`);
console.log(TAG, JSON.stringify(m));
await shot('nw-' + TAG + '.png');
ws.close(); edge.kill(); process.exit(0);
