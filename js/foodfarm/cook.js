const NARROW = window.matchMedia("(max-width: 720px)");
const REDUCE_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
const SNAIL_GROUP = "mushroom_snail_pot";
const SNAIL_WARN = "该物品非任何药剂原料，会直接制作出失败药剂。请使用万物书相关物品尝试";

const cook = {
  foods: [],
  allFoods: [],
  dishes: [],
  foodById: new Map(),
  dishById: new Map(),
  slots: [null, null, null, null],
  pickIndex: -1,
  ingSearch: "",
  ingOrigin: null,
  modFilterOpen: true,
  possibleSearch: "",
  pickSearch: "",
  calcWant: new Set(),
  gridWant: new Set(),
  healMin: 10,
  sanityMin: 10,
  gridHealMin: 10,
  gridSanityMin: 10,
  gridSearch: "",
  openDegrees: new Set(),
  exampleCache: new Map(),
  /** 满锅并列时当前查看的料理 id */
  resultFocusId: "",
  /** 当前锅：normal / warly / 模组锅 id。生产能力看该锅的 group */
  pot: "normal",
  /** 可能产生列表的渲染代数；新的一次计算或点配方入锅会丢弃过期结果 */
  possibleSeq: 0,
  possibleLoading: false,
  /** 已完成覆盖比对、可供搜索过滤的分批结果 */
  possibleReady: [],
  /** 本轮已经入场过的模组分栏，避免搜索重绘时重复拉伸 */
  possibleEntered: new Set(),
  transitioning: false
};

function plainMetric(value) {
  if (value == null || value === "") return "";
  return String(value).trim();
}

function cookTimeText(value) {
  const text = plainMetric(value);
  if (!text) return "";
  if (text === "待补充" || text === "【待确定】") return text;
  return text + " 秒";
}

const esc = text => Foodfarm.escapeHTML(text == null ? "" : String(text));

function dishKey(dish) {
  if (!dish) return "";
  if (dish.id != null && String(dish.id).trim()) return String(dish.id).trim();
  return String(dish.name || "").trim();
}

/** 当前锅类型下能出现的料理（普通锅排除大厨特色菜），用于举例与判定 */
function potDishes() {
  syncPotGroups();
  return CookCalc.dishesForPot(cook.dishes, cook.pot);
}

function foodKey(food) {
  if (!food) return "";
  if (food.id != null && String(food.id).trim()) return String(food.id).trim();
  return String(food.name || "").trim();
}

/** 原料 exclusive：标明可进对应独立埚；有 degrees 的仍可进普通烹饪埚 */
function foodExclusiveOf(food) {
  const src = food && food._base ? food._base : food;
  return String(src && src.exclusive != null ? src.exclusive : "").trim();
}

function currentPotGroup() {
  syncPotGroups();
  if (window.CookCalc && typeof CookCalc.cookGroupOf === "function") {
    return CookCalc.cookGroupOf(cook.pot);
  }
  return "pot";
}

function isPotionPot(pot) {
  const key = pot == null ? cook.pot : pot;
  if (window.CookCalc && typeof CookCalc.cookGroupOf === "function") {
    syncPotGroups();
    return CookCalc.cookGroupOf(key) === SNAIL_GROUP;
  }
  return String(key || "") === SNAIL_GROUP;
}

function isSnailPotion(dish) {
  return !!(dish && String(dish.exclusive || "").trim() === SNAIL_GROUP);
}

function dishTypeText(dish) {
  if (isSnailPotion(dish)) return "药剂";
  return Foodfarm.foodTypeText(dish);
}

function dishTypeHTML(dish) {
  if (isSnailPotion(dish)) return `<span class="food-type-chip">药剂</span>`;
  return Foodfarm.foodTypeHTML(dish);
}

function foodAllowedInPot(food, pot) {
  if (!food || food.plantOnly || food.noCook) return false;
  if (Foodfarm.hasDegreesField(food) || (food._base && Foodfarm.hasDegreesField(food._base))) return true;
  const exclusive = foodExclusiveOf(food);
  if (!exclusive) return false;
  syncPotGroups();
  return !!(window.CookCalc && CookCalc.cookGroupOf(pot) === exclusive);
}

function catalogCookFoods() {
  return Foodfarm.foodItems().filter(item =>
    item && (item.id || item.name) && !item.plantOnly && !item.noCook &&
    (Foodfarm.hasDegreesField(item) || foodExclusiveOf(item))
  );
}

function refreshPotFoods() {
  cook.foods = cook.allFoods.filter(item => foodAllowedInPot(item, cook.pot));
  cook.foodById.clear();
  cook.foods.forEach(f => cook.foodById.set(foodKey(f), f));
  if (window.CookCalc && CookCalc.useFoods) CookCalc.useFoods(cook.foods);
  cook.slots = cook.slots.map(s => {
    if (!s) return null;
    const base = cook.foodById.get(s.baseId || foodKey(s));
    if (!base) return null;
    return presentSlot(base, s.form);
  });
}

function rebuild() {
  cook.allFoods = catalogCookFoods();
  cook.dishes = Foodfarm.cookItems().filter(item => item && (item.id || item.name));
  cook.dishById.clear();
  cook.dishes.forEach(d => cook.dishById.set(dishKey(d), d));
  cook.exampleCache.clear();
  refreshPotFoods();
}

/* ---------- 中间图鉴 ---------- */

function dishCardHTML(dish) {
  return (
    `<button type="button" class="food-card" data-dish-id="${esc(dishKey(dish))}">` +
    `<div class="food-card-name">${esc(dish.name || dish.id)}</div>` +
    (dishTypeText(dish)
      ? `<div class="food-card-type">${dishTypeHTML(dish)}</div>`
      : "") +
    `<div class="food-card-stats tag-text">${Foodfarm.foodCardStatsHTML(dish)}</div>` +
    `</button>`
  );
}

function renderGrid() {
  const host = Foodfarm.$("cook-body");
  if (!host) return;
  if (!cook.dishes.length) {
    host.innerHTML = `<p class="empty-center">暂无料理数据。</p>`;
    return;
  }
  let list = CookCalc.filterWanted(cook.dishes, [...cook.gridWant], {
    healMin: cook.gridHealMin,
    sanityMin: cook.gridSanityMin
  });
  const q = String(cook.gridSearch || "").trim().toLowerCase();
  if (q) list = list.filter(d => `${d.name || ""} ${d.id || ""}`.toLowerCase().includes(q));
  if (!list.length) {
    host.innerHTML = `<p class="empty-center">条件太多了，无对应料理</p>`;
    return;
  }
  const groups = Foodfarm.groupItemsByOrigin(list);
  host.innerHTML = Foodfarm.originSectionsHTML(groups, dishCardHTML);
  Foodfarm.bindOriginSections(host);
  Foodfarm.bindContentTags(host);
}

function originDishLabel(dish) {
  const name = Foodfarm.originLabel(dish);
  return name === "原版" ? "原版料理" : `${name}料理`;
}

function isWarlyDish(dish) {
  return !!(dish && String(dish.exclusive || "").trim() === "warly");
}

function isNoPotDish(dish) {
  return !!(dish && dish.noPot === true);
}

function noPotTipHTML() {
  return `<p class="cook-warly-note">该料理不能通过烹饪锅合成</p>`;
}

function warlyTipHTML(withExtra) {
  let text = "大厨特色菜，需要使用便携烹饪锅烹饪";
  if (withExtra) text += "。普通烹饪锅只会做出其他料理";
  text += "，实际烹饪时间会由于锅属性减少20%";
  return `<p class="cook-warly-note">${esc(text)}</p>`;
}

