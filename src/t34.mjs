import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9536, prof = "/home/l/aaim-agent/.t34-profile", OUT="/home/l/aaim-agent/shots", LLM=9611;
fs.rmSync(prof, { recursive: true, force: true });
try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(500) }); if (r.ok) process.exit(2); } catch {}
try { const r = await fetch(`http://127.0.0.1:${LLM}/__log`, { signal: AbortSignal.timeout(800) }); if (!r.ok) throw 0; } catch { console.error('mock 未启动'); process.exit(3); }
const edge = spawn('/opt/microsoft/msedge/msedge', ['--headless=new', `--remote-debugging-port=${PORT}`, '--user-data-dir=' + prof, '--no-first-run', '--disable-gpu', '--force-device-scale-factor=2', '--allow-file-access-from-files', '--window-size=1460,1000', 'file:///home/l/aaim-agent/aaim-agent.html'], { stdio: 'ignore' });
process.on('exit', () => { try { edge.kill('SIGKILL'); } catch {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let wsUrl;
for (let i=0;i<50&&!wsUrl;i++){try{const j=await(await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();const p=j.find(t=>t.type==='page');if(p)wsUrl=p.webSocketDebuggerUrl;}catch{}if(!wsUrl)await sleep(400);}
const ws = new WebSocket(wsUrl); let id=0; const pend=new Map(); const errs=[];
await new Promise(r=>ws.addEventListener('open',r));
ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);return;} if(m.method==='Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description||'');});
const send=(m,p={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method:m,params:p}));});
const sendT=(m,p={},ms=200000)=>Promise.race([send(m,p), sleep(ms).then(()=>({timeout:true}))]);
await send('Runtime.enable'); await send('Page.enable'); await sleep(2500);
const run = async (expr, ms=200000) => {
  const r = await sendT('Runtime.evaluate', { expression: `(async()=>{ ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true }, ms);
  if (r.timeout) return { __TIMEOUT: true };
  const res = r.result || {};
  if (res.exceptionDetails) return { __exc: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
  return res.result && 'value' in res.result ? res.result.value : null;
};
const P=(n,ok,e)=>console.log((ok?'PASS  ':'FAIL  ')+n+(e?'  :: '+e:''));
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n, Buffer.from(s.result.data, 'base64')); };

console.log('=== 1. 空交付时检查者不再看到自己的指令 ===');
const r1 = await run(`
  const origChat = LLM.chat.bind(LLM);
  let captured = null;
  LLM.chat = async (opts) => {
    if (/质量检查员/.test((opts.messages[0]||{}).content||'')) captured = (opts.messages[1]||{}).content || '';
    return origChat(opts);
  };
  let rev;
  try { rev = await Inspector.review({ task:'写一个实时代码来学习99乘法', output: '' }); }
  finally { LLM.chat = origChat; }
  return { userMsg: captured, verdict: rev.verdict, score: rev.score };
`, 60000);
console.log(JSON.stringify(r1, null, 1));
if (r1 && !r1.__exc) {
  P('★ 交付为空时明确标注，不含指令原文', /本次交付为空/.test(r1.userMsg) && !/【待审交付内容】\\n请给出评审结论/.test(r1.userMsg));
  P('内容用 <<<>>> 包住', /<<<交付内容开始>>>/.test(r1.userMsg) && /<<<交付内容结束>>>/.test(r1.userMsg));
  P('指令在内容之前', r1.userMsg.indexOf('只输出 JSON') < r1.userMsg.indexOf('<<<交付内容开始>>>'));
  P('空交付被判 reject', r1.verdict === 'reject');
}

console.log('=== 2. Agent 产出文件但文本为空 → 检查者能看到代码 ===');
await fetch(`http://127.0.0.1:${LLM}/__reset?mode=code`);
const r2 = await run(`
  // 记录检查者实际收到的内容
  window.__inspSeen = [];
  const origChat2 = LLM.chat.bind(LLM);
  LLM.chat = async (opts) => {
    if (/质量检查员/.test((opts.messages[0]||{}).content||'')) window.__inspSeen.push((opts.messages[1]||{}).content||'');
    return origChat2(opts);
  };
  OrgRuntime.running = false; OrgRuntime.abortFlag = false;
  localStorage.clear();
  State.org = Org.defaults(); State.org.enabled = true; Org.save();
  OrgBus.clear(); OrgRuntime.trace = [];
  State.settings.provider = 'custom';
  State.settings.providers.custom.baseUrl = 'http://127.0.0.1:${LLM}/v1';
  State.settings.providers.custom.apiKey = 'x';
  State.settings.providers.custom.model = 'mock';
  State.settings.stream = false; State.settings.toolConfirm = false;

  const res = await OrgRuntime.run('写一个实时代码来学习99乘法');
  const evs = OrgRuntime.trace;
  return {
    finalText: (res.text||'').slice(0,80),
    artifacts: (res.artifacts||[]).map(a=>({name:a.name, kind:a.kind, hasSource: !!a.source, srcLen: (a.source||'').length})),
    finalReview: res.review ? {v:res.review.verdict, s:res.review.score} : null,
    emptyEvents: evs.filter(e=>e.type==='node-empty').length,
    reviews: evs.filter(e=>e.type==='review').length,
    inspSaw: (window.__inspSeen||[]).map(t=>({
      len: t.length,
      hasFileName: /99乘法\.html/.test(t),
      hasCode: /乘法练习|Math\.random/.test(t),
      hasEmptyMark: /本次交付为空/.test(t)
    }))
  };
`, 150000);
console.log(JSON.stringify(r2, null, 1));
if (r2 && r2.inspSaw && r2.inspSaw.length) {
  const seen = r2.inspSaw[0];
  P('★ 检查者收到了产物清单', seen.hasFileName === true, JSON.stringify(seen));
  P('★ 检查者看到了真实代码', seen.hasCode === true);
  P('有产物时不再标「交付为空」', seen.hasEmptyMark === false);
}
P('产物被收集且带源码', r2 && r2.artifacts.length === 1 && r2.artifacts[0].hasSource && r2.artifacts[0].srcLen > 100, JSON.stringify(r2 && r2.artifacts));
P('★ 产出文件就通过检查', r2 && r2.finalReview && r2.finalReview.v === 'pass', JSON.stringify(r2 && r2.finalReview));
P('空文本不再触发"没产出"事件', r2 && r2.emptyEvents === 0);
await sleep(400);
await shot('orgE-code.png');
P('无未捕获异常', errs.length === 0, errs.slice(0,2).join(' | '));
ws.close(); edge.kill(); process.exit(0);
