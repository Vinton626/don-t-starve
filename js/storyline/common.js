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

  function render(chapter, data, bodyFromFile) {
    const host = $("story-body");
    const title = document.querySelector(".title");
    const name = (data && data.name) || (chapter && chapter.name) || "主线";

    if (title) title.textContent = name;
    document.title = name + " - 主线";
    if (!host) return;

    const lead = data && data.lead ? String(data.lead) : "";
    // body 优先用独立文件的内容（bodyPath），没写文件才用内联 body
    const body = bodyFromFile != null && String(bodyFromFile).trim()
      ? String(bodyFromFile)
      : (data && data.body ? String(data.body) : "");
    const extra = data && data.extra ? String(data.extra) : "";

    if (!lead.trim() && !body.trim() && !extra.trim()) {
      host.innerHTML = `<p class="story-lead">内容待补充。</p>`;
      return;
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
   * 只有写了 cata 的标签才进目录；文字取标签内容：
   * - details 取 summary 的文本（没有 summary 就取 details 自身文本）
   * - 其它（h1-h6 等）取自身文本
   * 返回 [{ id, text, tag }]，并给正文元素补上 data-toc-id 以便点击跳转。
   */
  const TOC_TAGS = "details, h1, h2, h3, h4, h5, h6";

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
        const sum = el.querySelector("summary");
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
      el.setAttribute("data-toc-id", id);
      list.push({ id, text, tag, el });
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
      const level = /^h(\d)$/.test(item.tag) ? " toc-h" + item.tag.slice(1) : " toc-details";
      return (
        `<button type="button" class="toc-item${level}" data-toc-target="${item.id}">` +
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
      fab.addEventListener("click", () => setTocDrawerOpen(true));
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
      render(chapter, data || {}, bodyFromFile);
      if (typeof opts.onReady === "function") opts.onReady(chapter, data);
    } catch (err) {
      renderError(err);
    }
  }

  return { INDEX_PATH, asset, loadJson, bodyHTML, boot, $ };
});