function dishInfoHTML(dish, opts) {
  const skipWarlyTip = opts && opts.skipWarlyTip;
  const requireEntryHTML = r => {
    if (!r) return "";
    if (Array.isArray(r.or)) return r.or.map(requireEntryHTML).filter(Boolean).join(" 或 ");
    const key = Foodfarm.normalizeDegreeKey ? Foodfarm.normalizeDegreeKey(r.degree) : r.degree;
    const name = Foodfarm.degreeLabel ? Foodfarm.degreeLabel(key) : key;
    const tag = esc(key || r.degree);
    const labeled = `<${tag}>${esc(name)}</${tag}>`;
    const op = String(r.op || ">=");
    if (op === "<=") return `0 &lt; ${labeled} ≤ <b>${esc(r.value)}</b>`;
    if (op === "<") return `0 &lt; ${labeled} &lt; <b>${esc(r.value)}</b>`;
    return `${labeled} ${esc(op)} <b>${esc(r.value)}</b>`;
  };
  const req = (dish.requires || []).map(requireEntryHTML).filter(Boolean).join("；");
  const preferOrigin = dish.origin != null ? dish.origin : "";
  const must = (dish.must || []).map(entry => mustEntryHTML(entry, preferOrigin)).join("；");
  const rawAmong = (Array.isArray(dish.atLeastOneRaw) ? dish.atLeastOneRaw : [])
    .map(name => String(name == null ? "" : name).trim())
    .filter(Boolean)
    .map(name => Foodfarm.mustNameLabel(name, preferOrigin) || name);
  const rawNote = rawAmong.length
    ? `（${rawAmong.map(n => esc(n)).join("、")}至少有一个为生，不能都烤）`
    : "";
  const limit = (dish.limit || []).map(l => {
    if (typeof l === "string") return esc(l);
    if (l.degree) {
      const key = Foodfarm.normalizeDegreeKey ? Foodfarm.normalizeDegreeKey(l.degree) : l.degree;
      const tag = esc(key || l.degree);
      return `<${tag}>${esc(Foodfarm.degreeLabel(key))}</${tag}>`;
    }
    return esc(l.name || l.id || "");
  }).join("；");
  return [
    `<p>${esc(originDishLabel(dish))}</p>`,
    Foodfarm.sourceDetailHTML(dish),
    isNoPotDish(dish) ? noPotTipHTML() : "",
    !skipWarlyTip && isWarlyDish(dish) ? warlyTipHTML(false) : "",
    (() => {
      // 蜗牛埚药剂在类型位置写「药剂」；没有 foodtype 时整行不写
      const typeHtml = dishTypeHTML(dish);
      return typeHtml ? `<p>类型：${typeHtml}</p>` : "";
    })(),
    plainMetric(dish.priority) ? `<p>优先级：<b>${esc(plainMetric(dish.priority))}</b></p>` : "",
    cookTimeText(dish.cookSeconds) ? `<p>烹饪：<b>${esc(cookTimeText(dish.cookSeconds))}</b></p>` : "",
    (() => {
      const n = Number(dish.number);
      if (!Number.isFinite(n) || n === 1) return "";
      return `<p>产出：<b>${esc(n)}</b> 个</p>`;
    })(),
    Foodfarm.spoilLabel(dish.spoilDays) ? `<p>保鲜：<b>${esc(Foodfarm.spoilLabel(dish.spoilDays))}</b></p>` : "",
    req ? `<p>度要求：${req}</p>` : "",
    must || rawNote ? `<p>必用：${must || ""}${rawNote}</p>` : "",
    limit ? `<p>限制：${limit}</p>` : "",
    (() => {
      // 详情里去掉 <display> 包裹，内容照常接在「效果：」后面
      const fx = Foodfarm.effectHTML(dish.effect, { stripDisplay: true });
      return fx ? `<div class="tag-text dish-effect">效果：${fx}</div>` : "";
    })()
  ].join("");
}

function mustEntryHTML(entry, preferOrigin) {
  if (entry == null) return "";
  if (typeof entry === "string") return esc(Foodfarm.mustNameLabel(entry, preferOrigin) || entry);
  if (Array.isArray(entry.or)) {
    return entry.or.map(part => mustEntryHTML(part, preferOrigin)).filter(Boolean).join(" 或 ");
  }
  const rawName = entry.name != null && String(entry.name).trim()
    ? String(entry.name).trim()
    : (entry.id != null ? String(entry.id).trim() : "");
  const name = esc(Foodfarm.mustNameLabel(rawName, preferOrigin) || rawName);
  const shown = entry.real != null ? entry.real : entry.value;
  if (shown == null) return name;
  return `${name} ${esc(entry.op || ">=")} <b>${esc(shown)}</b>`;
}

function examplePotOf(dish) {
  const exclusive = String(dish && dish.exclusive || "").trim();
  if (exclusive && exclusive !== "warly") return exclusive;
  return cook.pot;
}

function exampleFoodsOf(dish) {
  const pot = examplePotOf(dish);
  return cook.allFoods.filter(item => foodAllowedInPot(item, pot));
}

function exampleDishesOf(dish) {
  syncPotGroups();
  return CookCalc.dishesForPot(cook.dishes, examplePotOf(dish));
}

function ensureExamples(dish) {
  const id = dishKey(dish);
  if (!cook.exampleCache.has(id)) {
    cook.exampleCache.set(id, CookCalc.exampleRecipes(dish, exampleFoodsOf(dish), exampleDishesOf(dish), {
      pot: examplePotOf(dish)
    }));
  }
  return cook.exampleCache.get(id);
}

function exampleRecipeKey(rec) {
  return (rec && rec.slots || []).map(slot => slot.id || slot.name).slice().sort().join("\0");
}

function dishExamplesMarkup(dish, withNote) {
  if (isNoPotDish(dish)) return "";
  const id = dishKey(dish);
  const examples = ensureExamples(dish);
  const recipeLines = (examples.recipes || []).map(rec => {
    const names = (rec.names || []).map(n => esc(n)).join(" + ");
    const mark = rec.ok ? "" : ` <span class="muted">（${esc(rec.message || "未校验通过")}）</span>`;
    return `<li>${names}${mark}</li>`;
  }).join("");
  const showNote = withNote || (examples.note && examples.note.indexOf("没有其他") === 0);
  return (
    `<div class="food-modal-label">可实现举例</div>` +
    (showNote ? `<p class="muted">${esc(examples.note || "")}</p>` : "") +
    (recipeLines ? `<ul class="dish-recipe-list">${recipeLines}</ul>` : `<p class="muted">暂无示例</p>`) +
    `<button type="button" class="cook-example-reroll" data-reroll-examples="${esc(id)}">随机生成其他</button>`
  );
}

function refreshExampleBlocks(id) {
  const dish = cook.dishById.get(id);
  if (!dish) return;
  document.querySelectorAll("[data-dish-examples]").forEach(el => {
    if (el.getAttribute("data-dish-examples") !== id) return;
    el.innerHTML = dishExamplesMarkup(dish, el.getAttribute("data-example-note") === "1");
    Foodfarm.bindContentTags(el);
  });
}

function rerollExamples(id) {
  const dish = cook.dishById.get(id);
  if (!dish || !window.CookCalc) return;
  const current = ensureExamples(dish);
  const exclude = {};
  (current.recipes || []).forEach(rec => {
    const key = exampleRecipeKey(rec);
    if (key) exclude[key] = true;
  });
  const next = CookCalc.exampleRecipes(dish, exampleFoodsOf(dish), exampleDishesOf(dish), {
    exclude,
    want: 2,
    pot: examplePotOf(dish)
  });
  if (next.fresh) cook.exampleCache.set(id, next);
  else cook.exampleCache.set(id, { recipes: current.recipes || [], note: "没有其他可行配方" });
  refreshExampleBlocks(id);
}

function dishDescHTML(dish) {
  const id = esc(dishKey(dish));
  const examples = dishExamplesMarkup(dish, true);
  return dishInfoHTML(dish) + (examples
    ? `<div class="dish-recipes" data-dish-examples="${id}" data-example-note="1">${examples}</div>`
    : "");
}

function dishFullHTML(dish, opts) {
  return (
    `<article class="cook-dish">` +
    `<div class="cook-dish-head">` +
    `<div class="cook-dish-name">${esc(dish.name || dish.id)}</div>` +
    `<div class="food-card-stats tag-text">${Foodfarm.foodCardStatsHTML(dish)}</div>` +
    `</div>` +
    `<div class="cook-dish-scroll tag-text">${dishInfoHTML(dish, opts)}</div>` +
    (isNoPotDish(dish)
      ? ""
      : `<div class="cook-dish-examples tag-text" data-dish-examples="${esc(dishKey(dish))}">${dishExamplesMarkup(dish, false)}</div>`) +
    `</article>`
  );
}

function openDishModal(dish) {
  if (!dish) return;
  Foodfarm.$("dish-modal-title").textContent = dish.name || dish.id || "料理";
  Foodfarm.$("dish-modal-stats").innerHTML = Foodfarm.foodStatesHTML(dish);
  const desc = Foodfarm.$("dish-modal-desc");
  desc.innerHTML = dishDescHTML(dish);
  Foodfarm.bindContentTags(desc);
  openModal("dish-modal");
}

/* ---------- 抽屉 ---------- */

function setDrawer(id, open) {
  const drawer = Foodfarm.$(id);
  if (!drawer) return;
  drawer.classList.toggle("is-open", !!open);
  const handle = drawer.querySelector(".side-drawer-handle");
  if (handle) handle.setAttribute("aria-expanded", open ? "true" : "false");
  if (id === "cook-calc-drawer") syncPotPanel();
}

function syncPotPanel() {
  const panel = Foodfarm.$("cook-pot-panel");
  if (!panel) return;
  panel.hidden = NARROW.matches || !drawerOpen("cook-calc-drawer");
}

