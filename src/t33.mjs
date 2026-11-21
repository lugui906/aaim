import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9535, prof = "/home/l/aaim-agent/.t33-profile", LLM=9611;
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', '--allow-file-access-from-files', '--window-size=1400,900', 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
process.on('exit', () => { try { edge.kill('SIGKILL'); } catch {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let wsUrl;
for (let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=j.find(t=>t.type==='page');if(p)wsUrl=p.webSocketDebuggerUrl;}catch{}if(!wsUrl)await sleep(400);}
const ws = new WebSocket(wsUrl); let id=0; const pend=new Map();
await new Promise(r=>ws.addEventListener('open',r));
ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}});
const send=(m,p={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}));});
await send('Runtime.enable'); await sleep(2500);
const run = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  const res = r.result || {};
  if (res.exceptionDetails) return { __exc: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
  return res.result && 'value' in res.result ? res.result.value : null;
};

console.log('=== 复现：Agent 调工具产出文件，但返回文本为空 ===');
console.log(JSON.stringify(await run(`
  const node = Org.get('leader');
  // 造一个"交付为空"的场景，看检查者收到什么
  const origChat = LLM.chat.bind(LLM);
  let captured = [];
  LLM.chat = async (opts) => {
    captured.push({ isInspector: /质量检查员/.test((opts.messages[0]||{}).content||''),
      user: (opts.messages[1]||{}).content || '' });
    return origChat(opts);
  };
  let rev;
  try {
    rev = await Inspector.review({ task:'写一个实时代码来学习99乘法', output: '' });
  } finally { LLM.chat = origChat; }
  return { captured: captured.map(c=>({ isInspector:c.isInspector, userHead: c.user.slice(0,200) })), verdict: rev.verdict, score: rev.score };
`), null, 1));
ws.close(); edge.kill(); process.exit(0);
