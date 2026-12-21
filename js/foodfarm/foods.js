let activeFood = null;
let activeForm = "raw";
let cookListCache = null;
let foodQuery = "";
let cookSearchQuery = "";

const FORM_LABEL = { raw: "生", cooked: "烤", dried: "晾" };
const FORM_PREFIX = { cooked: "烤", dried: "晾" };

function formVariant(food, key) {
  const c = food && food[key];
  if (!c || typeof c !== "object") return null;
  if (c.id || c.name || c.health != null || c.hunger != null || c.sanity != null) return c;
  return null;
}

function hasCooked(food) {
  return !!formVariant(food, "cooked");
}

function hasDried(food) {
  return !!formVariant(food, "dried");
}

/** 可切换形态：生 + 有字段的烤/晾。无烤无晾则只有生，不显示按钮 */
function availableForms(food) {
  const forms = ["raw"];
  if (hasCooked(food)) forms.push("cooked");
  if (hasDried(food)) forms.push("dried");
  return forms;
}

function formLabel(form) {
  return FORM_LABEL[form] || "生";
}

/** 卡片/弹窗当前展示：烤/晾叠在生上面，不带 seed */
function displayFood(raw, form) {
  if (!raw) return null;
  const mode = form === "cooked" || form === "dried" ? form : "raw";
  if (mode === "raw") return raw;
  const c = formVariant(raw, mode);
  if (!c) return raw;
  const prefix = FORM_PREFIX[mode] || "";
  const view = Object.assign({}, raw, c, {
    id: c.id != null && String(c.id).trim() ? String(c.id) : String(raw.id || "") + "_" + mode,
    name: c.name != null && String(c.name).trim() ? c.name : (prefix + (raw.name || raw.id || "")),
    origin: c.origin != null ? c.origin : raw.origin,
    // 烤/晾未写 effect / drops / degrees 时不继承生的
    effect: Object.prototype.hasOwnProperty.call(c, "effect") ? c.effect : "",
    drops: Object.prototype.hasOwnProperty.call(c, "drops") ? c.drops : [],
    seed: undefined,
    cooked: undefined,
    dried: undefined,
    _raw: raw,
    _form: mode
  });
  if (!Object.prototype.hasOwnProperty.call(c, "degrees")) delete view.degrees;
  return view;
}

function cardBodyHTML(view) {
  const name = Foodfarm.escapeHTML(view.name || view.id || "未命名");
  return (
    `<div class="food-card-name">${name}</div>` +
    (Foodfarm.foodTypeText(view)
      ? `<div class="food-card-type">${Foodfarm.foodTypeHTML(view)}</div>`
      : "") +
    `<div class="food-card-stats tag-text">${Foodfarm.foodCardStatsHTML(view)}</div>`
  );
}

function formSetBtn(key, label) {
  return (
    `<button type="button" class="food-roast-btn" data-form-set="${key}" aria-pressed="false" aria-label="${label}">` +
    label +
    `</button>`
  );
}

function formBtnHTML(food) {
  const cooked = hasCooked(food);
  const dried = hasDried(food);
  if (!cooked && !dried) {
    return `<span class="food-roast-btn is-none" title="不可烤不可晾" aria-label="不可烤不可晾">*</span>`;
  }
  return (
    `<div class="food-form-btns">` +
    (dried ? formSetBtn("dried", "晾") : "") +
    (cooked ? formSetBtn("cooked", "烤") : "") +
    `</div>`
  );
}

function foodCardHTML(food) {
  const id = Foodfarm.escapeHTML(food.id || "");
  return (
    `<div class="food-card" data-food-id="${id}" data-form="raw">` +
    formBtnHTML(food) +
    `<button type="button" class="food-card-main">${cardBodyHTML(food)}</button>` +
    `</div>`
  );
}

/**
 * 「其他原料」卡片：与普通食物卡同等大小，放在每个模组网格末尾。
 * 点开弹出该模组所有 hide:true 的原料列表。
 */
