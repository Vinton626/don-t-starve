/**
 * 怪物图鉴公共逻辑：数据加载、模组分组、main / tag 归类、筛选、搜索、monster 标签跳转
 * 规则见 rules/monsterrules.html；样式见 css/monster.css
 * 用法（经典脚本）：
 *   <script src="../js/common/tags.js"></script>
 *   <script src="../js/monster/common.js"></script>
 *   Monster.boot({ onReady });
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof define === "function" && define.amd) define([], () => api);
  root.Monster = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  /** 数据缓存 key，与食物图鉴分开存，互不影响 */
  const MOD_CACHE_KEY = "monster.mods";

  const DATA = {
    mod: null,
    enabledTags: [],
    items: []
  };

  function $(id) {
    return document.getElementById(id);
  }

  function asset(path) {
    if (!path) return path;
    if (/^(?:https?:|data:|\/)/i.test(path)) return path;
    const rootPath = (window.APP_ROOT == null ? "" : String(window.APP_ROOT)) || "";
    return rootPath + String(path).replace(/^\.\//, "");
  }

  function escapeHTML(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * 名称 / 正文：保留白名单标签后转义其余部分。
   * monster 标签本身也在白名单里，所以正文可以写 <monster>猎犬</monster>。
   */
  function tagHTML(text) {
    const raw = text == null ? "" : String(text);
    if (window.CommonTags && typeof CommonTags.escapeKeepingTags === "function") {
      return CommonTags.escapeKeepingTags(raw, window.CommonTags.EFFECT_TAGS);
    }
    return escapeHTML(raw);
  }

  async function loadJson(path) {
    const res = await fetch(asset(path));
    if (!res.ok) throw new Error(path + " " + res.status);
    const text = await res.text();
    if (!String(text || "").trim()) return {};
    return JSON.parse(text);
  }

  function modList() {
    const block = DATA.mod;
    if (!block) return [];
    return Array.isArray(block.mods) ? block.mods : [];
  }

  function modKey(mod) {
    return mod && mod.tag != null ? String(mod.tag) : "";
  }

  function modDisplayName(tag) {
    const key = tag == null ? "" : String(tag);
    const hit = modList().find(mod => modKey(mod) === key);
    return (hit && hit.name) || key || "原版";
  }

  function originKeyOf(item) {
    if (!item || item.origin == null) return "";
    return String(item.origin).trim();
  }

  function originLabel(item) {
    const key = originKeyOf(item);
    return key ? modDisplayName(key) : "原版";
  }

  /* ---------- 字段归一化 ---------- */

  /** 判断是否为仅作排序的数字，页面不展示 */
  function isHiddenRank(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  /**
   * tag 原顺序：字符串和数字都保留，空项丢掉。
   * 数字只作排序键，不展示、不进筛选。
   */
  function tagPath(item) {
    const raw = item && item.tag;
    const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
    const out = [];
    list.forEach(t => {
      if (isHiddenRank(t)) {
        out.push(t);
        return;
      }
      const s = String(t == null ? "" : t).trim();
      if (s) out.push(s);
    });
    return out;
  }

  /** 要展示的字符串标签；数字不出现 */
  function tagList(item) {
    const out = [];
    tagPath(item).forEach(part => {
      if (isHiddenRank(part)) return;
      const s = String(part);
      if (out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }

  /** 卡片 / 详情 / 筛选 / 搜索用的全部标签 */
  function allItemTags(item) {
    return tagList(item);
  }

  /** 排序只看 tag 最后一位；数字和文字都认 */
  function lastTag(item) {
    const path = tagPath(item);
    return path.length ? path[path.length - 1] : null;
  }

  /** 同一级里先比文字，再比数字；数字按大小排 */
  function compareTagPart(a, b) {
    const aNum = isHiddenRank(a);
    const bNum = isHiddenRank(b);
    if (aNum && bNum) return a - b;
    if (aNum) return 1;
    if (bNum) return -1;
    return String(a).localeCompare(String(b), "zh");
  }

  /** 主分类：main 必须单值。没写时归到「未分类」，避免条目消失 */
  function mainOf(item) {
    const s = item && item.main != null ? String(item.main).trim() : "";
    return s || "未分类";
  }

  /**
   * 机制 / 技能：数据里写成对象，键名为 mechanism，子键是 skill1、skill2… 与 special。
   * 也接受数组写法（每项带 name / cd / action），方便日后调整。
   * 返回 { skills: [{key,name,cd,action}], special: string }
   */
  function mechanismOf(item) {
    const raw = item && item.mechanism;
    const out = { skills: [], special: "" };
    if (raw == null) return out;

    const pushSkill = (key, entry) => {
      if (entry == null) return;
      if (typeof entry === "string") {
        out.skills.push({ key, name: entry, cd: "", action: "" });
        return;
      }
      if (typeof entry !== "object") return;
      const name = String(entry.name == null ? "" : entry.name).trim();
      const cd = entry.cd == null ? "" : String(entry.cd).trim();
      const action = entry.action == null ? "" : String(entry.action);
      if (!name && !action) return;
      out.skills.push({ key, name: name || "技能", cd, action });
    };

    if (Array.isArray(raw)) {
      raw.forEach((entry, i) => {
        if (entry && typeof entry === "object" && String(entry.special ? "special" : "") === "special") {
          out.special = String(entry.special || "");
          return;
        }
        pushSkill("skill" + (i + 1), entry);
      });
      return out;
    }

    Object.keys(raw).forEach(key => {
      if (String(key).toLowerCase() === "special") {
        const value = raw[key];
        out.special = value == null ? "" : String(value);
        return;
      }
      pushSkill(key, raw[key]);
    });

    // skill1、skill2… 按编号排，其余键按出现顺序跟在后面
    out.skills.sort((a, b) => {
      const na = Number(String(a.key).replace(/^skill/i, ""));
      const nb = Number(String(b.key).replace(/^skill/i, ""));
      const va = Number.isFinite(na) ? na : Infinity;
      const vb = Number.isFinite(nb) ? nb : Infinity;
      return va - vb;
    });
    return out;
  }

  /* ---------- 四维：生命 / 饥饿 / 理智 / 攻击 ---------- */

  const STAT_FIELDS = [
    { key: "health", kind: "health", label: "生命值" },
    { key: "hunger", kind: "hunger", label: "饥饿值" },
    { key: "sanity", kind: "sanity", label: "理智值" },
    { key: "damage", kind: "attack", label: "攻击" }
  ];

  /** 没写、null、空串都算缺值：卡片和详情都不显示这一维 */
  function hasStatValue(value) {
    return value != null && String(value).trim() !== "";
  }

  function hasState(item) {
    if (!item) return false;
    return STAT_FIELDS.some(field => hasStatValue(item[field.key]));
  }

  /**
   * 维数值数字、字符串都认：150 与 "150"、"150abvd"、"-40/min" 都会显示。
   * 纯文字包进 b；已写标签（notice / b 等）走正文白名单。
   */
  function statValueHTML(value) {
    const raw = String(value).trim();
    if (/<\/?[a-zA-Z]/.test(raw)) return tagHTML(raw);
    return "<b>" + escapeHTML(raw) + "</b>";
  }

  /**
   * 圆圈只渲染有值的维，顺序固定为生命 → 饥饿 → 理智 → 攻击。
   * 一个都没有时返回空串。
   */
  function statesHTML(item) {
    if (!window.CommonTags || !item) return "";
    const list = [];
    STAT_FIELDS.forEach(field => {
      if (!hasStatValue(item[field.key])) return;
      list.push({
        kind: field.kind,
        valueHTML: statValueHTML(item[field.key]),
        label: field.label
      });
    });
    if (!list.length) return "";
    return CommonTags.statesHTML(list);
  }

  /* ---------- 模组选择（与食物图鉴同一套交互） ---------- */

  function readCachedTags() {
    try {
      const raw = localStorage.getItem(MOD_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : null;
    } catch (err) {
      return null;
    }
  }

  function writeCachedTags(tags) {
    try {
      localStorage.setItem(MOD_CACHE_KEY, JSON.stringify(tags.map(String)));
    } catch (err) {
      /* 隐私模式下 localStorage 可能不可用，忽略即可 */
    }
  }

  function defaultEnabledTags() {
    const mods = modList();
    const vanilla = mods.find(mod => modKey(mod) === "");
    if (vanilla) return [""];
    return mods[0] ? [modKey(mods[0])] : [];
  }

  function normalizeEnabledTags(tags) {
    const allowed = new Set(modList().map(modKey));
    const next = [];
    (tags || []).forEach(tag => {
      const key = String(tag);
      if (!allowed.has(key) || next.includes(key)) return;
      next.push(key);
    });
    if (!next.length) return defaultEnabledTags();
    return next;
  }

  function paintModHandle(open) {
    const handle = $("mod-drawer-handle");
    const arrow = $("mod-drawer-arrow");
    if (handle) handle.setAttribute("aria-expanded", open ? "true" : "false");
    if (arrow) arrow.textContent = open ? "<" : ">";
  }

  /**
   * 手机端按钮收起横排、展开竖排（与食物图鉴同一套交互）：
   * 展开先切竖排再滑入；收起先滑出再切回横排。
   */
  let modDrawerTimer = 0;

  function setModDrawerOpen(open) {
    const drawer = $("mod-drawer");
    if (!drawer) return;
    const on = !!open;
    const narrow = typeof window.matchMedia === "function"
      && window.matchMedia("(max-width: 720px)").matches;
    clearTimeout(modDrawerTimer);

    if (!narrow) {
      drawer.classList.remove("is-vertical");
      drawer.classList.toggle("is-open", on);
      paintModHandle(on);
      return;
    }
    if (on) {
      drawer.classList.add("is-vertical");
      paintModHandle(true);
      modDrawerTimer = setTimeout(() => drawer.classList.add("is-open"), 16);
      return;
    }
    drawer.classList.remove("is-open");
    paintModHandle(false);
    modDrawerTimer = setTimeout(() => drawer.classList.remove("is-vertical"), 240);
  }

  function bindModDrawer() {
    const handle = $("mod-drawer-handle");
    if (!handle || handle.dataset.bound === "1") return;
    handle.dataset.bound = "1";
    handle.addEventListener("click", () => {
      const drawer = $("mod-drawer");
      if (!drawer) return;
      setModDrawerOpen(!drawer.classList.contains("is-open"));
    });
  }

  function renderModList(onChange) {
    const host = $("mod-list");
    if (!host) return;
    const enabled = new Set(DATA.enabledTags.map(String));
    host.innerHTML = modList().map(mod => {
      const tag = modKey(mod);
      const name = (mod && mod.name) || tag || "原版";
      const checked = enabled.has(tag) ? " checked" : "";
      return (
        `<label class="mod-check"><input type="checkbox" data-mod-tag="${escapeHTML(tag)}"${checked}>` +
        `<span>${escapeHTML(name)}</span></label>`
      );
    }).join("");
    host.querySelectorAll("input[data-mod-tag]").forEach(input => {
      input.addEventListener("change", async () => {
        const tags = [...host.querySelectorAll("input[data-mod-tag]:checked")].map(el => el.dataset.modTag || "");
        DATA.enabledTags = normalizeEnabledTags(tags.length ? tags : defaultEnabledTags());
        writeCachedTags(DATA.enabledTags);
        renderModList(onChange);
        await reload();
        if (typeof onChange === "function") onChange();
      });
    });
  }

  /* ---------- 数据加载 ---------- */

  function mergeItems(parts) {
    const items = [];
    (parts || []).forEach(part => {
      const tag = part && part.tag != null ? String(part.tag) : "";
      const list = part && part.block && Array.isArray(part.block.items) ? part.block.items : [];
      list.forEach(item => {
        if (!item || typeof item !== "object") return;
        const copy = Object.assign({}, item);
        copy.origin = tag;
        items.push(copy);
      });
    });
    return { items };
  }

  /**
   * 跨模组同 id / 同名时：模组条目的 id 加 tag_ 前缀，名字加「模组名·」前缀。
   * 与食物图鉴同一规则，保证 <monster>名字</monster> 能唯一对应。
   */
  function disambiguateCollidingItems(items) {
    const list = Array.isArray(items) ? items : [];
    const idMap = new Map();
    const nameMap = new Map();
    const vanillaIds = new Set();

    list.forEach(item => {
      const isVanilla = !originKeyOf(item);
      const id = item.id != null ? String(item.id).trim() : "";
      const name = item.name != null ? String(item.name).trim() : "";
      if (id) {
        if (isVanilla) vanillaIds.add(id);
        if (!idMap.has(id)) idMap.set(id, []);
        idMap.get(id).push(item);
      }
      if (name) {
        if (!nameMap.has(name)) nameMap.set(name, []);
        nameMap.get(name).push(item);
      }
    });

    const originsOf = entries => new Set(entries.map(item => originKeyOf(item)));

    idMap.forEach((entries, id) => {
      if (originsOf(entries).size < 2) return;
      if (vanillaIds.has(id)) return;
      entries.forEach(item => {
        const tag = originKeyOf(item);
        if (!tag) return;
        item.baseId = item.baseId == null ? id : item.baseId;
        if (!String(item.id).startsWith(tag + "_")) item.id = tag + "_" + id;
      });
    });

    nameMap.forEach((entries, name) => {
      if (originsOf(entries).size < 2) return;
      entries.forEach(item => {
        const tag = originKeyOf(item);
        if (!tag) return;
        const scopeId = item.id != null ? String(item.id).trim() : "";
        if (scopeId && vanillaIds.has(scopeId)) return;
        item.baseName = item.baseName == null ? name : item.baseName;
        const label = modDisplayName(tag);
        const cur = String(item.name || "");
        if (!cur.startsWith(label + "·")) item.name = label + "·" + name;
      });
    });
  }

  async function reload() {
    const mods = modList().filter(mod => DATA.enabledTags.includes(modKey(mod)));
    const parts = await Promise.all(
      mods.map(async mod => ({
        tag: modKey(mod),
        block: await loadJson(mod.monster).catch(() => ({ items: [] }))
      }))
    );
    DATA.items = mergeItems(parts).items;
    disambiguateCollidingItems(DATA.items);
  }

  function items() {
    return Array.isArray(DATA.items) ? DATA.items : [];
  }

  function itemKey(item) {
    if (!item) return "";
    if (item.id != null && String(item.id).trim()) return String(item.id).trim();
    return String(item.name || "").trim();
  }

  /** 按名字或 id 找怪物；名字优先，短名（消歧前的 baseName）也认 */
  function findByNameOrId(key, preferOrigin) {
    const target = String(key == null ? "" : key).trim();
    if (!target) return null;
    const list = items();
    const pick = candidates => {
      if (!candidates.length) return null;
      if (preferOrigin != null) {
        const same = candidates.find(item => originKeyOf(item) === String(preferOrigin));
        if (same) return same;
      }
      const exactVanilla = candidates.find(item => !originKeyOf(item));
      return exactVanilla || candidates[0];
    };
    return pick(list.filter(item => String(item.name || "") === target))
      || pick(list.filter(item => String(item.baseName || "") === target))
      || pick(list.filter(item => itemKey(item) === target))
      || pick(list.filter(item => String(item.baseId || "") === target));
  }

  /* ---------- 分组 ---------- */

  /**
   * 卡片只按 tag 最后一位排序。最后一位是文字时按文字排；
   * 是数字时相同数字进同一组，数字小的在前。前面的标签只展示。
   * 完全相同再按名字。没有 tag 的排在最后。
   */
  function compareByTags(a, b) {
    const xa = lastTag(a);
    const xb = lastTag(b);
    if (xa == null && xb == null) {
      return String((a && a.name) || "").localeCompare(String((b && b.name) || ""), "zh");
    }
    if (xa == null) return 1;
    if (xb == null) return -1;
    const cmp = compareTagPart(xa, xb);
    if (cmp) return cmp;
    return String((a && a.name) || "").localeCompare(String((b && b.name) || ""), "zh");
  }

  /** 先按模组顺序，再按 main，卡片再按 tag 最后一位 */
  function groupByOriginThenMain(list) {
    const src = Array.isArray(list) ? list : [];
    const byOrigin = new Map();
    src.forEach(item => {
      const key = originKeyOf(item);
      if (!byOrigin.has(key)) byOrigin.set(key, []);
      byOrigin.get(key).push(item);
    });

    const order = [];
    const seen = new Set();
    modList().forEach(mod => {
      const key = modKey(mod);
      if (byOrigin.has(key)) {
        seen.add(key);
        order.push(key);
      }
    });
    [...byOrigin.keys()]
      .filter(key => !seen.has(key))
      .sort((a, b) => a.localeCompare(b, "zh"))
      .forEach(key => order.push(key));

    return order.map(key => {
      const bucket = byOrigin.get(key);
      const mainMap = new Map();
      bucket.forEach(item => {
        const main = mainOf(item);
        if (!mainMap.has(main)) mainMap.set(main, []);
        mainMap.get(main).push(item);
      });
      const mains = [...mainMap.keys()]
        .sort((a, b) => a.localeCompare(b, "zh"))
        .map(main => ({
          key: main,
          label: main,
          items: mainMap.get(main).slice().sort(compareByTags)
        }));
      return {
        key,
        label: key ? modDisplayName(key) : "原版",
        mains,
        items: bucket
      };
    });
  }

  /** 全部出现过的展示标签，供右侧筛选面板用 */
  function allTags(list) {
    const map = new Map();
    (Array.isArray(list) ? list : []).forEach(item => {
      allItemTags(item).forEach(tag => {
        map.set(tag, (map.get(tag) || 0) + 1);
      });
    });
    return [...map.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], "zh"))
      .map(([tag, count]) => ({ tag, count }));
  }

  /** 筛选：选中标签时，怪物的 tag 必须包含全部选中项（且） */
  function filterByTags(list, selected) {
    const want = Array.isArray(selected) ? selected.filter(Boolean) : [];
    if (!want.length) return Array.isArray(list) ? list.slice() : [];
    return (Array.isArray(list) ? list : []).filter(item => {
      const tags = allItemTags(item);
      return want.every(tag => tags.indexOf(tag) >= 0);
    });
  }

  /** 搜索用：名字、id、main、tag 全参与匹配 */
  function searchHaystack(item) {
    return [item.name || "", item.id || "", mainOf(item), allItemTags(item).join(" ")]
      .join(" ")
      .toLowerCase();
  }

  function matchQuery(item, query) {
    const q = String(query == null ? "" : query).trim().toLowerCase();
    if (!q) return true;
    return searchHaystack(item).includes(q);
  }

  /* ---------- 跳转 ---------- */

  /** 当前页面地址（去掉查询串），用于拼跳转链接 */
  function pageHref(id) {
    const base = location.pathname;
    return base + "?id=" + encodeURIComponent(String(id || ""));
  }

  /** monster 标签点击：与其他页面共用同一套跳转约定 */
  function monsterLinkHref(name) {
    return pageHref(name);
  }

  function tagBindOptions() {
    /** 跳到本页并打开指定怪物，名字或 id 都认 */
    const goMonster = target => {
      const item = findByNameOrId(target);
      if (!item) return;
      location.href = pageHref(itemKey(item));
    };
    return {
      onCharacterClick() {
        /* 怪物页不处理角色跳转，只上色 */
      },
      /** <somebody name="猎犬">…</somebody> */
      onSomebodyClick: goMonster,
      /** <something name="…">…</something>：部分特殊物品指向角色页的专属内容 */
      onSomethingClick(target) {
        location.href = asset("../skill.html") + "?item=" + encodeURIComponent(target);
      },
      /** <creature name="猎犬">…</creature>：与 somebody 同一套规则 */
      onCreatureClick: goMonster
    };
  }

  function bindContentTags(root) {
    if (!window.CommonTags || !root) return;
    CommonTags.bind(root, tagBindOptions());
  }

  /* ---------- 概述 ---------- */

  function setOverviewOpen(open) {
    const wrap = $("page-overview");
    const panel = $("page-overview-panel");
    const btn = $("page-overview-btn");
    if (!wrap || !panel || !btn || wrap.hidden) return;
    panel.hidden = !open;
    wrap.classList.toggle("is-open", !!open);
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function bindPageOverview() {
    const wrap = $("page-overview");
    const panel = $("page-overview-panel");
    const btn = $("page-overview-btn");
    const body = $("page-overview-body");
    if (!wrap || !panel || !btn) return;
    if (body) bindContentTags(body);
    setOverviewOpen(false);
    if (btn.dataset.bound === "1") return;
    btn.dataset.bound = "1";
    btn.addEventListener("click", e => {
      e.stopPropagation();
      setOverviewOpen(panel.hidden);
    });
    document.addEventListener("click", e => {
      if (!wrap || wrap.hidden || wrap.contains(e.target)) return;
      setOverviewOpen(false);
    });
  }

  /* ---------- 启动 ---------- */

  async function boot(options) {
    const opts = options || {};
    bindModDrawer();
    paintModHandle(false);
    bindPageOverview();
    if (window.CommonTags) {
      CommonTags.installNoticeTips({ tipId: "notice-tip", bindOptions: tagBindOptions() });
    }
    try {
      DATA.mod = await loadJson("data/monster/mod_config.json");
      DATA.enabledTags = normalizeEnabledTags(readCachedTags() || defaultEnabledTags());
      writeCachedTags(DATA.enabledTags);
      renderModList(opts.onModsChange);
      if (opts.loadData !== false) await reload();
      if (typeof opts.onReady === "function") opts.onReady();
    } catch (err) {
      console.error(err);
      const host = $("mod-list");
      if (host) host.innerHTML = `<span class="panel-note">模组配置加载失败</span>`;
    }
  }

  /* ---------- 掉落 ---------- */

  /**
   * 掉落：基本元素。与 foodfarm 的 dropLabel 同语义，但怪物页没有重量上限，
   * 所以这里只处理概率与 basic 标注（total / extra）。
   */
  function dropChanceText(chance) {
    if (chance == null || chance === "") return "";
    if (typeof chance === "string") return chance.trim();
    const n = Number(chance);
    if (!Number.isFinite(n)) return String(chance);
    if (n >= 0 && n <= 1) {
      const pct = Math.round(n * 1000) / 10;
      return (Number.isInteger(pct) ? String(pct) : pct.toFixed(1)) + "%";
    }
    return String(n) + "%";
  }

  /** basic 语义：min/max（重量档位）、total（独立概率）、extra（额外掉落） */
  function dropBasicKind(drop) {
    if (!drop || typeof drop !== "object") return "";
    const basic = drop.basic;
    if (basic == null) return "";
    if (typeof basic === "string") {
      const s = basic.trim().toLowerCase();
      return s === "total" || s === "extra" || s === "weight" ? s : "";
    }
    if (typeof basic === "object") {
      const w = String(basic.weight == null ? "" : basic.weight).trim().toLowerCase();
      if (w === "min" || w === "max" || w === "total" || w === "extra") return w;
    }
    return "";
  }

  /** 分组归一化的组号：没写 group 的都算第 1 组 */
  function dropGroupKey(drop) {
    if (!drop || typeof drop !== "object") return 1;
    const g = drop.group;
    if (g == null || g === "") return 1;
    const n = Number(g);
    return Number.isFinite(n) ? n : String(g);
  }

  function dropsRaw(item) {
    if (!item) return undefined;
    if (Object.prototype.hasOwnProperty.call(item, "drops")) return item.drops;
    return undefined;
  }

  function dropsOf(item) {
    const raw = dropsRaw(item);
    if (raw == null) return [];
    if (Array.isArray(raw)) return raw.filter(Boolean);
    if (typeof raw === "string" || typeof raw === "object") return [raw];
    return [];
  }

  /** 掉落名里的数量（×1、×2…）包进 <b>，与规则里的强调写法一致 */
  function dropNameHTML(base) {
    const text = String(base == null ? "" : base);
    if (!text) return "";
    return text.replace(/(×\s*\d+(?:\.\d+)?)/g, "<b>$1</b>");
  }

  function dropLabel(drop) {
    if (drop == null) return "";
    if (typeof drop === "string") return drop.trim();
    if (typeof drop !== "object") return String(drop);
    const name = drop.name != null && String(drop.name).trim() ? String(drop.name).trim() : "";
    const id = drop.id != null && String(drop.id).trim() ? String(drop.id).trim() : "";
    const base = name || id;
    if (!base) return "";
    // 数量直接写在 name 里（如「小鱼块×1」），不再读 value / count，避免重复；数量段用 <b> 强调
    const nameHtml = dropNameHTML(base);
    const chance = dropChanceText(drop.chance != null ? drop.chance : drop.prob);
    // total 就是普通独立概率（不额外标注）；extra 由列表行首的「额外」标出，这里不重复
    let out = nameHtml;
    if (chance) out += "（" + chance + "）";
    return out;
  }

  /** 展示用掉落文案：undefined → null（整行不显示）；null → 「无掉落物」 */
  function dropsDisplay(item) {
    const raw = dropsRaw(item);
    if (raw === undefined) return null;
    if (raw === null) return "无掉落物";
    const text = dropsOf(item).map(dropLabel).filter(Boolean).join("、");
    return text || null;
  }

  /** 是否写了 basic（用于决定是否按「按类别」分组展示） */
  function hasBasicDrops(item) {
    return dropsOf(item).some(d => d && typeof d === "object" && dropBasicKind(d));
  }

  /** 该怪物所属数据目录下的 video 文件夹 */
  function videoDirOf(item) {
    const origin = originKeyOf(item);
    const mod = modList().find(entry => modKey(entry) === origin);
    const jsonPath = mod && mod.monster ? String(mod.monster).replace(/\\/g, "/") : "";
    if (jsonPath) return jsonPath.replace(/\/[^/]+$/, "") + "/video/";
    if (!origin) return "data/monster/origin/video/";
    return "data/monster/mod/" + origin + "/video/";
  }

  /** 只写文件名时，到该怪物的 video 文件夹里找；已带目录的路径按站点根目录解析 */
  function resolveVideoPath(item, path) {
    const raw = String(path == null ? "" : path).trim().replace(/\\/g, "/");
    if (!raw) return "";
    if (/^(?:https?:|data:|\/)/i.test(raw) || raw.indexOf("/") >= 0) return raw;
    return videoDirOf(item) + raw;
  }

  function videoChildList(raw) {
    if (raw == null || raw === "") return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw !== "object") return [];
    const keys = Object.keys(raw);
    keys.sort((a, b) => {
      const na = /^video\d+$/i.test(a) ? Number(String(a).replace(/^video/i, "")) : Infinity;
      const nb = /^video\d+$/i.test(b) ? Number(String(b).replace(/^video/i, "")) : Infinity;
      return na - nb;
    });
    return keys.map(key => raw[key]);
  }

  /**
   * 攻击演示视频：每条怪物都有 video 对象，子项写 name、path 等。
   * 空对象或文件还没放进对应 video 文件夹时，页面不渲染视频块。
   */
  function videoList(item) {
    const out = [];
    videoChildList(item && item.video).forEach(entry => {
      if (entry == null || entry === "") return;
      if (typeof entry === "string") {
        const src = resolveVideoPath(item, entry);
        if (src) out.push({ src, name: "", desc: "" });
        return;
      }
      if (typeof entry !== "object") return;
      const src = resolveVideoPath(item, entry.path || entry.src || entry.video || "");
      const name = String(entry.name || entry.title || "").trim();
      const desc = String(entry.desc || entry.text || entry.action || "").trim();
      if (src) out.push({ src, name, desc });
    });
    return out;
  }

  /** 视频文件已放到站点里才算可播；只写了路径、文件还没上传时保持关闭 */
  async function videoFileExists(src) {
    const url = asset(src);
    if (!url) return false;
    try {
      const head = await fetch(url, { method: "HEAD", cache: "no-store" });
      if (head.ok) return true;
      if (head.status !== 405 && head.status !== 501) return false;
    } catch (err) {
      /* 个别静态服务不支持 HEAD，再试一次 GET */
    }
    try {
      const res = await fetch(url, { method: "GET", cache: "no-store" });
      return res.ok;
    } catch (err) {
      return false;
    }
  }

  return {
    DATA,
    $,
    asset,
    escapeHTML,
    tagHTML,
    loadJson,
    modList,
    modKey,
    modDisplayName,
    originKeyOf,
    originLabel,
    tagList,
    tagPath,
    lastTag,
    allItemTags,
    compareByTags,
    mainOf,
    mechanismOf,
    hasState,
    statesHTML,
    items,
    itemKey,
    findByNameOrId,
    groupByOriginThenMain,
    allTags,
    filterByTags,
    matchQuery,
    pageHref,
    monsterLinkHref,
    tagBindOptions,
    bindContentTags,
    boot,
    reload,
    setOverviewOpen,
    dropsOf,
    dropsDisplay,
    dropLabel,
    dropChanceText,
    dropBasicKind,
    dropGroupKey,
    hasBasicDrops,
    videoList,
    videoFileExists
  };
});
