import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9541, prof = '/home/l/aaim-agent/.lk2-profile', OUT='/home/l/aaim-agent/shots';
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', '--allow-file-access-from-files', '--window-size=1452,916', 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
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
await sleep(600);

console.log('=== .org-cta 内部布局量测 ===');
console.log(JSON.stringify(await run(`
  const q=(s)=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();
    const cs=getComputedStyle(e);
    return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),
      fs:cs.fontSize,lh:cs.lineHeight,disp:cs.display,gap:cs.gap,pad:cs.padding}};
  const cta = document.querySelector('.org-cta');
  if (!cta) return 'no cta';
  const ico = cta.querySelector('.org-cta-ico');
  const tx  = cta.querySelector('.org-cta-tx');
  const b   = cta.querySelector('.org-cta-tx b');
  const sp  = cta.querySelector('.org-cta-tx span');
  const go  = cta.querySelector('.org-cta-go');
  return {
    cta: q('.org-cta'), ico: q('.org-cta-ico'), tx: q('.org-cta-tx'),
    title: q('.org-cta-tx b'), sub: q('.org-cta-tx span'), go: q('.org-cta-go'),
    // 图标右边缘 vs 文字左边缘（>0 才有间隙）
    gapIcoTx: Math.round(tx.getBoundingClientRect().left - ico.getBoundingClientRect().right),
    // 副标题是否折行
    subH: Math.round(sp.getBoundingClientRect().height),
    subLines: Math.round(sp.getBoundingClientRect().height / parseFloat(getComputedStyle(sp).lineHeight)),
    // 文字有没有被箭头挤压
    txRight: Math.round(tx.getBoundingClientRect().right),
    goLeft: Math.round(go.getBoundingClientRect().left),
    // 整个 empty 区域
    hint: q('#composer .hint'),
    hintVisible: (()=>{const h=document.querySelector('#composer .hint');return h?getComputedStyle(h).display!=='none':null})()
  };
`), null, 1));
await shot('cmp2-normal.png');
ws.close(); edge.kill(); process.exit(0);
