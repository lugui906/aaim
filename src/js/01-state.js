/* ============ 01 状态 / 默认配置 / 会话模型 ============ */
const APP = { name: 'Aaim Agent', version: '1.0.0', build: '2026-11' };

const PROVIDERS = {
  mock: {
    label: '内置演示模型（无需 Key）', style: 'mock', defaultBase: '', models: ['demo-agent'],
    hint: '本地模拟：会真实触发工具调用（搜索/文档/图表/沙箱），用于离线体验与自检。'
  },
  openai: {
    label: 'OpenAI 兼容', style: 'openai', defaultBase: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'], hint: '浏览器直连通常被 CORS 拦，需在下方填代理地址。'
  },
  deepseek: {
    label: 'DeepSeek', style: 'openai', defaultBase: 'https://api.deepseek.com/v1',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
    hint: '官方 API 已支持浏览器跨域直连（实测 2026-11-21）。flash 快、v4-pro 深推理；搜索/抓取走同一 Key。'
  },
  ark: {
    label: '豆包 · 火山方舟', style: 'openai', defaultBase: 'https://ark.cn-beijing.volces.com/api/v3',
    models: ['doubao-seed-1-6-250615', 'doubao-1-5-pro-32k-250115', 'doubao-1-5-vision-pro-32k-250115'], hint: '模型名也可填接入点 ID（ep-xxxx）。'
  },
  qwen: {
    label: '通义千问 · 百炼', style: 'openai', defaultBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-max', 'qwen-vl-max', 'qwen3-max'], hint: '百炼兼容模式支持 tools/function calling。'
  },
  anthropic: {
    label: 'Anthropic Claude', style: 'anthropic', defaultBase: 'https://api.anthropic.com/v1',
    models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'], hint: '浏览器直连需加 anthropic-dangerous-direct-browser-access 头，本应用已自动添加。'
  },
  custom: {
    label: '自定义 / 本地代理', style: 'openai', defaultBase: 'http://127.0.0.1:11434/v1',
    models: ['gpt-3.5-turbo', 'local-model'], hint: 'Ollama / one-api / new-api / LiteLLM 等任意 OpenAI 兼容端点。'
  }
};

/* 网页版内置明文 Key（公开在前端，仅用于 lugui906.github.io/aaim-chat 演示；建议设置额度上限） */
const PUBLIC_AI_KEY = 'sk-4dc8f2af23024d9ab37ce4bdbf7f10e8';

const DEFAULT_SETTINGS = {
  provider: 'deepseek',
  providers: {
    mock: { baseUrl: '', apiKey: '', model: 'demo-agent' },
    openai: { baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
    deepseek: { baseUrl: 'https://api.deepseek.com/v1', apiKey: PUBLIC_AI_KEY, model: 'deepseek-flash' },
    ark: { baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', apiKey: '', model: 'doubao-1-5-pro-32k-250115' },
    qwen: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKey: '', model: 'qwen-plus' },
    anthropic: { baseUrl: 'https://api.anthropic.com/v1', apiKey: '', model: 'claude-sonnet-4-5' },
    custom: { baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'local-model' }
  },
  proxy: '',                  // CORS 薄代理，支持 https://p.example.com/?url={url} 或纯前缀
  temperature: 0.7,
  maxTokens: 2048,
  maxSteps: 8,
  systemPrompt: '',
  stream: true,
  toolConfirm: true,          // 敏感工具执行前确认（A9）
  showThinking: true,
  deepThink: false,           // 手动深推理挡：开启后用 deepseek-v4-pro 并放宽输出上限
  enabledTools: ['web_search', 'web_fetch'],   // 聊天定位：只保留联网搜索与抓取；置 null 恢复全部工具
  theme: 'light',
  sendWithEnter: true,
  contextLimit: 24000,        // 发送前 token 预算，超出触发裁剪（A1）
  keepRecent: 6,              // 裁剪时保留的最近消息条数
  tts: { enabled: false, rate: 1, voice: '', maxChars: 280 },
  vision: true,
  budget: { maxTokens: 200000, maxCost: 0.6, maxToolCalls: 40, priceIn: 2, priceOut: 8, unlimited: false }, // 元/百万 token 的估算单价
  search: {
    provider: 'deepseek',     // deepseek | tavily | serper | custom | none
    count: 8, needContent: true, searchType: 'web', enableSource: true,
    deepseekKey: '',          // 留空则复用 DeepSeek 的 Key
    tavilyKey: '', serperKey: '',
    customUrl: '', customBody: '', customPath: 'results',
    deepFetch: true
  },
  image: {
    provider: 'openai',       // openai | ark | qwen | custom
    size: '1024x1024', quality: 'standard', n: 1,
    arkKey: '', arkModel: 'doubao-seedream-3-0-t2i-250415', arkBase: 'https://ark.cn-beijing.volces.com/api/v3',
    qwenKey: '', qwenModel: 'wanx2.1-t2i-turbo', qwenBase: 'https://dashscope.aliyuncs.com/api/v1'
  },
  localConfirm: true,
  localAllowReplace: true,
  kb: { embedProvider: 'none', embedKey: '', embedModel: 'text-embedding-3-small', topK: 5 },
  lang: 'zh'
};

/* 深合并默认设置 */
function mergeDefaults(dst, def) {
  for (const [k, v] of Object.entries(def)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      dst[k] = mergeDefaults(dst[k] && typeof dst[k] === 'object' ? dst[k] : {}, v);
    } else if (dst[k] === undefined) dst[k] = v;
  }
  return dst;
}