function otherMaterialsCardHTML(group) {
  const key = Foodfarm.escapeHTML(group.key == null ? "" : String(group.key));
  const count = group.items.length;
  return (
    `<div class="food-card is-other-materials" data-other-materials="${key}">` +
    `<button type="button" class="food-card-main">` +
    `<div class="food-card-name">其他原料</div>` +
    `<div class="food-card-type"><span class="muted">${count} 项</span></div>` +
    `<div class="other-materials-hint">点击查看列表</div>` +
    `</button>` +
    `</div>`
  );
}

/** 列表里每项末尾的烹饪度，与锅里一致 */
function degreesBriefHTML(item) {
  const html = Foodfarm.foodDegreesHTML(item);
  return `<span class="other-item-degrees tag-text">${html}</span>`;
}

function paintCardView(card, food, form) {
  const mode = availableForms(food).includes(form) ? form : "raw";
  const view = displayFood(food, mode);
  const main = card.querySelector(".food-card-main");
  card.dataset.form = mode;
  if (main) {
    main.innerHTML = cardBodyHTML(view);
    Foodfarm.bindContentTags(main);
  }
  card.querySelectorAll("[data-form-set]").forEach(btn => {
    const on = btn.getAttribute("data-form-set") === mode;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function catalogFoods() {
  const base = Foodfarm.foodItems().filter(item =>
    item && (item.id || item.name) && !item.hide && !item.plantOnly
  );
  const seen = new Set(base.map(item => String(item.id || "")));
  const seeds = [];
  Foodfarm.foodItems().forEach(item => {
    const seed = item && item.seed;
    if (!seed || typeof seed !== "object") return;
    const id = String(seed.id || "");
    if (!id || seen.has(id)) return;
    seen.add(id);
    seeds.push(Object.assign({ origin: item.origin, hide: false }, seed));
  });
  return base.concat(seeds);
}

/**
 * 其它原料：hide: true 的基础食物。
 * 排除 plantOnly（针刺旋花这类只留种植记录的）和没写 degrees 的（不入锅、无烹饪度可展示）。
 */
function otherMaterialFoods() {
  return Foodfarm.foodItems().filter(item => {
    if (!item || !(item.id || item.name)) return false;
    if (item.hide !== true) return false;
    if (item.plantOnly) return false;
    if (!Foodfarm.hasDegreesField(item)) return false;
    return true;
  });
}

/** 按模组分组，只保留有其它原料的模组 */
function groupOtherMaterials() {
  const list = otherMaterialFoods();
  const buckets = new Map();
  list.forEach(item => {
    const key = Foodfarm.originKeyOf(item);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  });
  // modList() 里取模组顺序（mod.tag 就是要的 key，modKey 未导出）
  const order = Foodfarm.modList().map(m => (m && m.tag != null ? String(m.tag) : ""));
  const out = [];
  const keys = [...order.filter(k => buckets.has(k)), ...[...buckets.keys()].filter(k => !order.includes(k))];
  keys.forEach(key => {
    out.push({
      key,
      label: Foodfarm.originLabel({ origin: key }),
      items: buckets.get(key).sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "zh"))
    });
  });
  return out;
}

function renderFoods() {
  const host = Foodfarm.$("food-body");
  if (!host) return;
  const all = catalogFoods();
  const otherGroups = groupOtherMaterials();
  if (!all.length && !otherGroups.length) {
    host.innerHTML = `<p class="panel-note">暂无食物数据。</p>`;
    Foodfarm.bindContentTags(host);
    return;
  }
  const q = String(foodQuery || "").trim().toLowerCase();
  // 搜索时「其他原料」卡片也参与匹配：模组名或任一原料名命中
  const otherGroupsShown = q
    ? otherGroups.filter(g =>
        g.items.some(i => `${i.name || ""} ${i.id || ""}`.toLowerCase().includes(q)) ||
        String(g.label).toLowerCase().includes(q)
      )
    : otherGroups;
  const items = q
    ? all.filter(item => `${item.name || ""} ${item.id || ""}`.toLowerCase().includes(q))
    : all;
  if (!items.length && !otherGroupsShown.length) {
    host.innerHTML = `<p class="panel-note">没有匹配的食物。</p>`;
    Foodfarm.bindContentTags(host);
    return;
  }

  // 按模组分组；某模组没有普通食物但有其他原料时也要出现在列表里
  const groups = Foodfarm.groupItemsByOrigin(items);
  const seenKeys = new Set(groups.map(g => g.key));
  otherGroupsShown.forEach(g => {
    if (seenKeys.has(g.key)) return;
    groups.push({ key: g.key, label: g.label, items: [] });
  });
  // 按 mod_config 顺序重排
  const order = Foodfarm.modList().map(m => (m && m.tag != null ? String(m.tag) : ""));
  groups.sort((a, b) => {
    const ia = order.indexOf(a.key); const ib = order.indexOf(b.key);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });

  const otherByKey = new Map(otherGroupsShown.map(g => [g.key, g]));
  host.innerHTML = Foodfarm.originSectionsHTML(groups, foodCardHTML, key => {
    const g = otherByKey.get(key);
    return g ? otherMaterialsCardHTML(g) : "";
  });
  Foodfarm.bindOriginSections(host);
  Foodfarm.bindContentTags(host);

  host.querySelectorAll(".food-card").forEach(card => {
    const id = card.getAttribute("data-food-id");
    const food = items.find(item => String(item.id) === id) || null;
    const main = card.querySelector(".food-card-main");
    if (main) {
      main.addEventListener("click", () => {
        openFoodModal(food, card.dataset.form || "raw");
      });
    }
    if (food) {
      card.querySelectorAll("[data-form-set]").forEach(btn => {
        btn.addEventListener("click", e => {
          e.preventDefault();
          e.stopPropagation();
          const key = btn.getAttribute("data-form-set");
          const cur = card.dataset.form || "raw";
          paintCardView(card, food, cur === key ? "raw" : key);
        });
      });
    }
  });

  // 「其他原料」卡片：点开列表
  host.querySelectorAll("[data-other-materials]").forEach(card => {
    const key = card.getAttribute("data-other-materials");
    const group = otherGroupsShown.find(g => String(g.key) === key);
    const main = card.querySelector(".food-card-main");
    if (main && group) {
      main.addEventListener("click", () => openOtherModal(group));
    }
  });
}

/**
 * 「其他原料」弹窗：列出该模组所有 hide:true 原料，末尾附烹饪度（与锅里一致）。
 * 点某一项看详情。
 */
function openOtherModal(group) {
  const modal = Foodfarm.$("other-modal");
  const listHost = Foodfarm.$("other-list");
  const title = Foodfarm.$("other-modal-title");
  if (!modal || !listHost) return;
  if (title) title.textContent = `${group.label} · 其他原料`;
  listHost.innerHTML = group.items.map(item => {
    const id = Foodfarm.escapeHTML(item.id || "");
    return (
      `<div class="other-item" data-other-id="${id}">` +
      `<button type="button" class="other-item-main">` +
      `<span class="other-item-name">${Foodfarm.escapeHTML(item.name || item.id || "")}</span>` +
      degreesBriefHTML(item) +
      `</button>` +
      `</div>`
    );
  }).join("");
  Foodfarm.bindContentTags(listHost);
  listHost.querySelectorAll(".other-item-main").forEach(btn => {
    const row = btn.closest("[data-other-id]");
    const id = row && row.getAttribute("data-other-id");
    const item = group.items.find(x => String(x.id) === id);
    if (!item) return;
    btn.addEventListener("click", () => {
      closeOtherModal();
      openFoodModal(item, "raw");
    });
  });
  modal.hidden = false;
  document.body.classList.add("food-modal-open");
}

function closeOtherModal() {
  const modal = Foodfarm.$("other-modal");
  if (modal) modal.hidden = true;
  if (!document.querySelector(".food-modal:not([hidden])")) {
    document.body.classList.remove("food-modal-open");
  }
}

function seedBriefHTML(food) {
  // 杂草等只挂通用 seeds id，弹窗再展一次「种子」没信息量；种植页仍用 resolveSeed
  if (!food || food.seed == null || food.seed === "") return "";
  if (typeof food.seed === "string") {
    const ref = String(food.seed).trim();
    if (!ref || ref === "seeds") return "";
  }
  const seed = Foodfarm.resolveSeed(food);
  if (!seed) return "";
  const seedId = String(seed.id || "").trim();
  if (seedId === "seeds") return "";
  const name = Foodfarm.escapeHTML(seed.name || seed.id || "");
  if (!name) return "";
  // 有种子时只一行：种子：xxx（三维/保质期看种子卡片本身）
  return `<div class="food-modal-seed-brief">种子：${name}</div>`;
}

function paintCookPanel(expanded) {
  const panel = Foodfarm.$("food-cook-panel");
  const toggle = Foodfarm.$("food-cook-toggle");
  const arrow = Foodfarm.$("food-cook-arrow");
  if (!panel || !toggle || !arrow) return;
  panel.hidden = !expanded;
  toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
  arrow.textContent = expanded ? "▾" : "▸";
  if (!expanded) return;

  const listHost = Foodfarm.$("food-cook-list");
  const search = Foodfarm.$("food-cook-search");
  if (listHost) listHost.innerHTML = `<p class="panel-note">加载中…</p>`;
  if (search) search.value = cookSearchQuery;

  requestAnimationFrame(() => {
    queueMicrotask(() => {
      if (!activeFood) return;
      const raw = activeFood._raw || activeFood;
      cookListCache = Foodfarm.dishesForFood(activeForm === "raw" ? raw : activeFood);
      renderCookList();
    });
  });
}

function renderCookList() {
  const listHost = Foodfarm.$("food-cook-list");
  if (!listHost) return;
  const q = String(cookSearchQuery || "").trim().toLowerCase();
  const all = Array.isArray(cookListCache) ? cookListCache : [];
  const list = q
    ? all.filter(dish => String(dish.name || dish.id || "").toLowerCase().includes(q))
    : all;
  if (!all.length) {
    listHost.innerHTML = `<p class="panel-note">暂无匹配料理。</p>`;
    return;
  }
  if (!list.length) {
    listHost.innerHTML = `<p class="panel-note">没有符合搜索的料理。</p>`;
    return;
  }
  listHost.innerHTML = `<ul class="food-cook-names">${list.map(dish => {
    const name = Foodfarm.escapeHTML(dish.name || dish.id || "未命名");
    return `<li>${name}</li>`;
  }).join("")}</ul>`;
}

function openFoodModal(food, form) {
  const modal = Foodfarm.$("food-modal");
  if (!modal || !food) return;
  const mode = availableForms(food).includes(form) ? form : "raw";
  const view = displayFood(food, mode);
  activeFood = view;
  activeForm = mode;
  cookListCache = null;
  cookSearchQuery = "";

  const title = Foodfarm.$("food-modal-title");
  const stats = Foodfarm.$("food-modal-stats");
  const meta = Foodfarm.$("food-modal-meta");
  const degrees = Foodfarm.$("food-modal-degrees");
  const seed = Foodfarm.$("food-modal-seed");

  if (title) title.textContent = view.name || view.id || "食物";
  if (stats) {
    // 三维全为 null（且非 -·- 占位）时不显示 <state>，直接看去 「其它数据」
    const allNull = !Foodfarm.hasStateFields(view) ||
      (view.health == null && view.hunger == null && view.sanity == null);
    stats.innerHTML = allNull ? "" : Foodfarm.foodStatesHTML(view);
    stats.hidden = allNull;
  }
  if (meta) {
    // 详情里去掉 <display> 包裹，内容照常接在「效果：」后面
    const fx = Foodfarm.effectHTML(view.effect, { stripDisplay: true });
    const drops = Foodfarm.dropsDisplay(view);
    const typeHtml = Foodfarm.foodTypeHTML(view);
    meta.innerHTML =
      `<span class="meta-short">归属：${Foodfarm.escapeHTML(Foodfarm.originLabel(view))}</span>` +
      // 没有 foodtype（不可直接食用）时这一步整行不写
      (typeHtml ? `<span class="meta-short">类型：${typeHtml}</span>` : "") +
      `<span class="meta-short">形态：${Foodfarm.escapeHTML(formLabel(mode))}</span>` +
      (Foodfarm.spoilLabel(view.spoilDays)
        ? `<span class="meta-short">保质期：<b>${Foodfarm.escapeHTML(Foodfarm.spoilLabel(view.spoilDays))}</b></span>`
        : "") +
      Foodfarm.sourceDetailHTML(view, true) +
      (fx ? `<div class="meta-long tag-text food-effect">效果：${fx}</div>` : "") +
      (drops != null ? `<span class="meta-long">掉落：${Foodfarm.effectHTML(drops)}</span>` : "");
  }
  if (degrees) degrees.innerHTML = Foodfarm.foodDegreesHTML(view);
  if (seed) seed.innerHTML = mode === "raw" ? seedBriefHTML(food) : "";

  Foodfarm.bindContentTags(modal);
  paintCookPanel(false);
  modal.hidden = false;
  document.body.classList.add("food-modal-open");
}

function closeFoodModal() {
  const modal = Foodfarm.$("food-modal");
  if (modal) modal.hidden = true;
  document.body.classList.remove("food-modal-open");
  activeFood = null;
  activeForm = "raw";
  cookListCache = null;
  cookSearchQuery = "";
}

function bindFoodModal() {
  const modal = Foodfarm.$("food-modal");
  const backdrop = Foodfarm.$("food-modal-backdrop");
  const closeBtn = Foodfarm.$("food-modal-close");
  const toggle = Foodfarm.$("food-cook-toggle");
  const search = Foodfarm.$("food-cook-search");

  if (backdrop) backdrop.addEventListener("click", closeFoodModal);
  if (closeBtn) closeBtn.addEventListener("click", closeFoodModal);

  // 其他原料弹窗
  const otherModal = Foodfarm.$("other-modal");
  const otherBackdrop = Foodfarm.$("other-modal-backdrop");
  const otherClose = Foodfarm.$("other-modal-close");
  if (otherBackdrop) otherBackdrop.addEventListener("click", closeOtherModal);
  if (otherClose) otherClose.addEventListener("click", closeOtherModal);

  if (toggle) {
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") === "true";
      paintCookPanel(!open);
    });
  }
  if (search) {
    search.addEventListener("input", () => {
      cookSearchQuery = search.value || "";
      renderCookList();
    });
  }
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if (!modal || modal.hidden) return;
    closeFoodModal();
  });
}

