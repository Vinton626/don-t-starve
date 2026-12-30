/**
 * 怪物图鉴页面逻辑
 * 结构：模组 → main（大分类）→ 怪物卡片；右上角搜索先出定位结果，右侧抽屉按 tag 筛选
 */
let monsterQuery = "";
let selectedTags = new Set();
let openMains = new Set();
let activeMonster = null;

const esc = text => Monster.escapeHTML(text);
const html = text => Monster.tagHTML(text);

function mainDomKey(origin, main) {
  return String(origin == null ? "" : origin) + "\u0000" + String(main == null ? "" : main);
}

/* ---------- 卡片 ---------- */

function tagChipsHTML(item) {
  const tags = Monster.tagList(item);
  if (!tags.length) return "";
  return (
    `<div class="monster-card-tags">` +
    tags.map(tag => `<span class="monster-chip">${esc(tag)}</span>`).join("") +
    `</div>`
  );
}

function monsterCardHTML(item) {
  const id = itemKeyOf(item);
  const stats = Monster.statesHTML(item);
  return (
    `<div class="monster-card" data-monster-id="${esc(id)}">` +
    `<button type="button" class="monster-card-main">` +
    `<div class="monster-card-name">${html(item.name || item.id || "未命名")}</div>` +
    tagChipsHTML(item) +
    (stats ? `<div class="monster-card-stats tag-text">${stats}</div>` : "") +
    `</button>` +
    `</div>`
  );
}

function itemKeyOf(item) {
  return Monster.itemKey(item);
}

/* ---------- 主列表：模组 → main ---------- */

function mainSectionHTML(originKey, main) {
  const key = mainDomKey(originKey, main.key);
  const collapsed = !openMains.has(key);
  return (
    `<section class="monster-main" data-main-key="${esc(key)}">` +
    `<button type="button" class="monster-main-toggle" data-main-toggle="${esc(key)}" aria-expanded="${collapsed ? "false" : "true"}">` +
    `<span class="monster-main-arrow" aria-hidden="true">${collapsed ? "▸" : "▾"}</span>` +
    `<span class="monster-main-title">${esc(main.label)}</span>` +
    `<span class="monster-main-count">${main.items.length}</span>` +
    `</button>` +
    `<div class="monster-main-body"${collapsed ? " hidden" : ""}>` +
    `<div class="monster-grid">${main.items.map(monsterCardHTML).join("")}</div>` +
    `</div>` +
    `</section>`
  );
}

function originSectionHTML(group) {
  const originKey = group.key == null ? "" : String(group.key);
  return (
    `<section class="origin-section" data-origin="${esc(originKey)}">` +
    `<div class="origin-section-head">` +
    `<span class="origin-section-title">${esc(group.label)}</span>` +
    `<span class="origin-section-count">${group.items.length}</span>` +
    `</div>` +
    `<div class="monster-main-list">${group.mains.map(main => mainSectionHTML(originKey, main)).join("")}</div>` +
    `</section>`
  );
}

function render() {
  const host = Monster.$("monster-body");
  if (!host) return;
  const all = Monster.items();
  if (!all.length) {
    host.innerHTML = `<p class="panel-note">暂无怪物数据。左上角可以勾选模组。</p>`;
    return;
  }
  const filtered = Monster.filterByTags(all, [...selectedTags]);
  if (!filtered.length) {
    host.innerHTML = `<p class="panel-note">当前筛选没有匹配的怪物。</p>`;
    return;
  }
  const groups = Monster.groupByOriginThenMain(filtered);
  host.innerHTML = groups.map(originSectionHTML).join("");
  Monster.bindContentTags(host);

  host.querySelectorAll("[data-monster-id]").forEach(card => {
    const id = card.getAttribute("data-monster-id");
    const item = all.find(x => itemKeyOf(x) === id) || null;
    const btn = card.querySelector(".monster-card-main");
    if (btn && item) {
      btn.addEventListener("click", () => openMonsterModal(item));
    }
  });
}

