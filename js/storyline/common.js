/**
 * 主线章节页面公共逻辑：按 ?id= 加载章节数据并渲染正文
 * 数据：data/storyline/storyline.json（索引）+ data/storyline/<id>.json（正文）
 * 规则见 rules/storylinerules.html；样式见 css/storyline.css
 * 用法：
 *   <script src="../js/common/tags.js"></script>
 *   <script src="../js/storyline/common.js"></script>
 *   Storyline.boot({ id: "moon" });
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof define === "function" && define.amd) define([], () => api);
  root.Storyline = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  const INDEX_PATH = "data/storyline/storyline.json";

  function $(id) {
    return document.getElementById(id);
  }

  function asset(path) {
    if (!path) return path;
    if (/^(?:https?:\/\/|data:|\/)/i.test(path)) return path;
    const rootPath = window.APP_ROOT == null ? "" : String(window.APP_ROOT);
    return rootPath + String(path).replace(/^\.\//, "");
  }

  async function loadJson(path) {
    const res = await fetch(asset(path));
    if (!res.ok) throw new Error(path + " " + res.status);
    const text = await res.text();
    if (!String(text || "").trim()) return {};
    return JSON.parse(text);
  }

  /**
   * 正文渲染：保留白名单标签（b / notice / something / character / creature / table…），
   * 其余字符照常转义，避免把未列入白名单的 HTML 当成结构。
   */
  function bodyHTML(raw) {
    const text = String(raw == null ? "" : raw);
    if (!text.trim()) return "";
    const tags = window.CommonTags && window.CommonTags.EFFECT_TAGS;
    if (window.CommonTags && typeof CommonTags.escapeKeepingTags === "function") {
      return CommonTags.escapeKeepingTags(text, tags);
    }
    return text;
  }

  function findChapter(chapters, id) {
    const key = String(id == null ? "" : id).trim();
    if (!key) return null;
    return chapters.find(c => String(c.id) === key) || null;
  }

  /** 章节 id：优先用页面传的，其次读地址栏 ?id= */
  function chapterIdFromPage(fallback) {
    const fromQuery = new URLSearchParams(location.search).get("id");
    if (fromQuery) return fromQuery;
    return fallback == null ? "" : String(fallback);
  }

  /**
   * 从正文收集 <digital class="工具key" key|value="条目id">内容</digital>
   * 返回 { buildingarea: { spawn: { name, value }, … }, … }
   * class 对应章节 json 里 tools 的 key；key 格取地形名，value 格取评估 emoji。
   */
  function collectDigital(host) {
    const byTool = {};
    if (!host || !host.querySelectorAll) return byTool;
    host.querySelectorAll("digital").forEach(el => {
      const tool = String(el.getAttribute("class") || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean)[0];
      if (!tool) return;
      if (!byTool[tool]) byTool[tool] = {};
      const keyAttr = el.getAttribute("key");
      const valueAttr = el.getAttribute("value");
      const text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      if (keyAttr != null && String(keyAttr).trim()) {
        const id = String(keyAttr).trim();
        if (!byTool[tool][id]) byTool[tool][id] = {};
        byTool[tool][id].name = text;
      } else if (valueAttr != null && String(valueAttr).trim()) {
        const id = String(valueAttr).trim();
        if (!byTool[tool][id]) byTool[tool][id] = {};
        byTool[tool][id].value = text;
      }
    });
    return byTool;
  }

  /** 按 emoji（value）过滤某工具数据集；emoji 空则返回全部 */
  function filterDigital(entries, emoji) {
    const src = entries && typeof entries === "object" ? entries : {};
    const want = emoji == null ? "" : String(emoji).trim();
    if (!want) return Object.assign({}, src);
    const out = {};
    Object.keys(src).forEach(id => {
      const row = src[id];
      if (row && String(row.value || "").trim() === want) out[id] = row;
    });
    return out;
  }

  function render(chapter, data, bodyFromFile) {
    const host = $("story-body");
    const title = document.querySelector(".title");
    const name = (data && data.name) || (chapter && chapter.name) || "主线";

    if (title) title.textContent = name;
    document.title = name + " - 主线";
    if (!host) return { digital: {}, tools: {} };

    const lead = data && data.lead ? String(data.lead) : "";
    // body 优先用独立文件的内容（bodyPath），没写文件才用内联 body
    const body = bodyFromFile != null && String(bodyFromFile).trim()
      ? String(bodyFromFile)
      : (data && data.body ? String(data.body) : "");
    const extra = data && data.extra ? String(data.extra) : "";
    const tools = data && data.tools && typeof data.tools === "object" ? data.tools : {};

    if (!lead.trim() && !body.trim() && !extra.trim()) {
      host.innerHTML = `<p class="story-lead">内容待补充。</p>`;
      return { digital: {}, tools };
    }
    host.innerHTML =
      (lead.trim() ? `<p class="story-lead tag-text">${bodyHTML(lead)}</p>` : "") +
      (body.trim() ? `<div class="story-text tag-text" id="story-text">${bodyHTML(body)}</div>` : "") +
      (extra.trim() ? `<div class="story-text story-extra tag-text">${bodyHTML(extra)}</div>` : "");

    if (window.CommonTags && typeof CommonTags.bind === "function") {
      /** 跳到怪物图鉴对应条目，名字或 id 都认 */
      const goMonster = target => {
        location.href = "monster/monsters.html?id=" + encodeURIComponent(target);
      };
      CommonTags.bind(host, {
        onCharacterClick(name) {
          // 与角色页同一套约定：切到该角色
          location.href = "../skill.html?char=" + encodeURIComponent(name);
        },
        onSomebodyClick: goMonster,
        onCreatureClick: goMonster,
        /** <something name="…">…</something>：部分特殊物品指向角色页的专属内容 */
        onSomethingClick(target) {
          location.href = "../skill.html?item=" + encodeURIComponent(target);
        }
      });
    }

    // 目录：按正文里的 details / h 系列生成
    const textHost = $("story-text") || host;
    const toc = buildToc(textHost);
    renderToc(toc);

    const digital = collectDigital(textHost);
    return { digital, tools };
  }

  /** notice / tips 的悬停气泡：主线页的正文里同样要能弹提示 */
  function ensureNoticeTips() {
    if (window.CommonTags && typeof CommonTags.installNoticeTips === "function") {
      CommonTags.installNoticeTips({
        tipId: "notice-tip",
        onBind: root => {
          if (window.CommonTags && typeof CommonTags.bind === "function") {
            CommonTags.bind(root, {
              onCharacterClick(name) {
                location.href = "../skill.html?char=" + encodeURIComponent(name);
              },
              onSomebodyClick: target => {
                location.href = "monster/monsters.html?id=" + encodeURIComponent(target);
              },
              onCreatureClick: target => {
                location.href = "monster/monsters.html?id=" + encodeURIComponent(target);
              },
              onSomethingClick(target) {
                location.href = "../skill.html?item=" + encodeURIComponent(target);
              }
            });
          }
        }
      });
    }
  }

  /* ------------------------------------------------------------
   * bodyPath：正文写在独立 HTML 文件里（完整页面，只取 <body> 内部）
   * ------------------------------------------------------------ */

  async function loadBodyFile(path) {
    const res = await fetch(asset(path));
    if (!res.ok) throw new Error(path + " " + res.status);
    const text = await res.text();
    if (!String(text || "").trim()) return "";
    // 完整 HTML 页面：只取 <body> 里的内容；没有 body 标签就直接用原文
    const doc = new DOMParser().parseFromString(text, "text/html");
    const body = doc.body;
    if (!body) return String(text).trim();
    return body.innerHTML.trim();
  }

  /**
   * 目录：扫描正文里带 cata 属性的标签（布尔写法，如 <details cata open>）。
   * 只有写了 cata 的标签才进目录；等级跟嵌套走：
   * 自身算 1 级，外面每多一层带 cata 的祖先 +1（封顶 6）。
   * 文字：details 取 summary；其它（h1-h6 等）取自身文本。
   */
  const TOC_TAGS = "details, h1, h2, h3, h4, h5, h6";

  /** 目录等级：数自己外面还有多少带 cata 的祖先 */
  function tocLevelFromNest(el) {
    let level = 1;
    let node = el && el.parentElement;
    while (node) {
      if (node.hasAttribute && node.hasAttribute("cata")) level++;
      node = node.parentElement;
    }
    if (level < 1) level = 1;
    if (level > 6) level = 6;
    return level;
  }

  function buildToc(host) {
    const list = [];
    if (!host) return list;
    const nodes = host.querySelectorAll(TOC_TAGS);
    let seq = 0;
    nodes.forEach(el => {
      // cata 是布尔标记：没有这个属性就不进目录
      if (!el.hasAttribute("cata")) return;
      const tag = el.tagName.toLowerCase();
      let text = "";
      if (tag === "details") {
        const sum = el.querySelector(":scope > summary") || el.querySelector("summary");
        text = sum ? sum.textContent : el.textContent;
      } else {
        text = el.textContent;
      }
      text = String(text || "").replace(/\s+/g, " ").trim();
      // 目录项太长就截断，避免抽屉被撑爆
      if (text.length > 60) text = text.slice(0, 57) + "…";
      if (!text) return;
      seq++;
      const id = "toc-" + seq;
      const level = tocLevelFromNest(el);
      el.setAttribute("data-toc-id", id);
      el.setAttribute("data-toc-level", String(level));
      list.push({ id, text, tag, level, el });
    });
    return list;
  }

  function renderToc(tocList) {
    const host = $("story-toc-list");
    const drawer = $("story-toc-drawer");
    const title = $("story-toc-title");
    if (!host) return;
    if (!tocList.length) {
      host.innerHTML = `<p class="side-note">暂无目录。</p>`;
      return;
    }
    host.innerHTML = tocList.map(item => {
      const n = Math.min(6, Math.max(1, Number(item.level) || 1));
      const levelClass = " toc-l" + n + (n === 1 ? " is-top" : "");
      return (
        `<button type="button" class="toc-item${levelClass}" data-toc-target="${item.id}">` +
        `<span class="toc-item-text">${escapeText(item.text)}</span>` +
        `</button>`
      );
    }).join("");

    host.querySelectorAll(".toc-item").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-toc-target");
        const target = document.querySelector(`[data-toc-id="${id}"]`);
        if (!target) return;
        // 展开的话就展开（details），没展开的只定位
        if (target.tagName.toLowerCase() === "details" && !target.open) target.open = true;
        if (typeof target.scrollIntoView === "function") {
          try { target.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
        }
        // 移动端点了目录后收起抽屉
        setTocDrawerOpen(false);
      });
    });
  }

  function escapeText(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setTocDrawerOpen(open) {
    const drawer = $("story-toc-drawer");
    const fab = $("story-toc-fab");
    if (!drawer) return;
    drawer.classList.toggle("is-open", !!open);
    drawer.setAttribute("aria-hidden", open ? "false" : "true");
    if (fab) {
      fab.setAttribute("aria-expanded", open ? "true" : "false");
      // 抽屉打开时覆盖按钮，按钮不参与交互
      fab.classList.toggle("is-covered", !!open);
    }
  }


  function renderError(err) {
    const host = $("story-body");
    if (!host) return;
    host.innerHTML = `<p class="story-lead">数据加载失败：${String(err && err.message ? err.message : err)}</p>`;
    console.error(err);
  }

  /** 目录抽屉：左下角按钮开关；抽屉右上角 × 关闭；点抽屉外空白也关 */
  function bindTocDrawer() {
    const fab = $("story-toc-fab");
    const drawer = $("story-toc-drawer");
    const close = $("story-toc-close");
    if (fab && !fab.dataset.bound) {
      fab.dataset.bound = "1";
      fab.addEventListener("click", () => {
        setToolsDrawerOpen(false);
        setTocDrawerOpen(true);
      });
    }
    if (close && !close.dataset.bound) {
      close.dataset.bound = "1";
      close.addEventListener("click", () => setTocDrawerOpen(false));
    }
    if (drawer && !drawer.dataset.bound) {
      drawer.dataset.bound = "1";
      // 点抽屉内容以外（父级空白）关闭；这里直接在 document 上监听遮罩空白更稳妥
    }
    if (!document.body.dataset.tocOutsideBound) {
      document.body.dataset.tocOutsideBound = "1";
      document.addEventListener("click", e => {
        const d = $("story-toc-drawer");
        if (!d || !d.classList.contains("is-open")) return;
        // 点在抽屉或左下按钮上都算内部，不关
        if (d.contains(e.target)) return;
        if (e.target && e.target.closest && e.target.closest("#story-toc-fab")) return;
        setTocDrawerOpen(false);
      });
    }
  }

  /* ------------------------------------------------------------
   * 右抽屉工具（对齐 food 页 filter-drawer）：列表 → 弹框 → 顶部 emoji 筛选
   * ------------------------------------------------------------ */

  const EMOJI_ORDER = ["✅", "⚠️", "❌", "🤣"];
  const EMOJI_LABELS = {
    "✅": "推荐",
    "⚠️": "不推荐",
    "❌": "不可以",
    "🤣": "自己看吧"
  };
  let toolsCtx = {
    tools: {},
    digital: {},
    activeId: "",
    filterEmoji: ""
  };

  function ensureToolsUI() {
    if ($("story-tools-drawer")) return;
    const drawer = document.createElement("aside");
    drawer.className = "side-drawer filter-drawer story-tools-drawer";
    drawer.id = "story-tools-drawer";
    drawer.hidden = true;
    drawer.innerHTML =
      `<button type="button" class="side-drawer-handle" id="story-tools-handle" aria-expanded="false">工具</button>` +
      `<div class="side-drawer-panel">` +
      `<div class="side-drawer-title">工具</div>` +
      `<div class="story-tools-list" id="story-tools-list"></div>` +
      `<p class="side-note" id="story-tools-empty" hidden>本章暂无工具。</p>` +
      `</div>`;
    document.body.appendChild(drawer);

    const modal = document.createElement("section");
    modal.className = "food-modal story-tool-modal";
    modal.id = "story-tool-modal";
    modal.hidden = true;
    modal.innerHTML =
      `<div class="food-modal-backdrop" id="story-tool-backdrop"></div>` +
      `<div class="food-modal-panel story-tool-panel" role="dialog" aria-modal="true" aria-labelledby="story-tool-title">` +
      `<div class="food-modal-head story-tool-head">` +
      `<div class="food-modal-title" id="story-tool-title">工具</div>` +
      `<div class="story-tool-head-right">` +
      `<div class="story-tool-filters" id="story-tool-filters" role="toolbar" aria-label="适合度筛选"></div>` +
      `<button type="button" class="food-modal-close" id="story-tool-close" aria-label="关闭">×</button>` +
      `</div>` +
      `</div>` +
      `<div class="story-tool-body" id="story-tool-body"></div>` +
      `</div>`;
    document.body.appendChild(modal);
  }

  function setToolsDrawerOpen(open) {
    const drawer = $("story-tools-drawer");
    const handle = $("story-tools-handle");
    if (!drawer || drawer.hidden) return;
    drawer.classList.toggle("is-open", !!open);
    if (handle) handle.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function setToolModalOpen(open) {
    const modal = $("story-tool-modal");
    if (!modal) return;
    modal.hidden = !open;
    document.body.classList.toggle("food-modal-open", !!open);
  }

  function toolEntries(toolId) {
    const rows = toolsCtx.digital && toolsCtx.digital[toolId];
    return rows && typeof rows === "object" ? rows : {};
  }

  function emojiOptions(entries) {
    const seen = new Set();
    Object.keys(entries).forEach(id => {
      const v = String((entries[id] && entries[id].value) || "").trim();
      if (v) seen.add(v);
    });
    const ordered = EMOJI_ORDER.filter(e => seen.has(e));
    const rest = [...seen].filter(e => !EMOJI_ORDER.includes(e)).sort();
    return ordered.concat(rest);
  }

  function renderToolsList() {
    const list = $("story-tools-list");
    const empty = $("story-tools-empty");
    const drawer = $("story-tools-drawer");
    if (!list || !drawer) return;
    const tools = toolsCtx.tools || {};
    const ids = Object.keys(tools);
    if (!ids.length) {
      drawer.hidden = true;
      drawer.classList.remove("is-open");
      list.innerHTML = "";
      if (empty) empty.hidden = false;
      return;
    }
    drawer.hidden = false;
    if (empty) empty.hidden = true;
    list.innerHTML = ids.map(id => {
      const meta = tools[id] || {};
      const label = String(meta.name || id);
      return (
        `<button type="button" class="story-tool-item" data-tool-id="${escapeText(id)}">` +
        `<span class="story-tool-item-name">${escapeText(label)}</span>` +
        `</button>`
      );
    }).join("");
    list.querySelectorAll(".story-tool-item").forEach(btn => {
      btn.addEventListener("click", () => {
        openToolModal(btn.getAttribute("data-tool-id"));
      });
    });
  }

  function renderToolFilters(entries) {
    const host = $("story-tool-filters");
    if (!host) return;
    const emojis = emojiOptions(entries);
    const cur = toolsCtx.filterEmoji;
    const chips = [`<button type="button" class="story-tool-chip${cur ? "" : " is-on"}" data-emoji="">全部</button>`]
      .concat(emojis.map(e => {
        const label = EMOJI_LABELS[e] ? e + EMOJI_LABELS[e] : e;
        return (
          `<button type="button" class="story-tool-chip${cur === e ? " is-on" : ""}" data-emoji="${escapeText(e)}">${escapeText(label)}</button>`
        );
      }));
    host.innerHTML = chips.join("");
    host.querySelectorAll(".story-tool-chip").forEach(btn => {
      btn.addEventListener("click", () => {
        toolsCtx.filterEmoji = btn.getAttribute("data-emoji") || "";
        renderToolModalBody();
        renderToolFilters(toolEntries(toolsCtx.activeId));
      });
    });
  }

  function renderToolModalBody() {
    const body = $("story-tool-body");
    if (!body) return;
    const entries = filterDigital(toolEntries(toolsCtx.activeId), toolsCtx.filterEmoji);
    const ids = Object.keys(entries);
    if (!ids.length) {
      body.innerHTML = `<p class="side-note">没有符合筛选的条目。</p>`;
      return;
    }
    body.innerHTML =
      `<ul class="story-tool-rows">` +
      ids.map(id => {
        const row = entries[id] || {};
        const mark = String(row.value || "").trim() || "·";
        const name = String(row.name || id);
        return (
          `<li class="story-tool-row">` +
          `<span class="story-tool-mark" aria-hidden="true">${escapeText(mark)}</span>` +
          `<span class="story-tool-row-name">${escapeText(name)}</span>` +
          `</li>`
        );
      }).join("") +
      `</ul>`;
  }

  function openToolModal(toolId) {
    const id = String(toolId || "").trim();
    if (!id) return;
    const meta = (toolsCtx.tools && toolsCtx.tools[id]) || {};
    toolsCtx.activeId = id;
    toolsCtx.filterEmoji = "";
    const title = $("story-tool-title");
    if (title) title.textContent = String(meta.name || id);
    renderToolFilters(toolEntries(id));
    renderToolModalBody();
    setToolsDrawerOpen(false);
    setToolModalOpen(true);
  }

  function bindToolsUI() {
    ensureToolsUI();
    const handle = $("story-tools-handle");
    const close = $("story-tool-close");
    const backdrop = $("story-tool-backdrop");
    if (handle && !handle.dataset.bound) {
      handle.dataset.bound = "1";
      handle.addEventListener("click", () => {
        const drawer = $("story-tools-drawer");
        const open = !(drawer && drawer.classList.contains("is-open"));
        if (open) setTocDrawerOpen(false);
        setToolsDrawerOpen(open);
      });
    }
    if (close && !close.dataset.bound) {
      close.dataset.bound = "1";
      close.addEventListener("click", () => setToolModalOpen(false));
    }
    if (backdrop && !backdrop.dataset.bound) {
      backdrop.dataset.bound = "1";
      backdrop.addEventListener("click", () => setToolModalOpen(false));
    }
    if (!document.body.dataset.toolsOutsideBound) {
      document.body.dataset.toolsOutsideBound = "1";
      document.addEventListener("click", e => {
        const d = $("story-tools-drawer");
        if (!d || d.hidden || !d.classList.contains("is-open")) return;
        if (d.contains(e.target)) return;
        if (e.target && e.target.closest && e.target.closest("#story-tools-handle")) return;
        // 弹框打开时不抢关抽屉（抽屉已关）
        setToolsDrawerOpen(false);
      });
      document.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;
        const modal = $("story-tool-modal");
        if (modal && !modal.hidden) {
          setToolModalOpen(false);
          return;
        }
        setToolsDrawerOpen(false);
      });
    }
  }

  function mountTools(packed) {
    toolsCtx.tools = (packed && packed.tools) || {};
    toolsCtx.digital = (packed && packed.digital) || {};
    toolsCtx.activeId = "";
    toolsCtx.filterEmoji = "";
    bindToolsUI();
    renderToolsList();
  }

  async function boot(options) {
    const opts = options || {};
    try {
      const index = await loadJson(INDEX_PATH);
      const chapters = Array.isArray(index.chapters) ? index.chapters : [];
      const id = chapterIdFromPage(opts.id);
      const chapter = findChapter(chapters, id);
      if (!chapter) {
        render(null, { name: opts.title || "主线" });
        return;
      }
      const data = chapter.data ? await loadJson(chapter.data) : {};
      let bodyFromFile = "";
      if (data && data.bodyPath) {
        try {
          bodyFromFile = await loadBodyFile(String(data.bodyPath));
        } catch (err) {
          console.error(err);
        }
      }
      bindTocDrawer();
      ensureNoticeTips();
      const packed = render(chapter, data || {}, bodyFromFile) || { digital: {}, tools: {} };
      mountTools(packed);
      if (typeof opts.onReady === "function") {
        opts.onReady(chapter, data, packed);
      }
    } catch (err) {
      renderError(err);
    }
  }

  return {
    INDEX_PATH,
    asset,
    loadJson,
    bodyHTML,
    collectDigital,
    filterDigital,
    boot,
    $
  };
});