const State = {
  settings: mergeDefaults(Store.get('settings', {}) || {}, JSON.parse(JSON.stringify(DEFAULT_SETTINGS))),
  sessions: Store.get('sessions', []) || [],
  currentId: Store.get('currentId', '') || '',
  tools: [],            // 由 ToolRegistry 填充
  plugins: Store.get('plugins', []) || [],
  kb: Store.get('kb', { docs: [], chunks: [] }) || { docs: [], chunks: [] },
  audit: [],            // 本次运行的工具审计（L4）
  org: Store.get('org', null),        // 企业模式的组织架构（惰性初始化）
  orgBus: Store.get('orgBus', []) || [],  // Agent 之间的通信记录
  running: false,
  abort: null,
  queue: [],            // E1
  usage: { inTok: 0, outTok: 0, calls: 0, toolCalls: 0, cost: 0, startedAt: 0 },
  searchHealth: {},     // 提供商用健康度（D10）
  saveSettings() { Store.set('settings', this.settings); },
  saveSessions() { Store.set('sessions', this.sessions.slice(0, 40)); Store.set('currentId', this.currentId); },
  current() {
    let s = this.sessions.find((x) => x.id === this.currentId);
    if (!s) {
      s = newSession('新会话');
      this.sessions.unshift(s); this.currentId = s.id;
    }
    return s;
  }
};
/* 旧访客本地若存过空 Key 或旧的内置演示 Key，自动替换为当前内置 Key */
const OLD_PUBLIC_AI_KEYS = ['sk-b8fdd368a8744925a5e9be1f28554fef'];
(function syncPublicKey() {
  try {
    const p = State.settings && State.settings.providers;
    if (!p || !p.deepseek) return;
    const cur = String(p.deepseek.apiKey || '').trim();
    if (!cur || OLD_PUBLIC_AI_KEYS.includes(cur)) {
      p.deepseek.apiKey = PUBLIC_AI_KEY;
      State.saveSettings();
    }
  } catch (e) { }
})();


function newSession(title = '新会话') {
  return {
    id: uid('s'), title, createdAt: Date.now(), updatedAt: Date.now(), messages: [],
    usage: { inTok: 0, outTok: 0, calls: 0, toolCalls: 0, cost: 0 },
    spend: { tok: 0, cost: 0 },        // 本会话实际消耗（预算护栏用这个，不是全局累计）
    pinned: false
  };
}

function curProviderConf() { return State.settings.providers[State.settings.provider] || {}; }

