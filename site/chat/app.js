(function () {
  "use strict";

  const LS_KEY = "sui_lua_ai_conversations";
  window.SUI_LUA_AI_API = "https://sui-lua-ai.sui-robloxlua-ai.workers.dev/api/generate";
  const API_URL = window.SUI_LUA_AI_API || "/api/generate";
  const MAX_CACHE = 100;
  const MODELS = {
    "Sui AI 1.1": { model: window.SUI_LUA_AI_FAST_MODEL || "gpt-4o-mini", max_tokens: 900, temperature: 0.35 },
    "Sui lua AI 1.2": { model: window.SUI_LUA_AI_QUALITY_MODEL || "gpt-4o", max_tokens: 2600, temperature: 0.2 }
  };
  let currentModel = window.SUI_LUA_AI_MODEL || "Sui lua AI 1.2";

  const RECIPE_LIST = [
    ["aimbot", [
      "local SUI_AIMBOT = {",
      "\tenabled = false,",
      "\ttarget = nil,",
      "\tfov = 70,",
      "\tsmooth = 0.12,",
      "}",
      "function SUI_AIMBOT:LookAt(part)",
      "\tlocal cam = game:GetService(\"Workspace\").CurrentCamera",
      "\tif not cam then",
      "\t\treturn",
      "\tend",
      "\tcam.CFrame = CFrame.lookAt(cam.CFrame.Position, part.Position)",
      "end",
      "function SUI_AIMBOT:Update(dt)",
      "\tif not self.enabled or not self.target then",
      "\t\treturn",
      "\tend",
      "\tself:LookAt(self.target.Position)",
      "end",
      "function SUI_AIMBOT:Shutdown() end",
      "return SUI_AIMBOT",
      ""
    ].join("\n")]
  ];

  const RECIPE_MAP = new Map(RECIPE_LIST);
  const DEFAULT_CODE = "local SUI_MODULE = { enabled = false }\nfunction SUI_MODULE:OnEnable() end\nfunction SUI_MODULE:OnDisable() end\nfunction SUI_MODULE:Step(dt) end\nfunction SUI_MODULE:Shutdown() end\nreturn SUI_MODULE\n";
  const cache = new Map();

  function cacheGet(key) { const v = cache.get(key); if (v) { cache.delete(key); cache.set(key, v); } return v; }
  function cacheSet(key, value) { cache.set(key, value); if (cache.size > MAX_CACHE) { const oldest = cache.keys().next().value; cache.delete(oldest); } return value; }

  function copyText(t) {
    const val = String(t || "");
    const fallback = () => {
      try {
        const ta = document.createElement("textarea");
        ta.value = val;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch (e) { return false; }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(val).then(() => true).catch(() => fallback());
    }
    return Promise.resolve(fallback());
  }

  function buildCodeblockHtml(preHtml) {
    const frag = document.createElement("div");
    frag.innerHTML = preHtml;
    const code = frag.querySelector("code") || frag.firstElementChild;
    const cls = code ? (code.getAttribute("class") || "") : "";
    const langM = /language-([\w-]+)/.exec(cls);
    const lang = langM ? langM[1] : "lua";
    const raw = code ? code.textContent : "";
    const btn = document.createElement("button");
    btn.className = "copy";
    btn.textContent = "Copy";
    btn.setAttribute("data-raw", encodeURIComponent(raw));
    const bar = document.createElement("div");
    bar.className = "bar";
    const langSpan = document.createElement("span");
    langSpan.textContent = lang;
    bar.appendChild(langSpan);
    bar.appendChild(btn);
    const preEl = document.createElement("pre");
    const codeEl = document.createElement("code");
    codeEl.textContent = raw;
    preEl.appendChild(codeEl);
    const cb = document.createElement("div");
    cb.className = "codeblock";
    cb.appendChild(bar);
    cb.appendChild(preEl);
    btn.addEventListener("click", () => {
      copyText(decodeURIComponent(btn.getAttribute("data-raw") || "")).then((ok) => {
        if (ok) { btn.textContent = "Copied!"; setTimeout(() => { btn.textContent = "Copy"; }, 1500); }
      });
    });
    return cb;
  }

  function renderMarkdown(content) {
    const holder = document.createElement("div");
    holder.className = "md";
    if (typeof marked === "undefined" || typeof marked.parse !== "function") { holder.textContent = content || ""; return holder; }
    const html = marked.parse(content || "");
    const pres = html.match(/<pre[\s\S]*?<\/pre>/g) || [];
    if (pres.length === 0) { holder.innerHTML = html; return holder; }
    const re = /<pre[\s\S]*?<\/pre>/g;
    let last = 0; let m; const cbs = []; let out = "";
    while ((m = re.exec(html)) !== null) {
      out += html.slice(last, m.index);
      const cb = buildCodeblockHtml(m[0]);
      cbs.push(cb);
      out += '<div class="codeblock-host"></div>';
      last = re.lastIndex;
    }
    out += html.slice(last);
    holder.innerHTML = out;
    const hosts = holder.querySelectorAll(".codeblock-host");
    cbs.forEach((cb, i) => { const host = hosts[i]; if (host) { host.appendChild(cb); } });
    return holder;
  }

  function pickKind(task) {
    const t = (task || "").toLowerCase();
    for (const [k] of RECIPE_LIST) { if (t.includes(k)) return k; }
    return "module";
  }

  function generate(task) {
    const key = (task || "").toLowerCase().trim() + "|" + (currentModel || "");
    const hit = cacheGet(key);
    if (hit) { return hit; }
    const kind = pickKind(task);
    const code = RECIPE_MAP.get(kind) || DEFAULT_CODE;
    const value = "Sui lua AI:\n\n```lua\n" + code + "```";
    cacheSet(key, value);
    return value;
  }

  let conversations = [];
  let activeId = null;
  let streaming = false;
  let streamTimer = null;
  let lastLlmStats = null;

  const $ = (id) => document.getElementById(id);

  function load() {
    try { conversations = JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch (e) { conversations = []; }
    if (!Array.isArray(conversations)) conversations = [];
    if (conversations.length === 0) { conversations.push({ id: "c1", title: "New chat", messages: [] }); activeId = "c1"; }
    else activeId = conversations[0].id;
    renderConvs();
    renderMessages();
  }

  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(conversations.slice(0, 50))); } catch (e) {} }

  function active() { return conversations.find(c => c.id === activeId) || conversations[0]; }

  function renderConvs() {
    const box = $("convs");
    box.innerHTML = "";
    for (const c of conversations) {
      const el = document.createElement("div");
      el.className = "conv" + (c.id === activeId ? " active" : "");
      const title = document.createElement("div");
      title.className = "t";
      title.textContent = c.title || "New chat";
      const meta = document.createElement("div");
      meta.className = "d";
      meta.textContent = (c.messages ? c.messages.length : 0) + " msgs";
      el.appendChild(title);
      el.appendChild(meta);
      el.onclick = () => { activeId = c.id; save(); renderConvs(); renderMessages(); };
      box.appendChild(el);
    }
  }

  function newChat() {
    conversations.push({ id: "c" + Date.now(), title: "New chat", messages: [] });
    activeId = conversations[conversations.length - 1].id;
    save();
    renderConvs();
    renderMessages();
  }

  function renderMessages() {
    const scroll = $("scroll");
    scroll.innerHTML = "";
    const inner = document.createElement("div");
    inner.className = "inner";
    const conv = active();
    const msgs = (conv && conv.messages) || [];
    if (msgs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "Sui lua AI - ask for a Roblox Lua executor script.";
      inner.appendChild(empty);
    }
    for (const m of msgs) {
      const row = document.createElement("div");
      row.className = "msg " + m.role;
      const av = document.createElement("div");
      av.className = "avatar";
      av.textContent = m.role === "user" ? "Y" : "S";
      const b = document.createElement("div");
      b.className = "bubble";
      if (m.role === "assistant") {
        b.appendChild(renderMarkdown(m.content));
      } else {
        b.textContent = m.content || "";
      }
      row.appendChild(av);
      row.appendChild(b);
      inner.appendChild(row);
    }
    scroll.appendChild(inner);
    scroll.scrollTop = scroll.scrollHeight;
  }

  async function callLlm(task, history) {
    const scroll = $("scroll");
    const metrics = { ttfb: 0, tokPerSec: 0, totalMs: 0, chars: 0, firstDeltaAt: null };
    const t0 = performance.now();
    let finished = false;
    let firstDeltaAt = null;
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ task: task, history: history, model: currentModel })
      });
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("text/event-stream")) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let full = "";
        while (!finished) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            const t = line.trim();
            if (!t.startsWith("data:")) continue;
            const payload = t.slice(5).trim();
            if (payload === "[DONE]") { finished = true; break; }
            try {
              const json = JSON.parse(payload);
              const delta = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content ? json.choices[0].delta.content : "";
              if (delta) {
                full += delta;
                metrics.chars += delta.length;
                const now = performance.now();
                if (firstDeltaAt == null) { firstDeltaAt = now; metrics.ttfb = now - t0; }
                const bubbles = scroll.querySelectorAll(".msg.assistant .bubble");
                const last = bubbles[bubbles.length - 1];
                if (last) { const mdEl = last.querySelector(".md"); if (mdEl) { mdEl.textContent = full; } else { last.textContent = full; } }
              }
            } catch (e) { /* partial chunk */ }
          }
        }
        metrics.totalMs = performance.now() - t0;
        metrics.tokPerSec = metrics.chars / Math.max(0.001, metrics.totalMs / 1000);
        lastLlmStats = metrics;
        return full;
      }
      const data = await res.json();
      if (data && data.ok) { lastLlmStats = { ttfb: 0, tokPerSec: 0, totalMs: 0, chars: String(data.text || "").length, firstDeltaAt: null }; return String(data.text || ""); }
      return null;
    } catch (e) {
      lastLlmStats = null;
      throw e;
    }
  }

  async function streamResponse(task) {
    const conv = active();
    conv.messages.push({ role: "user", content: task });
    const aiMsg = { role: "assistant", content: "" };
    conv.messages.push(aiMsg);
    if (conv.messages.length > 1) { const t = conv.title || "New chat"; conv.title = task.length > 34 ? task.slice(0, 34) + "…" : task; }
    save();
    renderConvs();
    renderMessages();

    const history = conv.messages.slice(-9, -1).map(m => ({ role: m.role, content: m.content }));
    let full = generate(task);
    let usedLlm = false;
    try { const llmText = await callLlm(task, history); if (llmText) { full = llmText; usedLlm = true; } } catch (e) { usedLlm = false; }
    aiMsg.content = full;
    renderMessages();
    if (usedLlm) {
      const s = $("stats");
      if (s) { s.textContent = "LLM " + currentModel + "  TTFB " + Math.round(lastLlmStats ? lastLlmStats.ttfb : 0) + "ms  ·  " + Math.round(lastLlmStats ? lastLlmStats.tokPerSec : 0) + " tok/s"; }
      save();
      return;
    }

    streaming = true;
    let i = 0;
    const step = () => {
      if (i === 0 && cache.has((task || "").toLowerCase().trim() + "|" + (currentModel || ""))) {
        clearInterval(streamTimer);
        streaming = false;
        return;
      }
      i += 2 + Math.floor(Math.random() * 3);
      aiMsg.content = full.slice(0, i);
      const scroll = $("scroll");
      const bubbles = scroll.querySelectorAll(".msg.assistant .bubble");
      const last = bubbles[bubbles.length - 1];
      if (last) {
        const mdEl = last.querySelector(".md");
        if (mdEl) { mdEl.textContent = aiMsg.content; } else { last.textContent = aiMsg.content; }
      }
      if (i >= full.length) { clearInterval(streamTimer); streaming = false; streamTimer = null; aiMsg.content = full; save(); return; }
      streamTimer = setInterval(step, 16);
    };
    streamTimer = setInterval(step, 16);
  }

  function send() {
    const inp = $("inp");
    const task = inp.value.trim();
    if (!task || streaming) return;
    inp.value = "";
    streamResponse(task);
  }

  $("send").onclick = send;
  $("inp").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  $("new").onclick = newChat;
  $("model").addEventListener("change", () => {
    currentModel = $("model").value;
    window.SUI_LUA_AI_MODEL = currentModel;
    const s = $("stats");
    if (s) { s.textContent = "model: " + currentModel; }
  });
  const sel = $("model");
  if (sel) { sel.value = currentModel; }

  load();
})();