function drawerOpen(id) {
  const drawer = Foodfarm.$(id);
  return !!(drawer && drawer.classList.contains("is-open"));
}

function syncLayout() {
  const desk = Foodfarm.$("cook-calc-desktop");
  const mob = Foodfarm.$("cook-calc-mobile");
  if (desk) desk.hidden = NARROW.matches;
  if (mob) mob.hidden = !NARROW.matches;
  syncPotPanel();
  renderSlots();
  renderIngList();
  renderWantChecks();
  renderCookState();
}

/* ---------- 筛选条件 ---------- */

const WANT_MUTEX = {
  heal: "healthDown",
  healthDown: "heal",
  sanityUp: "sanityDown",
  sanityDown: "sanityUp"
};

function wantChecksHTML(prefix) {
  return Object.values(CookCalc.WANT).map(w =>
    `<label class="mod-check"><input type="checkbox" data-want="${w.key}" data-scope="${prefix}"><span>${esc(w.name)}</span></label>`
  ).join("");
}

function renderWantChecks() {
  [
    ["cook-want-checks", "calc"],
    ["grid-want-checks", "grid"]
  ].forEach(([id, scope]) => {
    const host = Foodfarm.$(id);
    if (!host) return;
    if (!host.dataset.ready) {
      host.innerHTML = wantChecksHTML(scope);
      host.dataset.ready = "1";
    }
    const set = scope === "grid" ? cook.gridWant : cook.calcWant;
    host.querySelectorAll("input[data-want]").forEach(input => {
      input.checked = set.has(input.dataset.want);
    });
  });
}

function bindWantChecks() {
  document.addEventListener("change", e => {
    const input = e.target.closest("input[data-want]");
    if (!input) return;
    const set = input.dataset.scope === "grid" ? cook.gridWant : cook.calcWant;
    const key = input.dataset.want;
    if (input.checked) {
      const opposite = WANT_MUTEX[key];
      if (opposite) {
        set.delete(opposite);
        const host = input.closest(".filter-checks");
        const other = host && host.querySelector(`input[data-want="${opposite}"]`);
        if (other) other.checked = false;
      }
      set.add(key);
    } else {
      set.delete(key);
    }
    if (input.dataset.scope === "grid") renderGrid();
    else if (cook.possibleLoading) refreshPossibleSearch();
    else paintPossibleReady(Foodfarm.$("possible-list"), false);
  });

  const bindNum = (id, key, scope) => {
    const el = Foodfarm.$(id);
    if (!el) return;
    el.addEventListener("change", () => {
      const n = Number(el.value);
      cook[key] = Number.isFinite(n) ? n : 10;
      if (scope === "grid") renderGrid();
      else if (cook.possibleLoading) refreshPossibleSearch();
      else paintPossibleReady(Foodfarm.$("possible-list"), false);
    });
  };
  bindNum("cook-heal-min", "healMin", "calc");
  bindNum("cook-sanity-min", "sanityMin", "calc");
  bindNum("grid-heal-min", "gridHealMin", "grid");
  bindNum("grid-sanity-min", "gridSanityMin", "grid");

  const search = Foodfarm.$("grid-dish-search");
  if (search) {
    search.addEventListener("input", () => {
      cook.gridSearch = search.value || "";
      renderGrid();
    });
  }

  const reset = Foodfarm.$("cook-filter-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      cook.gridWant.clear();
      cook.gridSearch = "";
      cook.gridHealMin = 10;
      cook.gridSanityMin = 10;
      const h = Foodfarm.$("grid-heal-min");
      const s = Foodfarm.$("grid-sanity-min");
      const q = Foodfarm.$("grid-dish-search");
      if (h) h.value = "10";
      if (s) s.value = "10";
      if (q) q.value = "";
      renderWantChecks();
      renderGrid();
    });
  }
}

/* ---------- 锅槽 ---------- */

function baseOfSlot(item) {
  if (!item) return null;
  if (item._base) return item._base;
  return cook.foodById.get(item.baseId || foodKey(item)) || null;
}

function presentSlot(base, form) {
  if (!base) return null;
  const mode = form === "cooked" || form === "dried" ? form : "raw";
  const variant = mode === "raw" ? null : base[mode];
  if (!variant || typeof variant !== "object") return base;
  const id = variant.id != null && String(variant.id).trim() ? String(variant.id).trim() : foodKey(base) + "_" + mode;
  const name = variant.name != null && String(variant.name).trim() ? variant.name : base.name;
  return {
    id,
    name,
    health: variant.health != null ? variant.health : base.health,
    hunger: variant.hunger != null ? variant.hunger : base.hunger,
    sanity: variant.sanity != null ? variant.sanity : base.sanity,
    spoilDays: variant.spoilDays != null ? variant.spoilDays : base.spoilDays,
    degrees: variant.degrees || base.degrees || {},
    foodtype: variant.foodtype || base.foodtype || "",
    origin: base.origin || "",
    exclusive: foodExclusiveOf(base),
    form: mode,
    baseId: foodKey(base),
    _base: base
  };
}

function slotFormHTML(i, item) {
  const base = baseOfSlot(item);
  if (!base) return "";
  const cooked = base.cooked && typeof base.cooked === "object";
  const dried = base.dried && typeof base.dried === "object";
  if (!cooked && !dried) return "";
  const form = item.form || "raw";
  const btn = (key, label) => {
    const on = form === key ? " is-on" : "";
    return `<span class="cook-slot-form${on}" data-slot-form="${key}" data-slot="${i}" role="button" aria-label="${label}">${label}</span>`;
  };
  return `<span class="cook-slot-forms">` + (dried ? btn("dried", "晾") : "") + (cooked ? btn("cooked", "烤") : "") + `</span>`;
}

function slotHTML(i, item, mobile) {
  const filled = !!item;
  const name = filled ? esc(item.name || item.id) : (mobile ? `格 ${i + 1}` : `${i + 1}`);
  const extra = filled && !mobile ? slotExtraHTML(item) : "";
  const forms = filled ? slotFormHTML(i, item) : "";
  return (
    `<button type="button" class="cook-slot${filled ? " is-filled" : ""}${forms ? " has-forms" : ""}" data-slot="${i}">` +
    forms +
    `<span class="cook-slot-name">${name}</span>` +
    extra +
    (filled ? `<span class="cook-slot-clear" data-clear="${i}" title="清空">×</span>` : "") +
    `</button>`
  );
}

function slotExtraHTML(item) {
  const degrees = Foodfarm.foodDegreesHTML(item);
  const spoilText = Foodfarm.spoilLabel(item.spoilDays);
  const spoil = spoilText
    ? `<span class="cook-slot-meta cook-slot-spoil">保鲜 <b>${esc(spoilText)}</b></span>`
    : "";
  return `<span class="cook-slot-meta cook-slot-degrees">${degrees}</span>${spoil}`;
}

function renderSlots() {
  const html = cook.slots.map((item, i) => slotHTML(i, item, false)).join("");
  const htmlM = cook.slots.map((item, i) => slotHTML(i, item, true)).join("");
  const a = Foodfarm.$("cook-slots");
  const b = Foodfarm.$("cook-slots-m");
  if (a) {
    a.innerHTML = html;
    Foodfarm.bindContentTags(a);
  }
  if (b) b.innerHTML = htmlM;
}

function firstEmptySlot() {
  const i = cook.slots.findIndex(s => !s);
  return i < 0 ? -1 : i;
}

function toggleSlotForm(index, form) {
  const item = cook.slots[index];
  const base = baseOfSlot(item);
  if (!base || !base[form] || typeof base[form] !== "object") return;
  const current = item.form || "raw";
  setSlot(index, presentSlot(base, current === form ? "raw" : form));
}

function setSlot(index, food) {
  if (index < 0 || index > 3) return;
  cook.slots[index] = food || null;
  renderSlots();
  renderIngList();
  renderCookState();
}

function clearSlots() {
  cook.slots = [null, null, null, null];
  renderSlots();
  renderIngList();
  renderCookState();
}

function potionSlotWarn() {
  if (!isPotionPot()) return "";
  const group = currentPotGroup();
  const bad = cook.slots.some(s => s && foodExclusiveOf(s) !== group);
  return bad ? SNAIL_WARN : "";
}

function addIngredient(food) {
  if (!food) return;
  const i = firstEmptySlot();
  if (i < 0) return;
  setSlot(i, food);
}

/* ---------- 左侧食材列表（桌面） ---------- */

function degreeGroups(list) {
  const order = (window.CookCalc && CookCalc.DEGREE_KEYS) || [];
  const buckets = new Map();
  const none = [];
  list.forEach(food => {
    const map = Foodfarm.foodDegreeMap(food);
    const keys = Object.keys(map).filter(key => map[key] > 0);
    if (!keys.length) {
      none.push(food);
      return;
    }
    keys.forEach(key => {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push({ food, value: map[key] });
    });
  });
  const keys = order.filter(key => buckets.has(key));
  buckets.forEach((_, key) => {
    if (keys.indexOf(key) < 0) keys.push(key);
  });
  return { keys, buckets, none };
}

