import { spawn } from 'child_process';
import fs from 'fs';
const PORT = 9545, prof = "/home/l/aaim-agent/.t35-profile", OUT="/home/l/aaim-agent/shots", LLM=9611;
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

const setup = `
  localStorage.clear();
  State.org = Org.defaults(); State.org.enabled = true; Org.save();
  OrgBus.clear(); OrgRuntime.trace = [];
  State.settings.provider = 'custom';
  State.settings.providers.custom.baseUrl = 'http://127.0.0.1:${LLM}/v1';
  State.settings.providers.custom.apiKey = 'x';
  State.settings.providers.custom.model = 'mock';
  State.settings.stream = false; State.settings.toolConfirm = false;
  UI.newSession(); OrgUI.applyMode(true);
`;

console.log('=== 1. 运行后写入会话 ===');
await fetch(`http://127.0.0.1:${LLM}/__reset?mode=code`);
const r1 = await run(`${setup}
  document.querySelector('#orgGoal').value = '写一个实时代码来学习99乘法';
  document.querySelector('#orgRunBtn').click();
  for (let i=0;i<120 && OrgRuntime.running;i++) await new Promise(z=>setTimeout(z,1000));
  await new Promise(z=>setTimeout(z,800));
  const s = State.current();
  const orgMsgs = s.messages.filter(m=>m.orgRun);
  return {
    msgCount: s.messages.length,
    orgMsgCount: orgMsgs.length,
    content: orgMsgs[0] ? (orgMsgs[0].content||'').slice(0,50) : null,
    goal: orgMsgs[0] ? orgMsgs[0].orgRun.goal : null,
    verdict: orgMsgs[0] ? orgMsgs[0].orgRun.verdict : null,
    score: orgMsgs[0] ? orgMsgs[0].orgRun.score : null,
    artifacts: orgMsgs[0] ? orgMsgs[0].orgRun.artifacts : null,
    traceLen: orgMsgs[0] ? orgMsgs[0].orgRun.trace.length : 0,
    lsSize: (localStorage.getItem(Store.pre+'sessions')||'').length,
    historyCards: document.querySelectorAll('#orgHistory .oh-card').length,
    historyVisible: (()=>{const h=document.querySelector('#orgHistory');return h?getComputedStyle(h).display!=='none':false})()
  };
`, 200000);
console.log(JSON.stringify(r1, null, 1));
if (r1 && !r1.__exc && !r1.__TIMEOUT) {
  P('★ 运行结果写入会话', r1.orgMsgCount === 1, 'orgMsgs=' + r1.orgMsgCount);
  P('带目标/结论/分数/产物', !!r1.goal && r1.verdict === 'pass' && r1.artifacts && r1.artifacts.length === 1, JSON.stringify({g:r1.goal, v:r1.verdict, s:r1.score, a:r1.artifacts}));
  P('轨迹被精简保存', r1.traceLen > 0 && r1.traceLen < 60, 'trace=' + r1.traceLen);
  P('已落 localStorage', r1.lsSize > 500, r1.lsSize + 'B');
  P('★ 历史区显示 1 张卡片', r1.historyCards === 1 && r1.historyVisible, 'cards=' + r1.historyCards);
}
await sleep(400);
await shot('orgF-history.png');

console.log('=== 2. 刷新后仍在 ===');
await run(`location.reload(); return 1`);
await sleep(3500);
const r2 = await run(`
  const s = State.current();
  const orgMsgs = s.messages.filter(m=>m.orgRun);
  OrgUI.applyMode(true);
  await new Promise(z=>setTimeout(z, 600));
  return { msgCount: s.messages.length, orgMsgCount: orgMsgs.length,
    goal: orgMsgs[0] ? orgMsgs[0].orgRun.goal : null,
    historyCards: document.querySelectorAll('#orgHistory .oh-card').length };
`, 60000);
console.log(JSON.stringify(r2));
if (r2 && !r2.__exc) {
  P('★ 刷新后运行记录还在', r2.orgMsgCount === 1, 'orgMsgs=' + r2.orgMsgCount);
  P('★ 历史卡片重建成功', r2.historyCards === 1, 'cards=' + r2.historyCards);
}

console.log('=== 3. 切回普通模式也能看到 ===');
const r3 = await run(`
  document.querySelector('#modeChip').click();
  await new Promise(z=>setTimeout(z, 600));
  const s = State.current();
  return { enabled: State.org.enabled,
    streamVisible: getComputedStyle(document.querySelector('#stream')).display !== 'none',
    msgs: s.messages.length,
    hasOrgRun: s.messages.some(m=>m.orgRun) };
`, 30000);
console.log(JSON.stringify(r3));
P('切回普通模式对话流可见', r3 && r3.streamVisible === true);
P('★ 企业任务出现在对话里', r3 && r3.hasOrgRun === true);

P('无未捕获异常', errs.length === 0, errs.slice(0,2).join(' | '));
ws.close(); edge.kill(); process.exit(0);