function bindMainToggles() {
  const host = Monster.$("monster-body");
  if (!host || host.dataset.bound === "1") return;
  host.dataset.bound = "1";
  host.addEventListener("click", e => {
    const btn = e.target.closest("[data-main-toggle]");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const key = btn.getAttribute("data-main-toggle") || "";
    const willOpen = !openMains.has(key);
    if (willOpen) openMains.add(key);
    else openMains.delete(key);
    const section = btn.closest(".monster-main");
    const body = section && section.querySelector(".monster-main-body");
    const arrow = btn.querySelector(".monster-main-arrow");
    if (body) body.hidden = !willOpen;
    if (arrow) arrow.textContent = willOpen ? "▾" : "▸";
    btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
  });
}

/* ---------- 搜索（定位结果：模组 → main → tag） ---------- */

function searchResultsHTML(list, query) {
  if (!list.length) return `<li class="monster-search-empty">没有匹配的怪物。</li>`;
  return list.map(item => {
    const origin = Monster.originLabel(item);
    const main = Monster.mainOf(item);
    const tags = Monster.allItemTags(item);
    const tagText = tags.length ? tags.map(esc).join(" / ") : "无标签";
    return (
      `<li class="monster-search-item">` +
      `<div class="monster-search-path">` +
      `<span class="monster-search-origin">${esc(origin)}</span>` +
      `<span class="monster-search-sep">›</span>` +
      `<span class="monster-search-main">${esc(main)}</span>` +
      `<span class="monster-search-sep">›</span>` +
      `<span class="monster-search-tags">${tagText}</span>` +
      `</div>` +
      `<button type="button" class="monster-search-go" data-search-go="${esc(itemKeyOf(item))}">` +
      `${html(item.name || item.id || "")}<span class="monster-search-go-arrow" aria-hidden="true">→</span>` +
      `</button>` +
      `</li>`
    );
  }).join("");
}

function renderSearch() {
  const panel = Monster.$("monster-search-panel");
  const list = Monster.$("monster-search-results");
  const input = Monster.$("monster-search");
  if (!panel || !list) return;
  const q = String(monsterQuery || "").trim();
  if (!q) {
    panel.hidden = true;
    list.innerHTML = "";
    return;
  }
  const found = Monster.items().filter(item => Monster.matchQuery(item, q)).slice().sort(Monster.compareByTags);
  panel.hidden = false;
  list.innerHTML = searchResultsHTML(found, q);
  Monster.bindContentTags(list);
  if (input) input.setAttribute("aria-expanded", "true");
  list.querySelectorAll("[data-search-go]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-search-go");
      const item = Monster.items().find(x => itemKeyOf(x) === id);
      if (!item) return;
      // 直接跳转并打开对应怪物
      location.href = Monster.pageHref(id);
    });
  });
}

function bindSearch() {
  const input = Monster.$("monster-search");
  if (!input || input.dataset.bound === "1") return;
  input.dataset.bound = "1";
  input.addEventListener("input", () => {
    monsterQuery = input.value || "";
    renderSearch();
  });
  input.addEventListener("focus", () => {
    if (String(monsterQuery || "").trim()) renderSearch();
  });
  document.addEventListener("click", e => {
    const panel = Monster.$("monster-search-panel");
    const wrap = Monster.$("monster-search-wrap");
    if (!panel || panel.hidden) return;
    if (wrap && wrap.contains(e.target)) return;
    panel.hidden = true;
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    const panel = Monster.$("monster-search-panel");
    if (panel && !panel.hidden) panel.hidden = true;
  });
}

/* ---------- 右侧 tag 筛选 ---------- */