function degreeSectionHTML(key, labelHTML, count, open, body) {
  return (
    `<section class="ing-degree">` +
    `<button type="button" class="ing-degree-toggle" data-degree-toggle="${esc(key)}" aria-expanded="${open ? "true" : "false"}">` +
    `<span class="ing-degree-arrow">${open ? "▾" : "▸"}</span>` +
    `<span class="ing-degree-name tag-text">${labelHTML}</span>` +
    `<span class="ing-degree-count">${count}</span>` +
    `</button>` +
    `<div class="ing-degree-body"${open ? "" : " hidden"}>${body}</div>` +
    `</section>`
  );
}

function degreeLabelHTML(key) {
  const label = esc(Foodfarm.degreeLabel(key));
  const known = Foodfarm.FOOD_DEGREES && Foodfarm.FOOD_DEGREES[key];
  return known ? `<${key}>${label}</${key}>` : label;
}

function ingGroupsHTML(list, query, itemHTML) {
  const groups = degreeGroups(list);
  const parts = groups.keys.map(key => {
    const items = groups.buckets.get(key);
    const open = cook.openDegrees.has(key) || !!query;
    return degreeSectionHTML(key, degreeLabelHTML(key), items.length, open, items.map(itemHTML).join(""));
  });
  if (groups.none.length) {
    const open = cook.openDegrees.has("none") || !!query;
    parts.push(degreeSectionHTML(
      "none",
      "无烹饪度",
      groups.none.length,
      open,
      groups.none.map(food => itemHTML({ food, value: null })).join("")
    ));
  }
  return parts.join("");
}

function foodMatchesPicker(food, query) {
  if (cook.ingOrigin != null && Foodfarm.originKeyOf(food) !== cook.ingOrigin) return false;
  if (!query) return true;
  return `${food.name || ""} ${food.id || ""}`.toLowerCase().includes(query);
}

function renderModFilter() {
  const used = new Set(cook.foods.map(f => Foodfarm.originKeyOf(f)));
  const chips = [{ key: null, token: "__all__", label: "全部" }];
  const seen = new Set();
  Foodfarm.modList().forEach(mod => {
    const key = mod && mod.tag != null ? String(mod.tag) : "";
    if (seen.has(key) || !used.has(key)) return;
    seen.add(key);
    chips.push({ key, token: key, label: Foodfarm.originLabel({ origin: key }) });
  });
  used.forEach(key => {
    if (seen.has(key)) return;
    seen.add(key);
    chips.push({ key, token: key, label: Foodfarm.originLabel({ origin: key }) });
  });
  if (cook.ingOrigin != null && !used.has(cook.ingOrigin)) cook.ingOrigin = null;
  const bodyHTML = chips.map(item => {
    const on = (item.key == null ? cook.ingOrigin == null : cook.ingOrigin === item.key) ? " is-on" : "";
    return `<button type="button" class="cook-mod-filter-chip${on}" data-ing-origin="${esc(item.token)}">${esc(item.label)}</button>`;
  }).join("");
  [
    ["cook-mod-filter", "cook-mod-filter-toggle", "cook-mod-filter-body"],
    ["pick-mod-filter", "pick-mod-filter-toggle", "pick-mod-filter-body"]
  ].forEach(([wrapId, toggleId, bodyId]) => {
    const wrap = Foodfarm.$(wrapId);
    const toggle = Foodfarm.$(toggleId);
    const body = Foodfarm.$(bodyId);
    if (wrap) wrap.classList.toggle("is-collapsed", !cook.modFilterOpen);
    if (toggle) toggle.setAttribute("aria-expanded", cook.modFilterOpen ? "true" : "false");
    if (body) {
      body.hidden = !cook.modFilterOpen;
      body.innerHTML = bodyHTML;
    }
  });
}

function renderIngList() {
  const host = Foodfarm.$("cook-ing-list");
  renderModFilter();
  if (!host || NARROW.matches) return;
  const q = cook.ingSearch.trim().toLowerCase();
  const list = cook.foods.filter(f => foodMatchesPicker(f, q));
  const full = firstEmptySlot() < 0;
  host.innerHTML = list.length
    ? ingGroupsHTML(list, q, item => {
      const food = item.food;
      const id = foodKey(food);
      const on = cook.slots.some(s => s && (s.baseId || foodKey(s)) === id) ? " is-on" : "";
      const val = item.value != null ? ` <b>${esc(item.value)}</b>` : "";
      return `<button type="button" class="calc-seed${on}" data-food-id="${esc(id)}"${full ? " disabled" : ""}>${esc(food.name || food.id)}${val}</button>`;
    })
    : `<p class="muted">没有匹配的食物</p>`;
  Foodfarm.bindContentTags(host);
}

/* ---------- 度 / 结果 ---------- */

function degreesHTML(agg) {
  const warn = potionSlotWarn();
  if (isPotionPot()) {
    return warn ? `<span class="cook-potion-warn">${esc(warn)}</span>` : "";
  }
  const keys = Object.keys(agg.degrees || {});
  if (!keys.length) return `<span class="muted">暂无烹饪度</span>`;
  return keys.map(key => {
    const label = Foodfarm.degreeLabel(key);
    return `<span class="degree-chip"><b>${esc(agg.degrees[key])}</b> <${key}>${esc(label)}</${key}></span>`;
  }).join("");
}

function chancePercent(chance) {
  const n = Number(chance);
  if (!Number.isFinite(n) || n <= 0) return "0%";
  const pct = Math.round(n * 1000) / 10;
  return (Number.isInteger(pct) ? String(pct) : pct.toFixed(1)) + "%";
}

/** 满 4 格：直接展示详情；同优先级并列时用「概率+名称」标签切换 */
function filledResultHTML(state) {
  if (!state || !state.aggregate || !state.aggregate.filled) {
    return `<div class="cook-result-empty">放入 4 格食材</div>`;
  }
  const chances = Array.isArray(state.chances) && state.chances.length
    ? state.chances.slice()
    : (state.candidates || []).map(d => ({ dish: d, chance: 1 / Math.max(1, (state.candidates || []).length) }));
  chances.sort((a, b) => {
    const pa = Number(b.dish && b.dish.priority) - Number(a.dish && a.dish.priority);
    if (pa) return pa;
    return (b.chance || 0) - (a.chance || 0);
  });
  if (!chances.length) {
    if (state.result) {
      const tip = isWarlyDish(state.result) ? warlyTipHTML(false) : "";
      return tip + dishFullHTML(state.result, { skipWarlyTip: isWarlyDish(state.result) });
    }
    return `<div class="cook-result-empty">暂无结果</div>`;
  }

  const ids = chances.map(c => dishKey(c.dish));
  if (!cook.resultFocusId || !ids.includes(cook.resultFocusId)) {
    cook.resultFocusId = ids[0];
  }
  const focus = chances.find(c => dishKey(c.dish) === cook.resultFocusId) || chances[0];
  const hasWarly = chances.some(c => isWarlyDish(c.dish));
  const matching = Array.isArray(state.matching) && state.matching.length
    ? state.matching
    : chances.map(c => c.dish);
  const hasOther = matching.some(d => d && !isWarlyDish(d));
  const tip = hasWarly ? warlyTipHTML(hasOther) : "";
  const tabs = chances.length > 1
    ? `<div class="cook-result-tabs">${chances.map(c => {
        const id = dishKey(c.dish);
        const on = id === cook.resultFocusId ? " is-on" : "";
        const label = `${chancePercent(c.chance)} ${c.dish.name || c.dish.id || ""}`;
        return `<button type="button" class="cook-result-tab${on}" data-result-tab="${esc(id)}">${esc(label)}</button>`;
      }).join("")}</div>`
    : "";

  return tip + tabs + dishFullHTML(focus.dish, { skipWarlyTip: hasWarly });
}

function resultHTML(state) {
  if (!state) return `<div class="cook-result-empty">放入 4 格食材</div>`;
  if (!state.aggregate.filled) {
    return `<div class="cook-result-empty">已放 ${state.aggregate.count} / 4</div>`;
  }
  return filledResultHTML(state);
}

