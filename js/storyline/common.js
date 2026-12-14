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

  function render(chapter, data) {
    const host = $("story-body");
    const title = document.querySelector(".title");
    const name = (data && data.name) || (chapter && chapter.name) || "主线";

    if (title) title.textContent = name;
    document.title = name + " - 主线";
    if (!host) return;

    const lead = data && data.lead ? String(data.lead) : "";
    const body = data && data.body ? String(data.body) : "";
    const extra = data && data.extra ? String(data.extra) : "";

    if (!lead.trim() && !body.trim() && !extra.trim()) {
      host.innerHTML = `<p class="story-lead">内容待补充。</p>`;
      return;
    }
    host.innerHTML =
      (lead.trim() ? `<p class="story-lead tag-text">${bodyHTML(lead)}</p>` : "") +
      (body.trim() ? `<div class="story-text tag-text">${bodyHTML(body)}</div>` : "") +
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
  }

  function renderError(err) {
    const host = $("story-body");
    if (!host) return;
    host.innerHTML = `<p class="story-lead">数据加载失败：${String(err && err.message ? err.message : err)}</p>`;
    console.error(err);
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
      render(chapter, data || {});
      if (typeof opts.onReady === "function") opts.onReady(chapter, data);
    } catch (err) {
      renderError(err);
    }
  }

  return { INDEX_PATH, asset, loadJson, bodyHTML, boot, $ };
});
