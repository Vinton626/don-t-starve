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
    const res = await fetch(asset(path), { cache: "no-store" });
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
   * digital 的 type 枚举（写法同 food 的 FOOD_TYPES / 钓鱼的 FISH_AREAS）。
   * 正文：&lt;digital … type="always"&gt;；展示用 digitalTypeLabel。
   */
  const DIGITAL_TYPES = {
    always: { key: "always", name: "必定生成" },
    chance: { key: "chance", name: "概率生成" }
  };

  function digitalTypeLabel(key) {
    const conf = DIGITAL_TYPES[String(key || "").trim()];
    return conf ? conf.name : "";
  }

  /**
   * 从正文收集 <digital class="工具key" key|value="条目id" type="always">内容</digital>
   * 返回 { buildingarea: { spawn: { name, value, type }, … }, … }
   * class 对应章节 json 里 tools 的 key；key 格取地形名，value 格取评估 emoji；
   * type 取 DIGITAL_TYPES 的键（写在 key 或 value 任一格即可）。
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
      const typeAttr = el.getAttribute("type");
      const type = typeAttr != null ? String(typeAttr).trim() : "";
      const text = String(el.textContent || "").replace(/\s+/g, " ").trim();
      let id = "";
      if (keyAttr != null && String(keyAttr).trim()) {
        id = String(keyAttr).trim();
        if (!byTool[tool][id]) byTool[tool][id] = {};
        byTool[tool][id].name = text;
      } else if (valueAttr != null && String(valueAttr).trim()) {
        id = String(valueAttr).trim();
        if (!byTool[tool][id]) byTool[tool][id] = {};
        byTool[tool][id].value = text;
      }
      if (id && type) byTool[tool][id].type = type;
    });
    return byTool;
  }

  /**
   * 按 emoji（value）与/或 type 过滤；对应参数空则不限制该项。
   * filterDigital(entries, "✅") 或 filterDigital(entries, { value: "✅", type: "always" })
   */
  function filterDigital(entries, emojiOrOpts) {
    const src = entries && typeof entries === "object" ? entries : {};
    let wantValue = "";
    let wantType = "";
    if (emojiOrOpts && typeof emojiOrOpts === "object") {
      wantValue = emojiOrOpts.value == null ? "" : String(emojiOrOpts.value).trim();
      wantType = emojiOrOpts.type == null ? "" : String(emojiOrOpts.type).trim();
    } else {
      wantValue = emojiOrOpts == null ? "" : String(emojiOrOpts).trim();
    }
    if (!wantValue && !wantType) return Object.assign({}, src);
    const out = {};
    Object.keys(src).forEach(id => {
      const row = src[id];
      if (!row) return;
      if (wantValue && String(row.value || "").trim() !== wantValue) return;
      if (wantType && String(row.type || "").trim() !== wantType) return;
      out[id] = row;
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
    const res = await fetch(asset(path), { cache: "no-store" });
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
   * 目录：扫描带 cata 的元素（不限标签名）。
   * - <details cata> / <p cata>：有属性就进目录
   * - <p cata="首秋任务清单">：属性值非空时作目录标题；空/布尔则按内容取
   * 等级跟嵌套走：自身 1 级，外面每多一层带 cata 的祖先 +1（封顶 6）。
   */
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

  function tocTextOf(el) {
    if (!el) return "";
    const assigned = el.getAttribute("cata");
    // 赋值非空：目录用这个标题（如 cata="首秋任务清单"）
    if (assigned != null && String(assigned).trim()) {
      return String(assigned).replace(/\s+/g, " ").trim();
    }
    const tag = el.tagName.toLowerCase();
    let text = "";
    if (tag === "details") {
      const sum = el.querySelector(":scope > summary") || el.querySelector("summary");
      text = sum ? sum.textContent : el.textContent;
    } else {
      text = el.textContent;
    }
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function buildToc(host) {
    const list = [];
    if (!host) return list;
    const nodes = host.querySelectorAll("[cata]");
    let seq = 0;
    nodes.forEach(el => {
      let text = tocTextOf(el);
      // 目录项太长就截断，避免抽屉被撑爆
      if (text.length > 60) text = text.slice(0, 57) + "…";
      if (!text) return;
      seq++;
      const id = "toc-" + seq;
      const tag = el.tagName.toLowerCase();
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
   * 右抽屉工具（对齐 food 页 filter-drawer）：列表 → 弹框 → 左上「筛选」级联菜单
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
    filterValue: "",
    filterType: ""
  };
  let filterMenuBound = false;
  let filterFlyoutKey = "";
  /** Amazon 式预测锥：斜向进二级时，路过其它一级项先不切换 */
  let filterAim = {
    x: 0,
    y: 0,
    anchorX: 0,
    anchorY: 0,
    subTopX: 0,
    subTopY: 0,
    subBotX: 0,
    subBotY: 0,
    hasSub: false,
    pendingKey: "",
    pendingEl: null,
    timer: 0
  };
  const FILTER_AIM_DELAY_MS = 300;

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
      `<div class="story-tool-head-left">` +
      `<div class="story-tool-filter" id="story-tool-filter">` +
      `<button type="button" class="story-tool-filter-btn" id="story-tool-filter-btn" aria-expanded="false" aria-haspopup="menu">筛选</button>` +
      `<div class="story-tool-filter-menu" id="story-tool-filter-menu" role="menu" hidden>` +
      `<button type="button" class="story-tool-filter-item has-sub" data-flyout="value" role="menuitem">` +
      `<span>推荐度</span><span class="story-tool-filter-caret" aria-hidden="true">›</span>` +
      `</button>` +
      `<button type="button" class="story-tool-filter-item has-sub" data-flyout="type" role="menuitem">` +
      `<span>群系类型</span><span class="story-tool-filter-caret" aria-hidden="true">›</span>` +
      `</button>` +
      `<button type="button" class="story-tool-filter-item" data-filter-clear role="menuitem">清除筛选</button>` +
      `</div>` +
      `<div class="story-tool-filter-sub" id="story-tool-filter-sub" role="menu" hidden></div>` +
      `<div class="story-tool-filter-bridge" id="story-tool-filter-bridge" hidden aria-hidden="true"></div>` +
      `</div>` +
      `</div>` +
      `<div class="food-modal-title" id="story-tool-title">工具</div>` +
      `<button type="button" class="food-modal-close" id="story-tool-close" aria-label="关闭">×</button>` +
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
    if (!open) closeFilterMenu();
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

  function typeOptions(entries) {
    const seen = new Set();
    Object.keys(entries).forEach(id => {
      const t = String((entries[id] && entries[id].type) || "").trim();
      if (t) seen.add(t);
    });
    const ordered = Object.keys(DIGITAL_TYPES).filter(k => seen.has(k));
    const rest = [...seen].filter(k => !DIGITAL_TYPES[k]).sort();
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

  function syncFilterBtn() {
    const btn = $("story-tool-filter-btn");
    if (!btn) return;
    const parts = [];
    if (toolsCtx.filterValue) {
      const e = toolsCtx.filterValue;
      parts.push(EMOJI_LABELS[e] ? e + EMOJI_LABELS[e] : e);
    }
    if (toolsCtx.filterType) {
      parts.push(digitalTypeLabel(toolsCtx.filterType) || toolsCtx.filterType);
    }
    btn.textContent = parts.length ? "筛选 · " + parts.join(" / ") : "筛选";
    btn.classList.toggle("is-active", !!parts.length);
  }

  function setFilterMenuOpen(open) {
    const menu = $("story-tool-filter-menu");
    const btn = $("story-tool-filter-btn");
    if (!menu || !btn) return;
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (!open) closeFilterFlyout();
  }

  function closeFilterMenu() {
    setFilterMenuOpen(false);
  }

  function clearFilterAimTimer() {
    if (filterAim.timer) {
      clearTimeout(filterAim.timer);
      filterAim.timer = 0;
    }
    filterAim.pendingKey = "";
    filterAim.pendingEl = null;
  }

  function closeFilterFlyout() {
    const sub = $("story-tool-filter-sub");
    const bridge = $("story-tool-filter-bridge");
    if (sub) {
      sub.hidden = true;
      sub.innerHTML = "";
    }
    if (bridge) bridge.hidden = true;
    filterFlyoutKey = "";
    filterAim.hasSub = false;
    clearFilterAimTimer();
    document.querySelectorAll(".story-tool-filter-item.is-open").forEach(el => {
      el.classList.remove("is-open");
    });
  }

  function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
    const v0x = cx - ax;
    const v0y = cy - ay;
    const v1x = bx - ax;
    const v1y = by - ay;
    const v2x = px - ax;
    const v2y = py - ay;
    const dot00 = v0x * v0x + v0y * v0y;
    const dot01 = v0x * v1x + v0y * v1y;
    const dot02 = v0x * v2x + v0y * v2y;
    const dot11 = v1x * v1x + v1y * v1y;
    const dot12 = v1x * v2x + v1y * v2y;
    const den = dot00 * dot11 - dot01 * dot01;
    if (!den) return false;
    const u = (dot11 * dot02 - dot01 * dot12) / den;
    const v = (dot00 * dot12 - dot01 * dot02) / den;
    return u >= 0 && v >= 0 && u + v <= 1;
  }

  /** 当前指针是否落在「锚点 → 子菜单左上/左下」预测锥内 */
  function isInFilterAimCone(x, y) {
    if (!filterAim.hasSub) return false;
    return pointInTriangle(
      x,
      y,
      filterAim.anchorX,
      filterAim.anchorY,
      filterAim.subTopX,
      filterAim.subTopY,
      filterAim.subBotX,
      filterAim.subBotY
    );
  }

  function refreshFilterAimGeometry(anchor) {
    const sub = $("story-tool-filter-sub");
    const bridge = $("story-tool-filter-bridge");
    const root = $("story-tool-filter");
    if (!sub || sub.hidden || !anchor || !root) {
      filterAim.hasSub = false;
      if (bridge) bridge.hidden = true;
      return;
    }
    const s = sub.getBoundingClientRect();
    // 锚点：刚离开当前一级项时的指针位置（斜向进二级的起点）
    filterAim.anchorX = filterAim.x;
    filterAim.anchorY = filterAim.y;
    filterAim.subTopX = s.left;
    filterAim.subTopY = s.top;
    filterAim.subBotX = s.left;
    filterAim.subBotY = s.bottom;
    filterAim.hasSub = s.width > 0;
    // 可视化锥形（不抢事件，只辅助理解；真正判定走几何）
    if (bridge && filterAim.hasSub) {
      const rootBox = root.getBoundingClientRect();
      const ax = filterAim.anchorX - rootBox.left;
      const ay = filterAim.anchorY - rootBox.top;
      const bx = filterAim.subTopX - rootBox.left;
      const by = filterAim.subTopY - rootBox.top;
      const cx = filterAim.subBotX - rootBox.left;
      const cy = filterAim.subBotY - rootBox.top;
      const minX = Math.min(ax, bx, cx);
      const minY = Math.min(ay, by, cy);
      const maxX = Math.max(ax, bx, cx);
      const maxY = Math.max(ay, by, cy);
      bridge.style.left = minX + "px";
      bridge.style.top = minY + "px";
      bridge.style.width = Math.max(8, maxX - minX) + "px";
      bridge.style.height = Math.max(8, maxY - minY) + "px";
      bridge.style.clipPath =
        "polygon(" +
        (ax - minX) + "px " + (ay - minY) + "px, " +
        (bx - minX) + "px " + (by - minY) + "px, " +
        (cx - minX) + "px " + (cy - minY) + "px)";
      bridge.hidden = false;
    }
  }

  function openFilterFlyout(key, anchor) {
    const sub = $("story-tool-filter-sub");
    const menu = $("story-tool-filter-menu");
    if (!sub || !menu || !anchor) return;
    clearFilterAimTimer();
    const entries = toolEntries(toolsCtx.activeId);
    let options = [];
    if (key === "value") {
      options = emojiOptions(entries).map(e => ({
        kind: "value",
        id: e,
        label: EMOJI_LABELS[e] ? e + EMOJI_LABELS[e] : e,
        on: toolsCtx.filterValue === e
      }));
    } else if (key === "type") {
      options = typeOptions(entries).map(t => ({
        kind: "type",
        id: t,
        label: digitalTypeLabel(t) || t,
        on: toolsCtx.filterType === t
      }));
    }
    if (!options.length) {
      sub.innerHTML = `<div class="story-tool-filter-empty">暂无可选项</div>`;
    } else {
      sub.innerHTML = options.map(opt => (
        `<button type="button" class="story-tool-filter-item${opt.on ? " is-on" : ""}" data-filter-kind="${opt.kind}" data-filter-id="${escapeText(opt.id)}" role="menuitem">` +
        `${escapeText(opt.label)}` +
        `</button>`
      )).join("");
    }
    filterFlyoutKey = key;
    document.querySelectorAll(".story-tool-filter-item.has-sub").forEach(el => {
      el.classList.toggle("is-open", el.getAttribute("data-flyout") === key);
    });
    sub.hidden = false;

    const root = $("story-tool-filter");
    const rootBox = root.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();
    sub.style.top = (a.top - rootBox.top) + "px";
    sub.style.left = (menuBox.right - rootBox.left - 2) + "px";
    requestAnimationFrame(() => {
      const subBox = sub.getBoundingClientRect();
      const panel = document.querySelector(".story-tool-panel");
      const panelBox = panel ? panel.getBoundingClientRect() : null;
      if (panelBox && subBox.right > panelBox.right - 8) {
        sub.style.left = (menuBox.left - rootBox.left - subBox.width + 2) + "px";
      }
      refreshFilterAimGeometry(anchor);
    });
  }

  /**
   * 尝试切换一级项：若指针在预测锥内（正朝二级去），延迟切换；否则立刻切换。
   * 点击一级项应传 immediate=true，跳过锥形。
   */
  function requestFilterFlyout(key, anchor, immediate) {
    if (!key || !anchor) return;
    if (key === filterFlyoutKey) {
      // 仍在当前一级项上：更新锥锚点为当前位置，方便再次斜向进入
      filterAim.anchorX = filterAim.x;
      filterAim.anchorY = filterAim.y;
      clearFilterAimTimer();
      return;
    }
    if (immediate || !filterAim.hasSub || !isInFilterAimCone(filterAim.x, filterAim.y)) {
      openFilterFlyout(key, anchor);
      return;
    }
    // 在锥内：先不切，等停住/离开锥后再切
    filterAim.pendingKey = key;
    filterAim.pendingEl = anchor;
    if (filterAim.timer) clearTimeout(filterAim.timer);
    filterAim.timer = setTimeout(() => {
      filterAim.timer = 0;
      if (filterAim.pendingKey && filterAim.pendingEl) {
        openFilterFlyout(filterAim.pendingKey, filterAim.pendingEl);
      }
    }, FILTER_AIM_DELAY_MS);
  }

  function applyFilterChoice(kind, id) {
    if (kind === "value") toolsCtx.filterValue = id === toolsCtx.filterValue ? "" : id;
    if (kind === "type") toolsCtx.filterType = id === toolsCtx.filterType ? "" : id;
    syncFilterBtn();
    renderToolModalBody();
    closeFilterMenu();
  }

  function clearFilters() {
    toolsCtx.filterValue = "";
    toolsCtx.filterType = "";
    syncFilterBtn();
    renderToolModalBody();
    closeFilterMenu();
  }

  function bindFilterMenu() {
    if (filterMenuBound) return;
    filterMenuBound = true;
    const root = $("story-tool-filter");
    const btn = $("story-tool-filter-btn");
    const menu = $("story-tool-filter-menu");
    const sub = $("story-tool-filter-sub");
    if (!root || !btn || !menu || !sub) return;

    btn.addEventListener("click", e => {
      e.stopPropagation();
      setFilterMenuOpen(menu.hidden);
    });

    // 点击一级：立刻切换（手机点按、桌面明确点击都不走预测锥）
    menu.addEventListener("click", e => {
      const clear = e.target.closest && e.target.closest("[data-filter-clear]");
      if (clear) {
        e.stopPropagation();
        clearFilters();
        return;
      }
      const item = e.target.closest && e.target.closest("[data-flyout]");
      if (!item) return;
      e.stopPropagation();
      requestFilterFlyout(item.getAttribute("data-flyout"), item, true);
    });

    // 悬停一级：若正朝二级斜移（在预测锥内）则延迟切换，否则立刻切换
    menu.addEventListener("mouseover", e => {
      const item = e.target.closest && e.target.closest("[data-flyout]");
      if (!item || menu.hidden) return;
      requestFilterFlyout(item.getAttribute("data-flyout"), item, false);
    });

    sub.addEventListener("click", e => {
      const item = e.target.closest && e.target.closest("[data-filter-kind]");
      if (!item) return;
      e.stopPropagation();
      applyFilterChoice(item.getAttribute("data-filter-kind"), item.getAttribute("data-filter-id") || "");
    });

    sub.addEventListener("mouseenter", () => {
      clearFilterAimTimer();
    });

    document.addEventListener("mousemove", e => {
      filterAim.x = e.clientX;
      filterAim.y = e.clientY;
      if (!filterAim.hasSub || !filterFlyoutKey) return;

      const onActive = e.target.closest && e.target.closest(".story-tool-filter-item.is-open");
      if (onActive) {
        // 在当前一级项上移动：锚点跟着走，下次斜向出发更准
        filterAim.anchorX = e.clientX;
        filterAim.anchorY = e.clientY;
        clearFilterAimTimer();
        return;
      }

      const inCone = isInFilterAimCone(e.clientX, e.clientY);
      const onSub = sub.contains(e.target);
      if (onSub) {
        clearFilterAimTimer();
        return;
      }
      // 已离开锥形且停在别的一级项上：立刻兑现挂起的切换
      if (!inCone && filterAim.pendingKey && filterAim.pendingEl) {
        const key = filterAim.pendingKey;
        const el = filterAim.pendingEl;
        clearFilterAimTimer();
        openFilterFlyout(key, el);
      }
    });

    root.addEventListener("mouseleave", e => {
      const to = e.relatedTarget;
      if (to && (menu.contains(to) || sub.contains(to))) return;
      // 离开整块筛选区时，若还在锥内则暂不关（允许斜向进二级）
      if (filterAim.hasSub && isInFilterAimCone(filterAim.x, filterAim.y)) return;
      closeFilterFlyout();
    });

    document.addEventListener("click", e => {
      if (!root.contains(e.target)) closeFilterMenu();
    });
  }

  function renderToolModalBody() {
    const body = $("story-tool-body");
    if (!body) return;
    const entries = filterDigital(toolEntries(toolsCtx.activeId), {
      value: toolsCtx.filterValue,
      type: toolsCtx.filterType
    });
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
        const typeName = digitalTypeLabel(row.type);
        return (
          `<li class="story-tool-row">` +
          `<span class="story-tool-mark" aria-hidden="true">${escapeText(mark)}</span>` +
          `<span class="story-tool-row-main">` +
          `<span class="story-tool-row-name">${escapeText(name)}</span>` +
          (typeName ? `<span class="story-tool-row-type">${escapeText(typeName)}</span>` : "") +
          `</span>` +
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
    toolsCtx.filterValue = "";
    toolsCtx.filterType = "";
    const title = $("story-tool-title");
    if (title) title.textContent = String(meta.name || id);
    syncFilterBtn();
    closeFilterMenu();
    renderToolModalBody();
    setToolsDrawerOpen(false);
    setToolModalOpen(true);
  }

  function bindToolsUI() {
    ensureToolsUI();
    bindFilterMenu();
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
        setToolsDrawerOpen(false);
      });
      document.addEventListener("keydown", e => {
        if (e.key !== "Escape") return;
        const menu = $("story-tool-filter-menu");
        if (menu && !menu.hidden) {
          closeFilterMenu();
          return;
        }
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
    toolsCtx.filterValue = "";
    toolsCtx.filterType = "";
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
    DIGITAL_TYPES,
    digitalTypeLabel,
    collectDigital,
    filterDigital,
    boot,
    $
  };
});