function renderFilters() {
  const host = Monster.$("monster-filter-list");
  if (!host) return;
  const tags = Monster.allTags(Monster.items());
  if (!tags.length) {
    host.innerHTML = `<p class="panel-note">暂无标签。</p>`;
    return;
  }
  host.innerHTML = tags.map(({ tag, count }) => {
    const on = selectedTags.has(tag);
    return (
      `<label class="monster-filter-item${on ? " is-on" : ""}">` +
      `<input type="checkbox" data-filter-tag="${esc(tag)}"${on ? " checked" : ""}>` +
      `<span class="monster-filter-name">${esc(tag)}</span>` +
      `<span class="monster-filter-count">${count}</span>` +
      `</label>`
    );
  }).join("");
  host.querySelectorAll("input[data-filter-tag]").forEach(input => {
    input.addEventListener("change", () => {
      const tag = input.getAttribute("data-filter-tag") || "";
      if (input.checked) selectedTags.add(tag);
      else selectedTags.delete(tag);
      renderFilters();
      render();
    });
  });
}

function drawerOpen(id) {
  const drawer = Monster.$(id);
  return !!(drawer && drawer.classList.contains("is-open"));
}

function setDrawer(id, open) {
  const drawer = Monster.$(id);
  if (!drawer) return;
  drawer.classList.toggle("is-open", !!open);
  const handle = drawer.querySelector(".side-drawer-handle");
  if (handle) handle.setAttribute("aria-expanded", open ? "true" : "false");
}

function bindFilterDrawer() {
  const drawer = Monster.$("monster-filter-drawer");
  const handle = drawer && drawer.querySelector(".side-drawer-handle");
  if (handle && handle.dataset.bound !== "1") {
    handle.dataset.bound = "1";
    handle.addEventListener("click", () => setDrawer("monster-filter-drawer", !drawerOpen("monster-filter-drawer")));
  }
  const reset = Monster.$("monster-filter-reset");
  if (reset && reset.dataset.bound !== "1") {
    reset.dataset.bound = "1";
    reset.addEventListener("click", () => {
      selectedTags.clear();
      renderFilters();
      render();
    });
  }
}

/* ---------- 详情弹窗 ---------- */

function mechanismHTML(item) {
  const mech = Monster.mechanismOf(item);
  if (!mech.skills.length && !mech.special) return "";
  const skillRows = mech.skills.map(skill => {
    const cd = skill.cd ? `<span class="monster-skill-cd tag-text">冷却 ${html(skill.cd)}</span>` : "";
    return (
      `<li class="monster-skill">` +
      `<div class="monster-skill-head">` +
      `<span class="monster-skill-name">${html(skill.name)}</span>` +
      cd +
      `</div>` +
      (skill.action ? `<div class="monster-skill-action tag-text">${html(skill.action)}</div>` : "") +
      `</li>`
    );
  }).join("");
  const special = mech.special
    ? `<div class="monster-special tag-text"><span class="monster-special-label">特殊</span>${html(mech.special)}</div>`
    : "";
  return (
    `<div class="monster-modal-block">` +
    `<div class="monster-modal-label">技能</div>` +
    (skillRows ? `<ul class="monster-skill-list">${skillRows}</ul>` : "") +
    special +
    `</div>`
  );
}

/** 掉落块：普通掉落一行、额外掉落一行 */
function monsterDropsHTML(item) {
  const drops = Monster.dropsOf(item);
  if (!drops.length) return "";
  // 「额外」：basic 为 extra 的单独列；其余都算普通
  const extraList = drops.filter(d => d && typeof d === "object" && Monster.dropBasicKind(d) === "extra");
  const normalList = drops.filter(d => !(extraList.indexOf(d) >= 0));
  const line = list => list.map(d => Monster.dropLabel(d)).filter(Boolean).join("、");
  const rows = [];
  const normalText = line(normalList);
  if (normalText) rows.push(`<div class="monster-drops-row">${html(normalText)}</div>`);
  const extraText = line(extraList);
  if (extraText) {
    rows.push(`<div class="monster-drops-row is-extra"><span class="monster-drops-tag">额外</span>${html(extraText)}</div>`);
  }
  if (!rows.length) return "";
  return (
    `<div class="monster-modal-block">` +
    `<div class="monster-modal-label">掉落</div>` +
    rows.join("") +
    `</div>`
  );
}