/** 手机料理栏：未满 4 格时按名称列出可能产生的料理；满格后直接展示详情 */
function mobileResultHTML(state) {
  const filled = cook.slots.filter(Boolean);
  if (filled.length >= 4) return filledResultHTML(state);

  syncPotGroups();
  let list = CookCalc.previewPossible(filled, cook.dishes, cook.pot).dishes || [];
  const count = filled.length;
  const noun = isPotionPot() ? "药剂" : "料理";
  const head = count
    ? `<div class="cook-preview-label">已放 ${count} / 4 · 可能产生 ${list.length} ${isPotionPot() ? "剂" : "道"}</div>`
    : `<div class="cook-preview-label">可能产生的${noun}（点名称查看）</div>`;
  if (!list.length) {
    return head + `<div class="cook-result-empty">暂无可能${noun}</div>`;
  }
  return (
    head +
    `<div class="cook-preview-list">${list.map(d =>
      `<button type="button" class="cook-preview-name" data-dish-id="${esc(dishKey(d))}">${esc(d.name || d.id)}</button>`
    ).join("")}</div>`
  );
}

function renderCookState() {
  syncPotGroups();
  const filled = cook.slots.filter(Boolean);
  const state = filled.length
    ? (filled.length >= 4
      ? CookCalc.cook(filled, cook.dishes, cook.pot)
      : { aggregate: CookCalc.aggregate(filled), wetGoop: false, result: null, candidates: [], ok: false })
    : null;

  const deg = isPotionPot()
    ? degreesHTML(state && state.aggregate)
    : (state ? degreesHTML(state.aggregate) : `<span class="muted">暂无烹饪度</span>`);
  ["cook-degrees", "cook-degrees-m"].forEach(id => {
    const el = Foodfarm.$(id);
    if (!el) return;
    el.hidden = isPotionPot() && !deg;
    el.innerHTML = deg;
    Foodfarm.bindContentTags(el);
  });

  if (filled.length < 4) cook.resultFocusId = "";
  const ready = state && filled.length >= 4
    ? state
    : (state ? { aggregate: state.aggregate, wetGoop: false, result: null, candidates: [], chances: [], ok: false } : null);
  const desktop = Foodfarm.$("cook-result");
  const mobile = Foodfarm.$("cook-result-m");
  if (desktop) {
    desktop.innerHTML = resultHTML(ready);
    Foodfarm.bindContentTags(desktop);
  }
  if (mobile) {
    mobile.innerHTML = mobileResultHTML(ready);
    Foodfarm.bindContentTags(mobile);
  }
}

/* ---------- 可能产生 ---------- */

function openPossibleModal() {
  cook.possibleSearch = "";
  const search = Foodfarm.$("possible-search");
  if (search) search.value = "";
  const title = Foodfarm.$("possible-modal-title");
  if (title) title.textContent = isPotionPot() ? "可能产生的药剂" : "可能产生的食物";
  renderPossibleList();
  openModal("possible-modal");
}

function possibleItemHTML(dish) {
  return (
    `<button type="button" class="cook-possible-item" data-dish-id="${esc(dishKey(dish))}">` +
    `<span class="cook-possible-name">${esc(dish.name || dish.id)}</span>` +
    `<span class="cook-possible-pri">优先级 ${esc(plainMetric(dish.priority) || "0")}</span>` +
    `</button>`
  );
}

/** 按模组配置顺序分组，组内保持预览给出的优先级顺序 */
function groupPossibleByOrigin(list) {
  const buckets = new Map();
  (Array.isArray(list) ? list : []).forEach(dish => {
    const key = Foodfarm.originKeyOf(dish);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(dish);
  });
  const ordered = [];
  const seen = new Set();
  Foodfarm.modList().forEach(mod => {
    const key = mod && mod.tag != null ? String(mod.tag) : "";
    if (!buckets.has(key)) return;
    seen.add(key);
    ordered.push({
      key,
      label: Foodfarm.originLabel({ origin: key }),
      items: buckets.get(key).slice().sort((a, b) => CookCalc.priorityOf(b) - CookCalc.priorityOf(a))
    });
  });
  [...buckets.keys()]
    .filter(key => !seen.has(key))
    .sort((a, b) => a.localeCompare(b, "zh"))
    .forEach(key => {
      ordered.push({
        key,
        label: Foodfarm.originLabel({ origin: key }),
        items: buckets.get(key).slice().sort((a, b) => CookCalc.priorityOf(b) - CookCalc.priorityOf(a))
      });
    });
  return ordered;
}

function possibleSectionHTML(group, enter) {
  const collapsed = Foodfarm.isOriginCollapsed(group.key);
  const key = esc(group.key == null ? "" : String(group.key));
  const title = esc(group.label || "未分类");
  const count = Array.isArray(group.items) ? group.items.length : 0;
  return (
    `<section class="origin-section${enter ? " is-enter" : ""}${collapsed ? " is-collapsed" : ""}" data-origin="${key}">` +
    `<button type="button" class="origin-section-toggle" data-origin-toggle="${key}" aria-expanded="${collapsed ? "false" : "true"}">` +
    `<span class="origin-section-arrow" aria-hidden="true">${collapsed ? "▸" : "▾"}</span>` +
    `<span class="origin-section-title">${title}</span>` +
    `<span class="origin-section-count">${count}</span>` +
    `</button>` +
    `<div class="origin-section-body"${collapsed ? " hidden" : ""}>` +
    `<div class="cook-possible-group">${(group.items || []).map(possibleItemHTML).join("")}</div>` +
    `</div>` +
    `</section>`
  );
}

function possibleSectionsHTML(groups) {
  return `<div class="origin-sections">` + groups.map(group => {
    const key = group.key == null ? "" : String(group.key);
    const enter = !cook.possibleEntered.has(key);
    if (enter) cook.possibleEntered.add(key);
    return possibleSectionHTML(group, enter);
  }).join("") + `</div>`;
}

function possibleQuery() {
  return String(cook.possibleSearch || "").trim().toLowerCase();
}

function filterPossibleView(list) {
  let next = CookCalc.filterWanted(list, [...cook.calcWant], {
    healMin: cook.healMin,
    sanityMin: cook.sanityMin
  });
  const q = possibleQuery();
  if (q) next = next.filter(d => `${d.name || ""} ${d.id || ""}`.toLowerCase().includes(q));
  return next.slice().sort((a, b) => CookCalc.priorityOf(b) - CookCalc.priorityOf(a));
}

function possibleSearchingHTML() {
  return `<p class="cook-possible-searching muted">正在搜索</p>`;
}

