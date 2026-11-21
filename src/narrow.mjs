import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9542, prof = '/home/l/aaim-agent/.nr-profile', OUT='/home/l/aaim-agent/shots';
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', '--allow-file-access-from-files', '--window-size=600,520', 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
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
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n, Buffer.from(s.result.data, 'base64')); };
await run(`localStorage.clear(); document.documentElement.dataset.theme='light'; return 1;`);

for (const w of [600, 480, 390]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 700, deviceScaleFactor: 2, mobile: w < 900 });
  await sleep(700);
  const m = await run(`
    const q=(s)=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();
      const cs=getComputedStyle(e);
      return{x:Math.round(r.x),w:Math.round(r.width),h:Math.round(r.height),fs:cs.fontSize,pad:cs.padding};};
    const cta=document.querySelector('.org-cta');
    if(!cta) return 'no cta';
    const ico=cta.querySelector('.org-cta-ico'), tx=cta.querySelector('.org-cta-tx');
    const b=cta.querySelector('.org-cta-tx b'), sp=cta.querySelector('.org-cta-tx span'), go=cta.querySelector('.org-cta-go');
    const sr=sp.getBoundingClientRect(), gr=go.getBoundingClientRect(), tr=tx.getBoundingClientRect();
    return {
      vw: innerWidth,
      cta: q('.org-cta'), ico: q('.org-cta-ico'),
      title: q('.org-cta-tx b'), sub: q('.org-cta-tx span'),
      subLines: Math.round(sr.height / parseFloat(getComputedStyle(sp).lineHeight)),
      // 副标题是否被箭头压住
      subRight: Math.round(sr.right), goLeft: Math.round(gr.left),
      overlapArrow: sr.right > gr.left,
      // 副标题是否溢出卡片
      ctaRight: Math.round(cta.getBoundingClientRect().right),
      subOverflowCard: sr.right > cta.getBoundingClientRect().right,
      // 文字块总宽
      txW: Math.round(tr.width),
      // 是否被裁切（scrollWidth > clientWidth）
      subClipped: sp.scrollWidth > sp.clientWidth + 1
    };
  `);
  console.log('宽度 ' + w + ':', JSON.stringify(m));
  await shot('narrow-' + w + '.png');
}
ws.close(); edge.kill(); process.exit(0);