function rangeDetailHTML(item) {
  const range = item && item.range != null ? String(item.range).trim() : "";
  if (!range) return "";
  return (
    `<div class="monster-modal-block">` +
    `<div class="monster-modal-label">范围</div>` +
    `<div class="monster-modal-text tag-text">${html(range)}</div>` +
    `</div>`
  );
}

function videoBlockHTML(entries) {
  if (!entries.length) return "";
  const rows = entries.map(entry => {
    const title = entry.name
      ? `<div class="monster-video-title">${html(entry.name)}</div>`
      : "";
    const desc = entry.desc
      ? `<div class="monster-video-desc tag-text">${html(entry.desc)}</div>`
      : "";
    return (
      `<div class="monster-video-item">` +
      title +
      `<video class="monster-video" controls playsinline preload="metadata" src="${esc(Monster.asset(entry.src))}"></video>` +
      desc +
      `</div>`
    );
  }).join("");
  return (
    `<div class="monster-modal-block" data-monster-videos="1">` +
    `<div class="monster-modal-label">攻击演示</div>` +
    rows +
    `</div>`
  );
}

let videoProbeToken = 0;

async function fillMonsterVideos(item) {
  const token = ++videoProbeToken;
  const listed = Monster.videoList(item);
  if (!listed.length) return;
  const ready = [];
  for (let i = 0; i < listed.length; i++) {
    if (await Monster.videoFileExists(listed[i].src)) ready.push(listed[i]);
  }
  if (token !== videoProbeToken || activeMonster !== item) return;
  const body = Monster.$("monster-modal-body");
  if (!body || !ready.length) return;
  const old = body.querySelector("[data-monster-videos]");
  if (old) old.remove();
  const rangeBlock = [...body.querySelectorAll(".monster-modal-block")].find(block => {
    const label = block.querySelector(".monster-modal-label");
    return label && label.textContent === "范围";
  });
  const wrap = document.createElement("div");
  wrap.innerHTML = videoBlockHTML(ready);
  const node = wrap.firstElementChild;
  if (!node) return;
  if (rangeBlock && rangeBlock.nextSibling) body.insertBefore(node, rangeBlock.nextSibling);
  else if (rangeBlock) body.appendChild(node);
  else body.insertBefore(node, body.firstChild);
}

function pauseMonsterVideos() {
  const modal = Monster.$("monster-modal");
  if (!modal) return;
  modal.querySelectorAll("video").forEach(video => {
    try { video.pause(); } catch (err) { /* 关闭时停播失败可忽略 */ }
  });
}

function modalBodyHTML(item) {  const parts = [];
  const rangeHTML = rangeDetailHTML(item);
  if (rangeHTML) parts.push(rangeHTML);
  const manage = item.manage != null ? String(item.manage).trim() : "";
  if (manage) {
    parts.push(
      `<div class="monster-modal-block">` +
      `<div class="monster-modal-label">应对</div>` +
      `<div class="monster-modal-text tag-text">${html(manage)}</div>` +
      `</div>`
    );
  }
  parts.push(mechanismHTML(item));

  const live = item.live != null ? String(item.live).trim() : "";
  if (live) {
    parts.push(
      `<div class="monster-modal-block">` +
      `<div class="monster-modal-label">生成</div>` +
      `<div class="monster-modal-text tag-text">${html(live)}</div>` +
      `</div>`
    );
  }
  const activity = item.activity != null ? String(item.activity).trim() : "";
  if (activity) {
    parts.push(
      `<div class="monster-modal-block">` +
      `<div class="monster-modal-label">相关事件</div>` +
      `<div class="monster-modal-text tag-text">${html(activity)}</div>` +
      `</div>`
    );
  }

  // 掉落：按 normal / extra 分两行列出；没有 drops 字段就整块不显示
  const dropsHTML = monsterDropsHTML(item);
  if (dropsHTML) parts.push(dropsHTML);

  const extra = item.extra != null ? String(item.extra).trim() : "";
  if (extra) {
    parts.push(
      `<div class="monster-modal-block">` +
      `<div class="monster-modal-label">额外</div>` +
      `<div class="monster-modal-text tag-text">${html(extra)}</div>` +
      `</div>`
    );
  }
  return parts.join("");
}