function yieldPossiblePaint() {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

function yieldPossibleIfSlow(startedAt) {
  if (performance.now() - startedAt < 8) return Promise.resolve();
  if (globalThis.scheduler && typeof scheduler.yield === "function") return scheduler.yield();
  return new Promise(resolve => setTimeout(resolve, 0));
}

function stopPossibleMatch() {
  cook.possibleSeq += 1;
  cook.possibleLoading = false;
}

function possibleOriginKeys(dishes) {
  const seen = new Set();
  const keys = [];
  Foodfarm.modList().forEach(mod => {
    const key = mod && mod.tag != null ? String(mod.tag) : "";
    if (seen.has(key)) return;
    seen.add(key);
    keys.push(key);
  });
  (Array.isArray(dishes) ? dishes : []).forEach(dish => {
    const key = Foodfarm.originKeyOf(dish);
    if (seen.has(key)) return;
    seen.add(key);
    keys.push(key);
  });
  return keys;
}

function possibleHasViewFilter() {
  return !!(possibleQuery() || cook.calcWant.size);
}

function possibleReadyGroups() {
  const groups = [];
  (cook.possibleReady || []).forEach(batch => {
    const items = filterPossibleView(batch.items);
    if (!items.length) return;
    groups.push({
      key: batch.key,
      label: batch.label,
      items
    });
  });
  return groups;
}

function paintPossibleReady(host, searching) {
  if (!host) return;
  const top = host.scrollTop;
  const groups = possibleReadyGroups();
  if (!groups.length) {
    if (searching) host.innerHTML = possibleSearchingHTML();
    else if (cook.possibleLoading) host.innerHTML = `<p class="muted">正在匹配</p>`;
    else {
      host.innerHTML = `<p class="muted">${possibleQuery() || cook.calcWant.size ? "没有符合条件的料理" : "当前没有可做的料理"}</p>`;
    }
    host.scrollTop = top;
    return;
  }
  host.innerHTML = possibleSectionsHTML(groups) + (searching ? possibleSearchingHTML() : "");
  Foodfarm.bindOriginSections(host);
  host.scrollTop = top;
}

/** 加载中无搜索/筛选时，只追加新分栏和新条目，避免整表反复重绘 */
function paintPossibleGrowing(host, searching) {
  if (!host) return;
  if (possibleHasViewFilter()) {
    paintPossibleReady(host, searching);
    return;
  }
  const groups = possibleReadyGroups();
  if (!groups.length) {
    paintPossibleReady(host, searching);
    return;
  }
  const top = host.scrollTop;
  let wrap = host.querySelector(":scope > .origin-sections");
  if (!wrap) {
    host.innerHTML = `<div class="origin-sections"></div>`;
    wrap = host.querySelector(":scope > .origin-sections");
    Foodfarm.bindOriginSections(host);
  }
  groups.forEach(group => {
    const key = group.key == null ? "" : String(group.key);
    const safeKey = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(key) : key.replace(/"/g, "");
    let section = wrap.querySelector(`.origin-section[data-origin="${safeKey}"]`);
    if (!section) {
      const enter = !cook.possibleEntered.has(key);
      if (enter) cook.possibleEntered.add(key);
      wrap.insertAdjacentHTML("beforeend", possibleSectionHTML({
        key: group.key,
        label: group.label,
        items: []
      }, enter));
      section = wrap.querySelector(`.origin-section[data-origin="${safeKey}"]`);
    }
    if (!section) return;
    const body = section.querySelector(".cook-possible-group");
    const countEl = section.querySelector(".origin-section-count");
    const have = body ? body.querySelectorAll(".cook-possible-item").length : 0;
    if (body && group.items.length > have) {
      body.insertAdjacentHTML("beforeend", group.items.slice(have).map(possibleItemHTML).join(""));
    }
    if (countEl) countEl.textContent = String(group.items.length);
  });
  const foot = host.querySelector(":scope > .cook-possible-searching");
  if (searching && !foot) host.insertAdjacentHTML("beforeend", possibleSearchingHTML());
  if (!searching && foot) foot.remove();
  host.scrollTop = top;
}

const POSSIBLE_CHUNK = 32;
const POSSIBLE_FRAME_MS = 12;

async function revealPossibleBatch(host, seq, batch, merged, agg, needCull, ranked, moreAfter) {
  const loose = Array.isArray(batch && batch.loose) ? batch.loose : [];
  if (!loose.length) return true;
  const ready = {
    key: batch.key,
    label: batch.label,
    items: []
  };
  cook.possibleReady.push(ready);
  let frameStart = performance.now();
  let painted = false;
  for (let i = 0; i < loose.length; ) {
    if (seq !== cook.possibleSeq) return false;
    const end = Math.min(loose.length, i + POSSIBLE_CHUNK);
    const slice = loose.slice(i, end);
    const kept = needCull ? CookCalc.cullDominated(slice, agg, merged, ranked) : slice;
    if (kept.length) ready.items.push(...kept);
    i = end;
    const done = i >= loose.length;
    if (!ready.items.length && !done) continue;
    const overtime = performance.now() - frameStart >= POSSIBLE_FRAME_MS;
    if (!painted || done || overtime) {
      paintPossibleGrowing(host, !!possibleQuery() && (!done || moreAfter));
      if (!painted && !done) {
        painted = true;
        await yieldPossiblePaint();
        frameStart = performance.now();
        continue;
      }
      painted = true;
      if (!done) {
        await yieldPossiblePaint();
        frameStart = performance.now();
      }
    }
  }
  if (!ready.items.length) {
    cook.possibleReady = cook.possibleReady.filter(item => item !== ready);
  } else if (!painted) {
    paintPossibleGrowing(host, !!possibleQuery() && moreAfter);
  }
  if (seq !== cook.possibleSeq) return false;
  if (moreAfter) await yieldPossiblePaint();
  return seq === cook.possibleSeq;
}

/**
 * 先按原版→模组处理；每个来源内部再按批比对和显示。
 * 未满锅时覆盖比对仍对照完整名单，避免先画出随后会被拿掉的料理。
 */
async function renderPossibleList() {
  const host = Foodfarm.$("possible-list");
  if (!host) return;
  const seq = ++cook.possibleSeq;
  const startedAt = performance.now();
  const filled = cook.slots.filter(Boolean);
  const dishes = cook.dishes;
  const pot = cook.pot;
  cook.possibleLoading = true;
  cook.possibleReady = [];
  cook.possibleEntered = new Set();
  syncPotGroups();
  paintPossibleReady(host, !!possibleQuery());

  const keys = possibleOriginKeys(dishes);
  const agg = CookCalc.aggregate(filled);

  if (!filled.length || filled.length >= 4) {
    const matching = filled.length >= 4
      ? (CookCalc.previewPossible(filled, dishes, pot).dishes || [])
      : null;
    for (let i = 0; i < keys.length; i++) {
      if (seq !== cook.possibleSeq) return;
      const key = keys[i];
      const subset = dishes.filter(dish => Foodfarm.originKeyOf(dish) === key);
      let loose = [];
      if (matching) loose = matching.filter(dish => Foodfarm.originKeyOf(dish) === key);
      else if (subset.length) loose = CookCalc.previewPossible(filled, subset, pot).dishes || [];
      const moreAfter = keys.slice(i + 1).some(nextKey => dishes.some(dish => Foodfarm.originKeyOf(dish) === nextKey));
      const ok = await revealPossibleBatch(host, seq, {
        key,
        label: Foodfarm.originLabel({ origin: key }),
        loose
      }, loose, agg, false, null, moreAfter);
      if (!ok) return;
      await yieldPossibleIfSlow(startedAt);
    }
  } else {
    const looseBatches = [];
    for (let i = 0; i < keys.length; i++) {
      if (seq !== cook.possibleSeq) return;
      const key = keys[i];
      const subset = dishes.filter(dish => Foodfarm.originKeyOf(dish) === key);
      let loose = [];
      if (subset.length) {
        loose = CookCalc.previewPossible(filled, subset, pot, { skipDominate: true }).dishes || [];
      }
      looseBatches.push({
        key,
        label: Foodfarm.originLabel({ origin: key }),
        loose
      });
      await yieldPossibleIfSlow(startedAt);
    }
    if (seq !== cook.possibleSeq) return;

    const merged = [];
    looseBatches.forEach(batch => merged.push(...batch.loose));
    const ranked = merged.slice().sort((a, b) => CookCalc.priorityOf(b) - CookCalc.priorityOf(a));
    for (let i = 0; i < looseBatches.length; i++) {
      if (seq !== cook.possibleSeq) return;
      const moreAfter = looseBatches.slice(i + 1).some(batch => batch.loose.length);
      const ok = await revealPossibleBatch(
        host,
        seq,
        looseBatches[i],
        merged,
        agg,
        true,
        ranked,
        moreAfter
      );
      if (!ok) return;
    }
  }
  if (seq !== cook.possibleSeq) return;
  cook.possibleLoading = false;
  paintPossibleReady(host, false);
}

function refreshPossibleSearch() {
  const host = Foodfarm.$("possible-list");
  if (!host) return;
  paintPossibleReady(host, cook.possibleLoading);
}

function applyDishSample(dish) {
  stopPossibleMatch();
  const fill = CookCalc.supplementFill(dish, cook.slots, cook.foods);
  const next = [null, null, null, null];
  (fill.slots || []).forEach((item, i) => {
    if (!item) return;
    if (cook.slots[i]) {
      next[i] = cook.slots[i];
      return;
    }
    const key = item.baseId || foodKey(item);
    const base = cook.foodById.get(key) || cook.foods.find(f => foodKey(f) === key) || null;
    next[i] = base ? presentSlot(base, item.form) : null;
  });
  cook.slots = next;
  closeModal("possible-modal");
  renderSlots();
  renderIngList();
  renderCookState();
  if (!drawerOpen("cook-calc-drawer")) setDrawer("cook-calc-drawer", true);
}

/* ---------- 手机选材 ---------- */

function openPickModal(index) {
  cook.pickIndex = index;
  cook.pickSearch = "";
  const search = Foodfarm.$("pick-search");
  if (search) search.value = "";
  const title = Foodfarm.$("pick-modal-title");
  if (title) title.textContent = isPotionPot()
    ? `选择原料（格 ${index + 1}）`
    : `选择食材（格 ${index + 1}）`;
  renderPickList();
  openModal("pick-modal");
}

function renderPickList() {
  const host = Foodfarm.$("pick-list");
  if (!host) return;
  const q = cook.pickSearch.trim().toLowerCase();
  renderModFilter();
  const list = cook.foods.filter(f => foodMatchesPicker(f, q));
  host.innerHTML = list.length
    ? `<button type="button" class="cook-possible-item is-clear" data-clear-slot="1">清空此格</button>` +
      ingGroupsHTML(list, q, item => {
        const food = item.food;
        const val = item.value != null ? ` <b>${esc(item.value)}</b>` : "";
        return (
          `<button type="button" class="cook-possible-item" data-food-id="${esc(foodKey(food))}">` +
          `<span class="cook-possible-name">${esc(food.name || food.id)}${val}</span>` +
          `</button>`
        );
      })
    : `<p class="muted">没有匹配的食物</p>`;
  Foodfarm.bindContentTags(host);
}

/* ---------- 弹窗 ---------- */

function openModal(id) {
  const modal = Foodfarm.$(id);
  if (!modal) return;
  modal.hidden = false;
  document.body.classList.add("food-modal-open");
}

function closeModal(id) {
  const modal = Foodfarm.$(id);
  if (!modal) return;
  modal.hidden = true;
  if (!document.querySelector(".food-modal:not([hidden])")) {
    document.body.classList.remove("food-modal-open");
  }
}

/* ---------- 绑定 ---------- */

function attrEsc(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;");
}

function potHoverHTML(name, hover) {
  const label = esc(name);
  const text = hover == null ? "" : String(hover).trim();
  if (!text) return label;
  // hover 里可以写标签，属性值只转义引号，不把 <something> 拆掉
  return `<notice text="${attrEsc(text)}">${label}</notice>`;
}

function enabledPots() {
  return typeof Foodfarm.enabledModPots === "function" ? Foodfarm.enabledModPots() : [];
}

function syncPotGroups() {
  if (!window.CookCalc || typeof CookCalc.setPotGroups !== "function") return;
  const map = { normal: "pot", pot: "pot", warly: "warly" };
  enabledPots().forEach(pot => {
    if (pot && pot.id) map[pot.id] = pot.group || "pot";
  });
  CookCalc.setPotGroups(map);
}

function findEnabledPot(id) {
  const key = String(id || "").trim();
  if (!key) return null;
  return enabledPots().find(p => p.id === key) || null;
}

function isSelectablePot(id) {
  const key = String(id || "").trim();
  if (key === "normal" || key === "warly") return true;
  const pot = findEnabledPot(key);
  return !!(pot && pot.able !== false);
}

function closePotDropMenus() {
  document.querySelectorAll(".pot-mod-drop, .pot-cook-drop").forEach(drop => {
    const btn = drop.querySelector(".pot-mod-drop-btn, .pot-cook-drop-btn");
    const menu = drop.querySelector(".pot-mod-drop-menu, .pot-cook-drop-menu");
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute("aria-expanded", "false");
  });
}

function renderModPotDrops() {
  const pots = enabledPots();
  document.querySelectorAll(".pot-mod-drop").forEach(drop => {
    const btn = drop.querySelector(".pot-mod-drop-btn");
    const menu = drop.querySelector(".pot-mod-drop-menu");
    if (!pots.length) {
      drop.hidden = true;
      if (menu) {
        menu.hidden = true;
        menu.innerHTML = "";
      }
      return;
    }
    drop.hidden = false;
    const current = findEnabledPot(cook.pot);
    if (btn) {
      btn.innerHTML = current
        ? potHoverHTML(current.name, current.hover)
        : "模组锅 <span class=\"pot-mod-caret\" aria-hidden=\"true\">▾</span>";
      if (current) {
        btn.insertAdjacentHTML("beforeend", " <span class=\"pot-mod-caret\" aria-hidden=\"true\">▾</span>");
      }
    }
    if (!menu) return;
    menu.innerHTML = pots.map(pot => {
      const able = pot.able !== false;
      const on = able && pot.id === cook.pot;
      const label = potHoverHTML(pot.name, pot.hover);
      if (!able) {
        return (
          `<div class="pot-mod-drop-item is-disabled" aria-disabled="true" data-pot-disabled="${esc(pot.id)}">` +
          label +
          `</div>`
        );
      }
      return (
        `<button type="button" class="pot-mod-drop-item${on ? " is-on" : ""}" data-pot="${esc(pot.id)}">` +
        label +
        `</button>`
      );
    }).join("");
  });
}

function potionPotName() {
  const pot = findEnabledPot(cook.pot);
  return (pot && pot.name) || "蘑菇蜗牛埚";
}

function syncCookCopy() {
  const potion = isPotionPot();
  const name = potion ? potionPotName() : "烹饪锅";
  const picker = Foodfarm.$("cook-picker-title");
  const mobileTitle = Foodfarm.$("cook-mobile-title");
  const panelTitle = Foodfarm.$("cook-pot-panel-title");
  const handle = Foodfarm.$("cook-calc-handle");
  if (picker) picker.textContent = potion ? `${name}选择栏` : "烹饪锅选择栏";
  if (mobileTitle) mobileTitle.textContent = name;
  if (panelTitle) panelTitle.textContent = name;
  if (handle) handle.textContent = name;
  const possibleText = potion ? "可能产生的药剂" : "可能产生的食物";
  ["cook-possible-btn", "cook-possible-btn-m"].forEach(id => {
    const btn = Foodfarm.$(id);
    if (btn) btn.textContent = possibleText;
  });
  const possibleTitle = Foodfarm.$("possible-modal-title");
  if (possibleTitle) possibleTitle.textContent = possibleText;
}

function paintPotSwitch() {
  const potion = isPotionPot();
  document.querySelectorAll(".pot-switch").forEach(group => {
    group.querySelectorAll(":scope > .pot-switch-btn").forEach(btn => {
      btn.hidden = potion;
      const on = !potion && btn.getAttribute("data-pot") === cook.pot;
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const cookDrop = group.querySelector(".pot-cook-drop");
    if (cookDrop) cookDrop.hidden = !potion;
  });
  const modOn = !!findEnabledPot(cook.pot);
  document.querySelectorAll(".pot-mod-drop-btn").forEach(btn => {
    btn.classList.toggle("is-on", modOn);
    btn.setAttribute("aria-pressed", modOn ? "true" : "false");
  });
  renderModPotDrops();
  syncCookCopy();
}

function applyPot(next) {
  cook.pot = next;
  cook.resultFocusId = "";
  cook.exampleCache.clear();
  refreshPotFoods();
  paintPotSwitch();
  renderSlots();
  renderIngList();
  renderCookState();
}

function transitionBox() {
  const drawer = document.querySelector("#cook-calc-drawer .side-drawer-panel");
  const pot = Foodfarm.$("cook-pot-panel");
  const rects = [];
  if (NARROW.matches) {
    if (drawer) rects.push(drawer.getBoundingClientRect());
  } else {
    if (drawer && drawerOpen("cook-calc-drawer")) rects.push(drawer.getBoundingClientRect());
    if (pot && !pot.hidden) rects.push(pot.getBoundingClientRect());
  }
  if (!rects.length) return null;
  const left = Math.min(...rects.map(r => r.left));
  const top = Math.min(...rects.map(r => r.top));
  const right = Math.max(...rects.map(r => r.right));
  const bottom = Math.max(...rects.map(r => r.bottom));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

function drawPotionCover(ctx, w, h, cover, t) {
  const level = h * (1 - cover);
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, level, 0, h);
  g.addColorStop(0, "rgba(168, 92, 255, .55)");
  g.addColorStop(0.35, "rgba(112, 36, 196, .78)");
  g.addColorStop(1, "rgba(48, 12, 92, .92)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, level);
  for (let x = 0; x <= w; x += 8) {
    const y = level + Math.sin(x * 0.035 + t * 8) * 7 + Math.sin(x * 0.08 + t * 5) * 3;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  const count = Math.round(10 + cover * 18);
  for (let i = 0; i < count; i++) {
    const bx = ((i * 97 + t * 40) % (w + 20)) - 10;
    const by = level + ((i * 53 + t * 90) % Math.max(20, h - level + 20));
    const r = 4 + (i % 5) * 2;
    const bubble = ctx.createRadialGradient(bx - r * 0.3, by - r * 0.3, r * 0.1, bx, by, r);
    bubble.addColorStop(0, "rgba(240,210,255,.9)");
    bubble.addColorStop(0.45, "rgba(186,110,255,.7)");
    bubble.addColorStop(1, "rgba(70,16,130,0)");
    ctx.fillStyle = bubble;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFireCover(ctx, w, h, cover, t) {
  const level = h * (1 - cover);
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, level, 0, h);
  g.addColorStop(0, "rgba(255, 196, 72, .45)");
  g.addColorStop(0.4, "rgba(255, 96, 16, .78)");
  g.addColorStop(1, "rgba(120, 18, 0, .92)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, level + 10);
  for (let x = 0; x <= w; x += 10) {
    const flame = 10 + Math.sin(x * 0.05 + t * 14) * 12 + Math.sin(x * 0.13 + t * 9) * 6;
    ctx.lineTo(x, level - flame * cover);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = "lighter";
  const count = Math.round(16 + cover * 22);
  for (let i = 0; i < count; i++) {
    const fx = ((i * 73 + t * 30) % (w + 16)) - 8;
    const fy = level - 8 + ((i * 41 + t * 120) % Math.max(24, h - level + 30));
    const r = 5 + (i % 6) * 2;
    const fire = ctx.createRadialGradient(fx, fy + r * 0.2, r * 0.1, fx, fy, r);
    fire.addColorStop(0, "rgba(255,255,220,.9)");
    fire.addColorStop(0.35, "rgba(255,190,60,.75)");
    fire.addColorStop(1, "rgba(180,20,0,0)");
    ctx.fillStyle = fire;
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = "source-over";
}

function runCookTransition(kind, apply) {
  if (REDUCE_MOTION.matches) {
    apply();
    return;
  }
  const canvas = Foodfarm.$("cook-fx-canvas");
  const box = transitionBox();
  if (!canvas || !box || box.width < 8 || box.height < 8) {
    apply();
    return;
  }
  cook.transitioning = true;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.hidden = false;
  canvas.style.left = box.left + "px";
  canvas.style.top = box.top + "px";
  canvas.style.width = box.width + "px";
  canvas.style.height = box.height + "px";
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const duration = 1100;
  const started = performance.now();
  let applied = false;
  const tick = now => {
    const t = Math.min(1, (now - started) / duration);
    let cover;
    if (t < 0.48) cover = t / 0.48;
    else if (t < 0.58) cover = 1;
    else cover = 1 - (t - 0.58) / 0.42;
    if (!applied && cover >= 0.98) {
      applied = true;
      apply();
    }
    if (kind === "potion") drawPotionCover(ctx, box.width, box.height, cover, t);
    else drawFireCover(ctx, box.width, box.height, cover, t);
    if (t < 1) requestAnimationFrame(tick);
    else {
      if (!applied) apply();
      canvas.hidden = true;
      cook.transitioning = false;
    }
  };
  requestAnimationFrame(tick);
}

/** 切换锅类型：普通锅不出现大厨特色菜，当前锅里的结果要重算 */
function setPot(pot) {
  if (cook.transitioning) return;
  const next = isSelectablePot(pot) ? String(pot) : "normal";
  closePotDropMenus();
  if (next === cook.pot) {
    paintPotSwitch();
    return;
  }
  const fromPotion = isPotionPot();
  const toPotion = isPotionPot(next);
  if (fromPotion !== toPotion) {
    runCookTransition(toPotion ? "potion" : "fire", () => applyPot(next));
    return;
  }
  applyPot(next);
}

function ensurePotStillValid() {
  if (cook.pot === "normal" || cook.pot === "warly") return;
  if (!isSelectablePot(cook.pot)) cook.pot = "normal";
}

function bindPotSwitch() {
  document.addEventListener("click", e => {
    const dropBtn = e.target.closest(".pot-mod-drop-btn, .pot-cook-drop-btn");
    if (dropBtn) {
      e.preventDefault();
      e.stopPropagation();
      const drop = dropBtn.closest(".pot-mod-drop, .pot-cook-drop");
      const menu = drop && drop.querySelector(".pot-mod-drop-menu, .pot-cook-drop-menu");
      const willOpen = menu && menu.hidden;
      closePotDropMenus();
      if (menu && willOpen) {
        menu.hidden = false;
        dropBtn.setAttribute("aria-expanded", "true");
      }
      return;
    }
    const disabled = e.target.closest(".pot-mod-drop-item.is-disabled");
    if (disabled) {
      // 不可选：不切锅。不拦截冒泡，手机点按仍能弹出 hover 说明。
      e.preventDefault();
      return;
    }
    const btn = e.target.closest("[data-pot]");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      setPot(btn.getAttribute("data-pot"));
      return;
    }
    if (!e.target.closest(".pot-mod-drop, .pot-cook-drop")) closePotDropMenus();
  });
  paintPotSwitch();
}

function bindUI() {
  ["cook-calc-drawer", "cook-filter-drawer"].forEach(id => {
    const drawer = Foodfarm.$(id);
    const handle = drawer && drawer.querySelector(".side-drawer-handle");
    if (handle) handle.addEventListener("click", () => setDrawer(id, !drawerOpen(id)));
  });

  Foodfarm.$("cook-body").addEventListener("click", e => {
    const card = e.target.closest(".food-card[data-dish-id]");
    if (!card) return;
    openDishModal(cook.dishById.get(card.dataset.dishId));
  });

  const ingSearch = Foodfarm.$("cook-ing-search");
  if (ingSearch) {
    ingSearch.addEventListener("input", () => {
      cook.ingSearch = ingSearch.value || "";
      renderIngList();
    });
  }

  document.addEventListener("click", e => {
    const close = e.target.closest("[data-close]");
    if (close) closeModal(close.dataset.close);

    const reroll = e.target.closest("[data-reroll-examples]");
    if (reroll) {
      e.preventDefault();
      e.stopPropagation();
      rerollExamples(reroll.getAttribute("data-reroll-examples"));
      return;
    }

    const clearSlot = e.target.closest("[data-clear]");
    if (clearSlot) {
      e.preventDefault();
      e.stopPropagation();
      setSlot(Number(clearSlot.dataset.clear), null);
      return;
    }

    const formBtn = e.target.closest("[data-slot-form]");
    if (formBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleSlotForm(Number(formBtn.dataset.slot), formBtn.dataset.slotForm);
      return;
    }

    const slot = e.target.closest(".cook-slot[data-slot]");
    if (slot) {
      const i = Number(slot.dataset.slot);
      if (NARROW.matches) openPickModal(i);
      else if (cook.slots[i]) setSlot(i, null);
      return;
    }

    const filterToggle = e.target.closest(".cook-mod-filter-toggle");
    if (filterToggle) {
      e.preventDefault();
      cook.modFilterOpen = !cook.modFilterOpen;
      renderModFilter();
      return;
    }

    const originChip = e.target.closest("[data-ing-origin]");
    if (originChip) {
      e.preventDefault();
      const token = originChip.getAttribute("data-ing-origin");
      cook.ingOrigin = token === "__all__" ? null : (token || "");
      renderIngList();
      renderPickList();
      return;
    }

    const degreeToggle = e.target.closest("[data-degree-toggle]");
    if (degreeToggle) {
      e.preventDefault();
      const key = degreeToggle.getAttribute("data-degree-toggle");
      if (cook.openDegrees.has(key)) cook.openDegrees.delete(key);
      else cook.openDegrees.add(key);
      renderIngList();
      renderPickList();
      return;
    }

    const foodBtn = e.target.closest("#cook-ing-list [data-food-id]");
    if (foodBtn) {
      addIngredient(cook.foodById.get(foodBtn.dataset.foodId));
      return;
    }

    if (e.target.closest("#cook-clear-slots, #cook-clear-slots-m")) {
      clearSlots();
      return;
    }

    if (e.target.closest("#cook-possible-btn, #cook-possible-btn-m")) {
      openPossibleModal();
      return;
    }

    const possible = e.target.closest("#possible-list [data-dish-id]");
    if (possible) {
      applyDishSample(cook.dishById.get(possible.dataset.dishId));
      return;
    }

    const pickClear = e.target.closest("#pick-list [data-clear-slot]");
    if (pickClear) {
      setSlot(cook.pickIndex, null);
      closeModal("pick-modal");
      return;
    }

    const pickFood = e.target.closest("#pick-list [data-food-id]");
    if (pickFood) {
      setSlot(cook.pickIndex, cook.foodById.get(pickFood.dataset.foodId));
      closeModal("pick-modal");
      return;
    }

    const resultTab = e.target.closest("[data-result-tab]");
    if (resultTab) {
      cook.resultFocusId = resultTab.getAttribute("data-result-tab") || "";
      renderCookState();
      return;
    }

    const preview = e.target.closest("#cook-result-m [data-dish-id]");
    if (preview) {
      openDishModal(cook.dishById.get(preview.dataset.dishId));
      return;
    }

    const result = e.target.closest("[data-result-id]");
    if (result) {
      openDishModal(cook.dishById.get(result.dataset.resultId));
    }
  });

  const possibleSearch = Foodfarm.$("possible-search");
  if (possibleSearch) {
    possibleSearch.addEventListener("input", () => {
      cook.possibleSearch = possibleSearch.value || "";
      if (cook.possibleLoading) refreshPossibleSearch();
      else paintPossibleReady(Foodfarm.$("possible-list"), false);
    });
  }

  const pickSearch = Foodfarm.$("pick-search");
  if (pickSearch) {
    pickSearch.addEventListener("input", () => {
      cook.pickSearch = pickSearch.value || "";
      renderPickList();
    });
  }

  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    const open = [...document.querySelectorAll(".food-modal:not([hidden])")].pop();
    if (open) closeModal(open.id);
  });

  NARROW.addEventListener("change", syncLayout);
}

function renderAll() {
  rebuild();
  ensurePotStillValid();
  syncPotGroups();
  refreshPotFoods();
  paintPotSwitch();
  renderWantChecks();
  renderGrid();
  syncLayout();
}

bindWantChecks();
bindUI();
bindPotSwitch();

Foodfarm.bootFoodfarm({
  onReady: renderAll,
  onModsChange: renderAll
});