function drawerOpen(id) {
  const drawer = Foodfarm.$(id);
  return !!(drawer && drawer.classList.contains("is-open"));
}

function setDrawer(id, open) {
  const drawer = Foodfarm.$(id);
  if (!drawer) return;
  drawer.classList.toggle("is-open", !!open);
  const handle = drawer.querySelector(".side-drawer-handle");
  if (handle) handle.setAttribute("aria-expanded", open ? "true" : "false");
}

function bindFoodFilter() {
  const drawer = Foodfarm.$("food-filter-drawer");
  const handle = drawer && drawer.querySelector(".side-drawer-handle");
  if (handle) handle.addEventListener("click", () => setDrawer("food-filter-drawer", !drawerOpen("food-filter-drawer")));

  const input = Foodfarm.$("food-search");
  if (input && input.dataset.bound !== "1") {
    input.dataset.bound = "1";
    input.addEventListener("input", () => {
      foodQuery = input.value || "";
      renderFoods();
    });
  }
  const reset = Foodfarm.$("food-filter-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      foodQuery = "";
      if (input) input.value = "";
      renderFoods();
    });
  }
}

bindFoodFilter();
bindFoodModal();

Foodfarm.bootFoodfarm({
  onReady: renderFoods,
  onModsChange: () => {
    closeFoodModal();
    renderFoods();
  }
});