function openMonsterModal(item) {
  const modal = Monster.$("monster-modal");
  if (!modal || !item) return;
  activeMonster = item;
  const title = Monster.$("monster-modal-title");
  const stats = Monster.$("monster-modal-stats");
  const meta = Monster.$("monster-modal-meta");
  const body = Monster.$("monster-modal-body");

  if (title) title.innerHTML = html(item.name || item.id || "怪物");
  if (stats) {
    const statsHTML = Monster.statesHTML(item);
    stats.innerHTML = statsHTML;
    stats.hidden = !statsHTML;
  }
  if (meta) {
    const tags = Monster.tagList(item);
    meta.innerHTML =
      `<span class="meta-short">模组：${esc(Monster.originLabel(item))}</span>` +
      `<span class="meta-short">分类：${esc(Monster.mainOf(item))}</span>` +
      (tags.length
        ? `<span class="meta-long">标签：${tags.map(t => `<span class="monster-chip">${esc(t)}</span>`).join("")}</span>`
        : "");
  }
  if (body) body.innerHTML = modalBodyHTML(item);

  Monster.bindContentTags(modal);
  modal.hidden = false;
  document.body.classList.add("monster-modal-open");
  fillMonsterVideos(item);
}

function closeMonsterModal() {
  videoProbeToken += 1;
  pauseMonsterVideos();
  const modal = Monster.$("monster-modal");
  if (modal) modal.hidden = true;
  document.body.classList.remove("monster-modal-open");
  activeMonster = null;
}

function bindModal() {
  const modal = Monster.$("monster-modal");
  const backdrop = Monster.$("monster-modal-backdrop");
  const closeBtn = Monster.$("monster-modal-close");
  if (backdrop) backdrop.addEventListener("click", closeMonsterModal);
  if (closeBtn) closeBtn.addEventListener("click", closeMonsterModal);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!modal || modal.hidden) return;
    closeMonsterModal();
  });
}

/* ---------- 深链 ?id= ---------- */

function openFromQuery() {
  const params = new URLSearchParams(location.search);
  const key = params.get("id");
  if (!key) return;
  const item = Monster.findByNameOrId(key);
  if (!item) return;
  // 展开所在 main，并滚到卡片
  const origin = Monster.originKeyOf(item);
  const mainKey = mainDomKey(origin, Monster.mainOf(item));
  openMains.add(mainKey);
  render();
  const card = [...document.querySelectorAll("[data-monster-id]")].find(el =>
    el.getAttribute("data-monster-id") === itemKeyOf(item)
  );
  if (card) {
    // scrollIntoView 在少数环境（老旧浏览器 / 某些内嵌 webview）里可能不存在，不能让它打断打开详情
    if (typeof card.scrollIntoView === "function") {
      try {
        card.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch (err) {
        /* 平滑滚动不支持时忽略，详情照常打开 */
      }
    }
    card.classList.add("is-flash");
    setTimeout(() => card.classList.remove("is-flash"), 1600);
  }
  openMonsterModal(item);
}

/* ---------- 启动 ---------- */

bindSearch();
bindFilterDrawer();
bindModal();

Monster.boot({
  onReady: () => {
    renderFilters();
    render();
    bindMainToggles();
    // 默认展开第一层 main，方便上手
    const first = document.querySelector("[data-main-toggle]");
    if (first && !openMains.size) first.click();
    openFromQuery();
  },
  onModsChange: () => {
    closeMonsterModal();
    selectedTags.clear();
    openMains.clear();
    renderFilters();
    render();
    bindMainToggles();
  }
});