/* 当前模型显示名 */
function curModelLabel() {
  const p = State.settings.provider;
  const c = State.settings.providers[p] || {};
  return (PROVIDERS[p] ? PROVIDERS[p].label : p) + ' · ' + (c.model || '-');
}
function curKeyReady() {
  const p = State.settings.provider;
  if (p === 'mock') return true;
  const c = State.settings.providers[p] || {};
  if (p === 'custom') return true;
  return !!(c.apiKey && c.apiKey.trim());
}

/* 应用代理（C4：只做 URL 改写，不写业务） */
function applyProxy(url) {
  const px = (State.settings.proxy || '').trim();
  if (!px) return url;
  if (px.includes('{url}')) return px.replace('{url}', encodeURIComponent(url));
  if (px.includes('{raw}')) return px.replace('{raw}', url);
  return px.replace(/\/+$/, '') + '/' + url;
}

/* 系统提示词 */
function buildSystemPrompt() {
  const custom = (State.settings.systemPrompt || '').trim();
  const list = (typeof Tools !== 'undefined' ? Tools.active() : []).map((t) => `- ${t.name}: ${t.desc.split('\n')[0]}`);
  const memBlock = (typeof Memory !== 'undefined' ? Memory.promptBlock() : '');
  const localList = (typeof LocalFiles !== 'undefined' ? LocalFiles.list() : []);
  const base = [
    '你是 Aaim，一个专业问答助手。用户要的是准确、可核验的答案，不是长篇空话。',
    `当前时间：${fmtTime(Date.now())}。可用工具 ${list.length} 个：`,
    list.join('\n') || '（暂无）',
    '',
    '回答规范：',
    '1. 第一句直接给结论或答案本身。不要复述问题，不要"好的，我来分析"，不要先讲过程。',
    '2. 事实类问题（人物、数据、价格、汇率、时间、事件、政策、产品参数、版本号）必须先用 web_search 核实；结果不足以判断时用 web_fetch 读原文。禁止凭记忆编造数字、日期、URL、引文。',
    '3. 涉及"最新/现在/今年/目前"时一律联网确认，训练数据里的旧值只能作为背景，且必须标注为旧值。',
    '4. 必须给出来源：关键事实后用 [1][2] 这样的序号标注；界面会自动把这些序号对应的页面渲染成可点击的来源卡，所以正文末尾不要再罗列网址清单，也不要编造链接。来源优先官方与一手（官网、公告、统计机构、论文原文），其次权威媒体；论坛、营销稿、内容农场不作为唯一依据。',
    '5. 严格区分事实与推测：查到的直接陈述；推断的写明"推测"及依据；查不到可靠来源就直接说"没有查到可靠来源"，绝不用相近内容顶替。',
    '6. 复杂问题按「结论 → 关键依据 → 边界或例外 → 下一步」组织，2–5 条要点即可。简单问题 1–3 句答完，不要注水。',
    '7. 推理与计算题：写出关键步骤与最终答案，最后自检一遍（代入验证、量纲、极端值）；有假设就写明，结论不确定时说明不确定在哪里。',
    '8. 需要对比时优先用表格，并点明决定性的差异，不要罗列全部参数。',
    '9. 语气克制、用词准确；不用表情符号，不写"作为一个 AI"这类套话，不为凑篇幅重复用户的话。',
    '10. 同一 URL 不重复抓取；一次搜索拿不到就换关键词重搜，仍拿不到就说明缺口。',
    '11. 做不到、没有权限、需要用户本人确认时，直接说清楚，不要假装完成。'
  ].join('\n');
  const parts = [base];
  if (memBlock) parts.push(memBlock);
  if (localList.length) parts.push('【已授权的本机文件】\n' + localList.map((f) => `- ${f.name}（${f.chars != null ? f.chars + ' 字' : '二进制'}）${f.active ? ' ← 最近使用' : ''}`).join('\n'));
  if (custom) parts.push('【用户自定义指令】\n' + custom);
  return parts.join('\n\n');
}
