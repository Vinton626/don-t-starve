/**
 * 烹饪锅判定：对齐 DST cooking.lua
 * 1) 汇总 4 格食材的度（tags）与指名计数（names）
 * 2) 用 requires / must / limit 筛出全部匹配料理
 * 3) 按 priority 从高到低，只保留最高优先级那一组（同优先级并列；游戏内再按 weight 随机）
 *
 * 用法：
 *   CookCalc.cook(slots, Foodfarm.cookItems())
 *   CookCalc.filterWanted(dishes, { heal: true })
 *   CookCalc.sampleFill(dish, Foodfarm.foodItems())
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.CookCalc = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  const SLOTS = 4;
  const DEGREE_KEYS = [
    "meat", "veg", "fruit", "fish", "egg",
    "sweetener", "monster", "dairy", "ice", "inedible",
    "magic", "fat", "seed", "decoration", "dried", "precook"
  ];

  /** 筛选条件；回生命/扣生命、回理智/扣理智在 UI 里互斥。原版无稳定「扣饥饿」料理，故不收录 hungerDown */
  const WANT = {
    heal: { key: "heal", name: "回生命值料理", test: d => num(d.health) > 10 },
    sanityUp: { key: "sanityUp", name: "回理智值料理", test: d => num(d.sanity) > 10 },
    healthDown: { key: "healthDown", name: "扣生命值料理", test: d => num(d.health) < 0 },
    sanityDown: { key: "sanityDown", name: "扣理智值料理", test: d => num(d.sanity) < 0 },
    special: {
      key: "special",
      name: "特殊效果料理",
      test: d => {
        const e = String(d.effect == null ? "" : d.effect).trim();
        return e && e !== "无特殊效果" && e !== "无";
      }
    },
    /** 非食物：foodtype 显式为 null。原版有牛奶帽，樱花林有一批糖果 */
    nonfood: { key: "nonfood", name: "非食物", test: d => isNonFoodDish(d) }
  };

  /** foodtype 显式写成 null 才算非食物；没写该字段的不算（规则见 foodfarmrules） */
  function isNonFoodDish(dish) {
    if (!dish || typeof dish !== "object") return false;
    return Object.prototype.hasOwnProperty.call(dish, "foodtype") && dish.foodtype === null;
  }

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function compareOp(left, op, right) {
    const a = Number(left);
    const b = Number(right);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    switch (String(op || ">=")) {
      case ">=": return a >= b;
      case ">": return a > b;
      case "<=": return a <= b;
      case "<": return a < b;
      case "==":
      case "=": return a === b;
      case "!=": return a !== b;
      default: return false;
    }
  }

  function foodKey(food) {
    if (!food) return "";
    if (food.id != null && String(food.id).trim()) return String(food.id).trim();
    if (food.name != null && String(food.name).trim()) return String(food.name).trim();
    return "";
  }

  function foodDegrees(food) {
    const raw = food && food.degrees && typeof food.degrees === "object" ? food.degrees : {};
    const out = {};
    Object.keys(raw).forEach(key => {
      const deg = normalizeDegreeKey(key);
      if (!deg) return;
      out[deg] = (out[deg] || 0) + num(raw[key]);
    });
    DEGREE_KEYS.forEach(key => {
      if (out[key] == null) out[key] = 0;
    });
    return out;
  }

  /** 基础食物 → 锅内一格食材；无 id/name 返回 null */
  function ingredientFromFood(food) {
    if (!food) return null;
    const id = food.id != null ? String(food.id).trim() : "";
    const name = food.name != null ? String(food.name).trim() : "";
    if (!id && !name) return null;
    return {
      id: id || name,
      name: name || id,
      health: food.health,
      hunger: food.hunger,
      sanity: food.sanity,
      degrees: foodDegrees(food),
      effect: food.effect || "",
      origin: food.origin || ""
    };
  }

  /**
   * 汇总格内食材。slots 长度 0–4，空位忽略。
   * 返回 { tags, names, count, filled, degrees }
   * names 同时用 id 与 name 计数，方便 must 用中文名匹配
   */
  function aggregate(slots) {
    const list = (Array.isArray(slots) ? slots : []).filter(Boolean).slice(0, SLOTS);
    const tags = {};
    const names = {};
    list.forEach(item => {
      const ing = item.degrees != null ? item : ingredientFromFood(item);
      if (!ing) return;
      Object.keys(ing.degrees || {}).forEach(key => {
        const deg = normalizeDegreeKey(key);
        if (!deg) return;
        tags[deg] = (tags[deg] || 0) + num(ing.degrees[key]);
      });
      const id = String(ing.id || "").trim();
      const name = String(ing.name || "").trim();
      if (id) names[id] = (names[id] || 0) + 1;
      if (name && name !== id) names[name] = (names[name] || 0) + 1;
    });
    const degrees = {};
    Object.keys(tags).forEach(key => {
      if (tags[key]) degrees[key] = tags[key];
    });
    return { tags, names, degrees, count: list.length, filled: list.length >= SLOTS, slots: list };
  }

  /**
   * limit 里的 except 名单：这些食材即使带该度也不受这条限制。
   * 名字或 id 都认，口径与 common.js 的 limitExceptList 一致。
   */
  function limitExceptList(entry) {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry.except != null ? entry.except : entry.excepted;
    const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
    return list.map(v => String(v == null ? "" : v).trim()).filter(Boolean);
  }

  /**
   * 在锅中统计某个度时，把 except 名单食材贡献的部分扣掉。
   * 只有格内食材能对上名单才扣；扣到 0 为止，不会变负。
   */
  function tagsExcluding(agg, degree, entry) {
    const total = num((agg && agg.tags ? agg.tags[degree] : 0));
    const list = limitExceptList(entry);
    if (!list.length) return total;
    const slots = (agg && Array.isArray(agg.slots) ? agg.slots : []).filter(Boolean);
    let exempt = 0;
    slots.forEach(item => {
      const ing = item.degrees != null ? item : ingredientFromFood(item);
      if (!ing) return;
      const keys = [
        String(ing.id || "").trim(),
        String(ing.name || "").trim(),
        String(ing.baseId || "").trim(),
        String(ing.baseName || "").trim()
      ].filter(Boolean);
      if (!keys.some(k => list.indexOf(k) >= 0)) return;
      const degs = ing.degrees || {};
      Object.keys(degs).forEach(k => {
        if (normalizeDegreeKey(k) === degree) exempt += num(degs[k]);
      });
    });
    return Math.max(0, total - exempt);
  }

  function limitHits(entry, names, tags, agg) {
    if (entry == null) return false;
    if (typeof entry === "string") {
      const s = entry.trim();
      if (!s) return false;
      if ((names[s] || 0) > 0) return true;
      return (tags[s] || 0) > 0;
    }
    if (typeof entry !== "object") return false;
    const id = entry.id != null ? String(entry.id).trim() : "";
    const name = entry.name != null ? String(entry.name).trim() : "";
    if (id && (names[id] || 0) > 0) return true;
    if (name && (names[name] || 0) > 0) return true;
    const degree = normalizeDegreeKey(entry.degree);
    if (degree) {
      // 有 agg 时按 except 名单扣除；没有时退回原始的累加值
      const have = agg ? tagsExcluding(agg, degree, entry) : num(tags[degree]);
      if (have > 0) return true;
    }
    return false;
  }

  let foodCatalog = [];
  const mustIdCache = new Map();

  function useFoods(foods) {
    foodCatalog = Array.isArray(foods) ? foods : [];
    mustIdCache.clear();
  }

  function parseFormTags(name) {
    let text = String(name || "").trim();
    let cooked = false;
    let dried = false;
    for (let i = 0; i < 4; i++) {
      const matched = text.match(/^<(烤|晾)>\s*/);
      if (!matched) break;
      if (matched[1] === "烤") cooked = true;
      else dried = true;
      text = text.slice(matched[0].length).trim();
    }
    return { cooked, dried, base: text };
  }

  function foodMatchesMustBase(food, base) {
    if (!food || !base) return { exact: false, soft: false };
    const id = food.id != null ? String(food.id).trim() : "";
    const name = food.name != null ? String(food.name).trim() : "";
    const baseId = food.baseId != null ? String(food.baseId).trim() : "";
    const baseName = food.baseName != null ? String(food.baseName).trim() : "";
    const exact = name === base || id === base;
    const soft = baseName === base || baseId === base;
    return { exact, soft };
  }

  /**
   * <烤><晾>大肉：生 id，再加上 cooked.id、dried.id。只按 id 计数。
   * preferOrigin：料理所属模组；短名优先对同模组（消歧后的 baseName/baseId）食材。
   */
  function mustIdSet(needName, preferOrigin) {
    const cacheKey = String(preferOrigin == null ? "" : preferOrigin) + "\0" + String(needName || "");
    if (mustIdCache.has(cacheKey)) return mustIdCache.get(cacheKey);
    const spec = parseFormTags(needName);
    const ids = new Set();
    if (!spec.base) {
      const empty = { spec, ids };
      mustIdCache.set(cacheKey, empty);
      return empty;
    }
    const hits = [];
    foodCatalog.forEach(food => {
      if (!food) return;
      const match = foodMatchesMustBase(food, spec.base);
      if (!match.exact && !match.soft) return;
      hits.push({ food, exact: match.exact, soft: match.soft });
    });
    let chosen = hits;
    if (preferOrigin != null) {
      const same = hits.filter(hit => String(hit.food.origin || "") === String(preferOrigin));
      if (same.length) chosen = same;
      else chosen = hits.filter(hit => hit.exact);
    } else {
      const exact = hits.filter(hit => hit.exact);
      if (exact.length) chosen = exact;
      else {
        const vanilla = hits.filter(hit => !String(hit.food.origin || "").trim());
        chosen = vanilla.length ? vanilla : hits;
      }
    }
    chosen.forEach(({ food }) => {
      if (food.id != null && String(food.id).trim()) ids.add(String(food.id).trim());
      if (spec.cooked && food.cooked && food.cooked.id != null && String(food.cooked.id).trim()) {
        ids.add(String(food.cooked.id).trim());
      }
      if (spec.dried && food.dried && food.dried.id != null && String(food.dried.id).trim()) {
        ids.add(String(food.dried.id).trim());
      }
    });
    const found = { spec, ids };
    mustIdCache.set(cacheKey, found);
    return found;
  }

  function nameCount(names, needName, preferOrigin) {
    const key = String(needName || "").trim();
    if (!key) return 0;
    const found = mustIdSet(key, preferOrigin);
    if (!found.ids.size) return names[found.spec.base] || names[key] || 0;
    let have = 0;
    found.ids.forEach(id => { have += names[id] || 0; });
    return have;
  }

  function mustNeedName(entry) {
    if (typeof entry === "string") return entry.trim();
    if (!entry || typeof entry !== "object") return "";
    return String(entry.name || entry.id || "").trim();
  }

  function resolveMustEntry(entry, names, canFill, preferOrigin) {
    if (entry && Array.isArray(entry.or)) {
      if (entry.or.some(part => mustSatisfied(part, names, preferOrigin))) return null;
      return entry.or.find(part => canFill(part)) || entry.or[0] || null;
    }
    return entry;
  }

  /**
   * <烤>X / <晾>X：匹配时生也算（见 mustIdSet），举例时也要能抽到生/烤/晾，不能只出烤。
   * 无形态标签时只用生。
   */
  function allowedMustForms(needName) {
    const spec = parseFormTags(needName);
    if (!spec.cooked && !spec.dried) return ["raw"];
    const forms = ["raw"];
    if (spec.cooked) forms.push("cooked");
    if (spec.dried) forms.push("dried");
    return forms;
  }

  function baseFoodForIng(ing) {
    if (!ing) return null;
    const id = String(ing.baseId || ing.id || "").trim();
    const name = String(ing.name || "").trim();
    return foodCatalog.find(food =>
      (id && String(food.id || "") === id) || (name && food.name === name)
    ) || null;
  }

  function shapeForMust(ing, needName, form) {
    if (!ing) return ing;
    const pick = form || "raw";
    if (pick === "raw") {
      const raw = Object.assign({}, ing);
      raw.form = "raw";
      return raw;
    }
    const base = baseFoodForIng(ing);
    const variant = base && base[pick];
    if (!variant || typeof variant !== "object") return ing;
    const made = ingredientFromFood(Object.assign({}, base, variant));
    if (!made) return ing;
    made.form = pick;
    made.baseId = base.id != null ? String(base.id).trim() : String(ing.id || "");
    return made;
  }

  function pickShapeForMust(ing, needName) {
    if (!ing) return ing;
    const base = baseFoodForIng(ing);
    const forms = allowedMustForms(needName).filter(form => {
      if (form === "raw") return true;
      return !!(base && base[form] && typeof base[form] === "object");
    });
    return shapeForMust(ing, needName, pickOne(forms.length ? forms : ["raw"]));
  }

  function ingredientMatchesMust(ing, needName, preferOrigin) {
    if (!ing || !needName) return false;
    const found = mustIdSet(needName, preferOrigin);
    const id = ing.id != null ? String(ing.id).trim() : "";
    if (id && found.ids.has(id)) return true;
    if (!found.ids.size) return ing.name === found.spec.base || id === found.spec.base;
    return false;
  }

  function mustSatisfied(entry, names, preferOrigin) {
    if (entry == null) return false;
    if (typeof entry === "string") {
      const s = entry.trim();
      return !!s && nameCount(names, s, preferOrigin) >= 1;
    }
    if (typeof entry !== "object") return false;
    if (Array.isArray(entry.or)) return entry.or.some(part => mustSatisfied(part, names, preferOrigin));
    const id = entry.id != null ? String(entry.id).trim() : "";
    const name = entry.name != null ? String(entry.name).trim() : "";
    const need = entry.value == null ? 1 : num(entry.value);
    const op = entry.op || ">=";
    let have = 0;
    if (id) {
      have = Math.max(have, names[id] || 0);
      have = Math.max(have, nameCount(names, id, preferOrigin));
    }
    if (name) have = Math.max(have, nameCount(names, name, preferOrigin));
    return compareOp(have, op, need);
  }

  function normalizeDegreeKey(key) {
    if (typeof window !== "undefined" && window.Foodfarm && typeof window.Foodfarm.normalizeDegreeKey === "function") {
      return window.Foodfarm.normalizeDegreeKey(key);
    }
    return key == null ? "" : String(key).trim();
  }

  function isUpperBoundOp(op) {
    const s = String(op || ">=");
    return s === "<" || s === "<=";
  }

  /**
   * requires 判定。支持 {"or":[...]}，任一分支满足即可。
   * `<` / `<=` 隐含「该度必须 > 0」：
   *   <= N  ⇒  0 < have <= N
   *   <  N  ⇒  0 < have <  N
   */
  function requireSatisfied(req, tags, agg) {
    if (!req) return false;
    if (Array.isArray(req.or)) return req.or.some(part => requireSatisfied(part, tags, agg));
    if (req.degree == null) return false;
    const key = normalizeDegreeKey(req.degree);
    // requires 里的 except：这些食材不参与该度的计数
    const have = agg ? tagsExcluding(agg, key, req) : num(tags[key]);
    const op = String(req.op || ">=");
    if (isUpperBoundOp(op) && !(have > 0)) return false;
    return compareOp(have, op, req.value);
  }

  /** 往该度再加 add 后是否仍不破上界（下界要求始终允许加） */
  function requireAllowsAdd(req, tags, addAmount) {
    if (!req) return false;
    if (Array.isArray(req.or)) {
      return req.or.some(part => requireAllowsAdd(part, tags, addAmount));
    }
    if (req.degree == null) return false;
    const key = normalizeDegreeKey(req.degree);
    const next = (tags[key] || 0) + num(addAmount);
    const op = String(req.op || ">=");
    if (!isUpperBoundOp(op)) return num(addAmount) > 0;
    return compareOp(next, op, req.value);
  }

  /** 未满锅预览：该要求是否已被当前度永久打破（or 要每个分支都打破才算） */
  function requirePreviewBroken(req, tags) {
    if (!req) return false;
    if (Array.isArray(req.or)) return req.or.every(part => requirePreviewBroken(part, tags));
    if (req.degree == null) return false;
    const key = normalizeDegreeKey(req.degree);
    const have = tags[key] || 0;
    const op = String(req.op || ">=");
    if (isUpperBoundOp(op) && have > 0 && !compareOp(have, op, req.value)) return true;
    if ((op === "==" || op === "=") && have > num(req.value)) return true;
    return false;
  }

  /** 补格时解析 requires：or 已满足则跳过，否则挑一条还能补的分支 */
  function resolveRequireEntry(req, tags, canFill, agg) {
    if (req && Array.isArray(req.or)) {
      if (req.or.some(part => requireSatisfied(part, tags, agg))) return null;
      return req.or.find(part => canFill(part)) || req.or[0] || null;
    }
    return req;
  }

  function requireCanFill(req, foodsOfDegreeFn) {
    if (!req || req.degree == null) return false;
    const op = String(req.op || ">=");
    if (op !== ">" && op !== ">=" && op !== "==" && op !== "=" && !isUpperBoundOp(op)) return false;
    const key = normalizeDegreeKey(req.degree);
    return !!(foodsOfDegreeFn && foodsOfDegreeFn(key).length);
  }

  /** 碟级约束：列出的生食材名里至少有一种数量 ≥ 1（用来排除「两项都烤」） */
  function atLeastOneRawList(dish) {
    return (Array.isArray(dish && dish.atLeastOneRaw) ? dish.atLeastOneRaw : [])
      .map(name => String(name == null ? "" : name).trim())
      .filter(Boolean);
  }

  /**
   * 碟级白名单：dish.only 列出的食材之外，任何一格都不许出现。
   * 与 must 的区别：must 只是「至少要放」，only 是「只能放这些」。
   * 例：{"only": ["晶樱桃","石榴"]} 表示 4 格全部由这两种组成，各至少 1 个。
   */
  function onlyList(dish) {
    const raw = dish && dish.only;
    const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
    return list.map(v => String(v == null ? "" : v).trim()).filter(Boolean);
  }

  /** 该格食材是否在白名单内（按名字或 id 比，短名 baseName / baseId 也认） */
  function slotInOnlyList(item, list) {
    if (!item) return true;
    const ing = item.degrees != null ? item : ingredientFromFood(item);
    if (!ing) return true;
    const keys = [
      String(ing.id || "").trim(),
      String(ing.name || "").trim(),
      String(ing.baseId || "").trim(),
      String(ing.baseName || "").trim()
    ].filter(Boolean);
    return keys.some(key => list.indexOf(key) >= 0);
  }

  /**
   * only 是否满足：白名单里每种都至少 1 格，且没有任何一格在名单外。
   * 未满 4 格时只检查「已放入的都在名单内」，允许后面再补（供预览用）。
   */
  function onlySatisfied(dish, agg) {
    const list = onlyList(dish);
    if (!list.length) return true;
    const slots = (agg && Array.isArray(agg.slots) ? agg.slots : []).filter(Boolean);
    if (!slots.length) return true;
    if (!slots.every(item => slotInOnlyList(item, list))) return false;
    // 未满锅：还可能有空格，够不够放齐由 must 去管
    const filled = agg && agg.filled != null ? !!agg.filled : slots.length >= SLOTS;
    if (!filled) return true;
    return list.every(name => (agg.names && (agg.names[name] || 0)) >= 1);
  }

  function atLeastOneRawSatisfied(dish, names) {
    const list = atLeastOneRawList(dish);
    if (!list.length) return true;
    const preferOrigin = dish && dish.origin != null ? dish.origin : "";
    return list.some(name => nameCount(names, name, preferOrigin) >= 1);
  }

  /** 补格时：若 atLeastOneRaw 尚未满足，且本条 must 的基底在名单里，则强制放生的 */
  function shouldForceRawMust(dish, needName, names) {
    const list = atLeastOneRawList(dish);
    if (!list.length || atLeastOneRawSatisfied(dish, names)) return false;
    const base = parseFormTags(needName).base;
    return !!base && list.indexOf(base) >= 0;
  }

  /** 单道料理是否匹配当前 names/tags（不看槽位是否满 4）。agg 有值时额外校验 only 白名单 */
  function dishMatches(dish, names, tags, agg) {
    if (!dish || (!dish.id && !dish.name)) return false;
    const preferOrigin = dish.origin != null ? dish.origin : "";
    const limits = Array.isArray(dish.limit) ? dish.limit : [];
    if (limits.some(entry => limitHits(entry, names, tags, agg))) return false;
    if (agg && !onlySatisfied(dish, agg)) return false;
    const must = Array.isArray(dish.must) ? dish.must : [];
    if (must.some(entry => !mustSatisfied(entry, names, preferOrigin))) return false;
    if (!atLeastOneRawSatisfied(dish, names)) return false;
    // requires 也支持 except：该度计数时排除名单里的食材
    const requires = Array.isArray(dish.requires) ? dish.requires : [];
    if (requires.some(req => !requireSatisfied(req, tags, agg))) return false;
    return true;
  }

  function priorityOf(dish) {
    return num(dish && dish.priority);
  }

  /**
   * 锅类型。
   * normal / pot（普通烹饪锅）：只出没有 exclusive 的料理。
   * warly（便携烹饪锅）：普通料理 + exclusive: "warly"。
   * 其它 group（如 mushroom_snail_pot）：只出 exclusive 等于该 group 的料理。
   */
  const POT = {
    normal: { key: "normal", name: "普通烹饪锅", warly: false, group: "pot" },
    warly: { key: "warly", name: "便携烹饪锅", warly: true, group: "warly" }
  };

  /** 锅 id → 生产能力 group。模组锅由页面在切换模组/选锅时写入。 */
  let potGroups = { normal: "pot", pot: "pot", warly: "warly" };

  function normalizePotGroup(raw) {
    const group = String(raw == null ? "" : raw).trim();
    if (!group || group === "normal" || group === "pot") return "pot";
    return group;
  }

  function setPotGroups(map) {
    const next = { normal: "pot", pot: "pot", warly: "warly" };
    if (map && typeof map === "object") {
      Object.keys(map).forEach(key => {
        const id = String(key || "").trim();
        if (!id) return;
        next[id] = normalizePotGroup(map[key]);
      });
    }
    potGroups = next;
  }

  function cookGroupOf(pot) {
    const key = String(pot == null ? "" : pot).trim();
    if (!key || key === "normal" || key === "pot") return "pot";
    if (key === "warly") return "warly";
    if (potGroups[key]) return potGroups[key];
    return "pot";
  }

  function exclusiveOf(dish) {
    return String(dish && dish.exclusive != null ? dish.exclusive : "").trim();
  }

  /** 是否为带 exclusive 的专属料理（大厨菜或某口独立锅） */
  function isExclusiveDish(dish) {
    return !!exclusiveOf(dish);
  }

  /** 不能通过烹饪锅合成、只用于图鉴展示 */
  function isNoPotDish(dish) {
    return !!(dish && dish.noPot === true);
  }

  /** 该料理能否在当前锅里出现 */
  function dishAllowedInPot(dish, pot) {
    if (isNoPotDish(dish)) return false;
    const exclusive = exclusiveOf(dish);
    const group = cookGroupOf(pot);
    if (group === "warly") return !exclusive || exclusive === "warly";
    if (group === "pot") return !exclusive;
    return exclusive === group;
  }

  /** 按锅类型过滤料理清单 */
  function dishesForPot(dishes, pot) {
    const list = Array.isArray(dishes) ? dishes : [];
    return list.filter(d => dishAllowedInPot(d, pot));
  }

  function weightOf(dish) {
    const w = num(dish && dish.weight);
    return w > 0 ? w : 1;
  }

  /** 保底料理（潮湿黏糊）：不参与正常匹配，仅在没有其它料理时产出 */
  function isFallbackDish(dish) {
    if (!dish) return false;
    if (dish.fallback === true) return true;
    return String(dish.id || "") === "stickygoo";
  }

  function findFallbackDish(dishes) {
    const list = Array.isArray(dishes) ? dishes : [];
    return list.find(isFallbackDish) || null;
  }

  /**
   * 从匹配列表中取出最高优先级一组（DST GetCandidateRecipes）
   */
  function topPriorityGroup(matched) {
    if (!matched.length) return [];
    const sorted = matched.slice().sort((a, b) => priorityOf(b) - priorityOf(a));
    const top = priorityOf(sorted[0]);
    return sorted.filter(d => priorityOf(d) === top);
  }

  function cookResult(agg, matching, candidates, reason) {
    const totalWeight = candidates.reduce((sum, d) => sum + weightOf(d), 0);
    const wetGoop = reason === "fallback";
    return {
      ok: true,
      reason,
      message: wetGoop
        ? "保底产出：" + (candidates[0].name || candidates[0].id || "潮湿黏糊")
        : (candidates.length === 1
          ? "确定产出：" + (candidates[0].name || candidates[0].id)
          : "同优先级并列 " + candidates.length + " 道，游戏内按权重随机"),
      aggregate: agg,
      matching: matching.slice().sort((a, b) => priorityOf(b) - priorityOf(a)),
      candidates,
      result: candidates.length === 1 ? candidates[0] : null,
      totalWeight,
      chances: candidates.map(d => ({
        dish: d,
        weight: weightOf(d),
        chance: totalWeight > 0 ? weightOf(d) / totalWeight : 0
      })),
      wetGoop
    };
  }

  /** 满锅落到保底时，可能产生列表不收录保底料理 */
  function matchingWithoutFallback(matching) {
    return (Array.isArray(matching) ? matching : []).filter(d => !isFallbackDish(d));
  }

  /**
   * slots: 0–4 个 ingredientFromFood / 基础食物
   * dishes: advanced_food.items
   *
   * 返回：
   *   aggregate  度汇总
   *   matching   全部匹配（含低优先级，给「可能产生」列表用；仅 filled 时有意义）
   *   candidates 最高优先级一组（真正会出锅的候选）
   *   result     唯一候选时直接给出；并列时为 null，看 candidates
   *   wetGoop    满 4 格且落到保底料理（潮湿黏糊）
   */
  function cook(slots, dishes, pot) {
    const agg = aggregate(slots);
    // 先按锅的 group 过滤：普通锅去掉专属菜；独立锅只留对应 exclusive
    const list = dishesForPot(dishes, pot);
    if (!agg.filled) {
      return {
        ok: false,
        reason: "incomplete",
        message: "请放入 " + SLOTS + " 格食材（已放 " + agg.count + "）",
        aggregate: agg,
        matching: [],
        candidates: [],
        result: null,
        chances: [],
        wetGoop: false
      };
    }

    const matching = list.filter(d => !isFallbackDish(d) && dishMatches(d, agg.names, agg.tags, agg));
    const candidates = topPriorityGroup(matching);
    if (candidates.length) {
      return cookResult(agg, matching, candidates, candidates.length === 1 ? "unique" : "tie");
    }

    const fallback = findFallbackDish(list);
    if (fallback) {
      return cookResult(agg, [fallback], [fallback], "fallback");
    }

    return {
      ok: false,
      reason: "wetgoop",
      message: "潮湿黏糊：当前配方没有对应料理",
      aggregate: agg,
      matching: [],
      candidates: [],
      result: null,
      chances: [],
      wetGoop: true
    };
  }

  function exceptListOf(entry) {
    return limitExceptList(entry);
  }

  function mustNeedInfo(entry) {
    if (typeof entry === "string") {
      const key = entry.trim();
      return key ? { key, min: 1 } : null;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry.or)) return null;
    const key = String(entry.name || entry.id || "").trim();
    if (!key) return null;
    const op = String(entry.op || ">=");
    const value = entry.value == null ? 1 : num(entry.value);
    if (op === ">=" || op === "==" || op === "=") return { key, min: Math.max(0, value) };
    if (op === ">") return { key, min: Math.max(0, value) + 1 };
    return null;
  }

  /** D 的这条 must 是否保证 H 的这条 must 计数 */
  function mustNeedCovers(dKey, hKey) {
    const d = parseFormTags(dKey);
    const h = parseFormTags(hKey);
    if (!d.base || d.base !== h.base) return false;
    if (!h.cooked && !h.dried) return !d.cooked && !d.dried;
    if (!d.cooked && !d.dried) return true;
    if (h.cooked && d.cooked) return true;
    if (h.dried && d.dried) return true;
    return false;
  }

  function guaranteedMustCount(dish, needKey, agg) {
    const preferOrigin = dish && dish.origin != null ? dish.origin : "";
    let have = nameCount(agg && agg.names ? agg.names : {}, needKey, preferOrigin);
    const must = Array.isArray(dish && dish.must) ? dish.must : [];
    must.forEach(entry => {
      if (entry && Array.isArray(entry.or)) {
        const mins = entry.or.map(part => {
          const info = mustNeedInfo(part);
          return info && mustNeedCovers(info.key, needKey) ? info.min : 0;
        });
        if (mins.length && mins.every(n => n > 0)) have = Math.max(have, Math.min.apply(null, mins));
        return;
      }
      const info = mustNeedInfo(entry);
      if (info && mustNeedCovers(info.key, needKey)) have = Math.max(have, info.min);
    });
    return have;
  }

  function mustEntryGuaranteed(H, entry, D, agg) {
    if (entry == null) return false;
    if (entry && Array.isArray(entry.or)) {
      return entry.or.some(part => mustEntryGuaranteed(H, part, D, agg));
    }
    const preferH = H && H.origin != null ? H.origin : "";
    if (mustSatisfied(entry, agg && agg.names ? agg.names : {}, preferH)) return true;
    const info = mustNeedInfo(entry);
    if (!info) return false;
    return guaranteedMustCount(D, info.key, agg) >= info.min;
  }

  function requireHasExcept(req) {
    if (!req) return false;
    if (Array.isArray(req.or)) return req.or.some(requireHasExcept);
    return exceptListOf(req).length > 0;
  }

  function dishLimitsDegree(dish, degree) {
    const limits = Array.isArray(dish && dish.limit) ? dish.limit : [];
    return limits.some(entry => {
      if (typeof entry === "string") return normalizeDegreeKey(entry) === degree;
      if (!entry || typeof entry !== "object") return false;
      return normalizeDegreeKey(entry.degree) === degree && !exceptListOf(entry).length;
    });
  }

  function minFromRequire(req, degree) {
    if (!req) return 0;
    if (Array.isArray(req.or)) {
      if (!req.or.length) return 0;
      return Math.min.apply(null, req.or.map(part => minFromRequire(part, degree)));
    }
    if (normalizeDegreeKey(req.degree) !== degree) return 0;
    const op = String(req.op || ">=");
    const value = num(req.value);
    if (op === ">=" || op === "==" || op === "=") return value;
    if (op === ">") return value + 1e-9;
    if (isUpperBoundOp(op)) return 1e-9;
    return 0;
  }

  function maxFromRequire(req, degree) {
    if (!req) return null;
    if (Array.isArray(req.or)) {
      const caps = req.or.map(part => maxFromRequire(part, degree)).filter(v => v != null);
      return caps.length ? Math.max.apply(null, caps) : null;
    }
    if (normalizeDegreeKey(req.degree) !== degree) return null;
    const op = String(req.op || ">=");
    const value = num(req.value);
    if (op === "<=") return value;
    if (op === "<") return value - 1e-9;
    if (op === "==" || op === "=") return value;
    return null;
  }

  function guaranteedMinDegree(D, degree, agg) {
    let min = num(agg && agg.tags ? agg.tags[degree] : 0);
    (Array.isArray(D && D.requires) ? D.requires : []).forEach(req => {
      min = Math.max(min, minFromRequire(req, degree));
    });
    return min;
  }

  function guaranteedMaxDegree(D, degree, agg) {
    if (agg && agg.filled) return num(agg.tags ? agg.tags[degree] : 0);
    let max = Infinity;
    (Array.isArray(D && D.requires) ? D.requires : []).forEach(req => {
      const cap = maxFromRequire(req, degree);
      if (cap != null) max = Math.min(max, cap);
    });
    if (dishLimitsDegree(D, degree)) {
      max = Math.min(max, num(agg && agg.tags ? agg.tags[degree] : 0));
    }
    return max;
  }

  function requireEntryGuaranteed(H, req, D, agg) {
    if (!req) return false;
    if (Array.isArray(req.or)) return req.or.some(part => requireEntryGuaranteed(H, part, D, agg));
    if (req.degree == null) return false;
    if (requireHasExcept(req) || (Array.isArray(D && D.requires) && D.requires.some(requireHasExcept))) {
      return requireSatisfied(req, agg.tags, agg) && !isUpperBoundOp(req.op);
    }
    const key = normalizeDegreeKey(req.degree);
    const op = String(req.op || ">=");
    const value = num(req.value);
    const min = guaranteedMinDegree(D, key, agg);
    const max = guaranteedMaxDegree(D, key, agg);
    if (op === ">=") return min >= value;
    if (op === ">") return min > value;
    if (op === "<=") return min > 0 && max <= value;
    if (op === "<") return min > 0 && max < value;
    if (op === "==" || op === "=") return min >= value && max <= value;
    if (op === "!=") return max < value || min > value;
    return false;
  }

  function limitTargetKey(entry) {
    if (entry == null) return "";
    if (typeof entry === "string") {
      const s = entry.trim();
      const deg = normalizeDegreeKey(s);
      return deg && DEGREE_KEYS.indexOf(deg) >= 0 ? "deg:" + deg : "name:" + s;
    }
    if (typeof entry !== "object") return "";
    const degree = normalizeDegreeKey(entry.degree);
    if (degree) return "deg:" + degree;
    const name = String(entry.name || entry.id || "").trim();
    return name ? "name:" + name : "";
  }

  function limitCovers(dEntry, hEntry) {
    const dKey = limitTargetKey(dEntry);
    const hKey = limitTargetKey(hEntry);
    if (!dKey || dKey !== hKey) return false;
    const dExcept = typeof dEntry === "object" ? exceptListOf(dEntry) : [];
    const hExcept = typeof hEntry === "object" ? exceptListOf(hEntry) : [];
    return dExcept.every(name => hExcept.indexOf(name) >= 0);
  }

  function limitGuaranteed(H, D) {
    const hLimits = Array.isArray(H && H.limit) ? H.limit : [];
    const dLimits = Array.isArray(D && D.limit) ? D.limit : [];
    return hLimits.every(hEntry => dLimits.some(dEntry => limitCovers(dEntry, hEntry)));
  }

  function onlyGuaranteed(H, D) {
    const hOnly = onlyList(H);
    if (!hOnly.length) return true;
    const dOnly = onlyList(D);
    if (!dOnly.length) return false;
    if (dOnly.length !== hOnly.length) return false;
    return hOnly.every(name => dOnly.indexOf(name) >= 0);
  }

  function rawGuaranteed(H, D, agg) {
    const list = atLeastOneRawList(H);
    if (!list.length) return true;
    if (atLeastOneRawSatisfied(H, agg && agg.names ? agg.names : {})) return true;
    if (atLeastOneRawList(D).some(name => list.indexOf(name) >= 0)) return true;
    return list.some(name => guaranteedMustCount(D, name, agg) >= 1);
  }

  /** 当前锅下，D 一旦匹配是否必然让更高优先级的 H 也匹配 */
  function dishMatchImplies(D, H, agg) {
    if (!D || !H) return false;
    if (priorityOf(H) <= priorityOf(D)) return false;
    const must = Array.isArray(H.must) ? H.must : [];
    if (must.some(entry => !mustEntryGuaranteed(H, entry, D, agg))) return false;
    const requires = Array.isArray(H.requires) ? H.requires : [];
    if (requires.some(req => !requireEntryGuaranteed(H, req, D, agg))) return false;
    if (!limitGuaranteed(H, D)) return false;
    if (!onlyGuaranteed(H, D)) return false;
    if (!rawGuaranteed(H, D, agg)) return false;
    return true;
  }

  /**
   * 从预览名单拿掉「当前食材下只要匹配就必被更高优先级盖住」的料理。
   * 推不出来就留下，避免误删还能单独出锅的菜。
   */
  function cullDominated(list, agg, against, ranked) {
    const dishes = Array.isArray(list) ? list : [];
    const pool = Array.isArray(against) && against.length ? against : dishes;
    if (!dishes.length) return [];
    const order = Array.isArray(ranked) && ranked.length
      ? ranked
      : pool.slice().sort((a, b) => priorityOf(b) - priorityOf(a));
    return dishes.filter(D => {
      const pri = priorityOf(D);
      for (let i = 0; i < order.length; i++) {
        const H = order[i];
        if (priorityOf(H) <= pri) break;
        if (dishMatchImplies(D, H, agg)) return false;
      }
      return true;
    });
  }

  /** 未满 4 格时：哪些料理「目前条件尚未被打破」，供预览（must/requires 已满足的部分 + 未踩 limit） */
  function previewPossible(slots, dishes, pot, options) {
    const agg = aggregate(slots);
    const list = dishesForPot(dishes, pot);
    const playable = list.filter(d => !isFallbackDish(d));
    if (!agg.count) return { aggregate: agg, dishes: playable.slice() };
    if (agg.filled) {
      const r = cook(slots, dishes, pot);
      // 保底料理（潮湿黏糊 / 失败药剂）不进「可能产生」列表
      return { aggregate: agg, dishes: matchingWithoutFallback(r.matching) };
    }

    // 未满锅：limit 已踩中的排除；must/requires 只检查「已有量是否已超过失败」——
    // 宽松预览：当前 tags/names 不违反 limit，且已有 must 计数不超过需求失败的反向（即已放入的指名不冲突）
    // 保底料理不进预览，避免每锅都挂着潮湿黏糊或失败药剂
    const loose = playable.filter(dish => {
      const limits = Array.isArray(dish.limit) ? dish.limit : [];
      if (limits.some(entry => limitHits(entry, agg.names, agg.tags))) return false;
      // 已有格子踩到 only 白名单外的食材，这道就不可能了
      if (!onlySatisfied(dish, agg)) return false;
      // 已放入的度若某 requires 用 < / <= 且已经超标，则不可能；度为 0 仍可后续补上（隐含 >0 不在此提前排除）
      const requires = Array.isArray(dish.requires) ? dish.requires : [];
      if (requires.some(req => requirePreviewBroken(req, agg.tags))) return false;
      return true;
    });
    const kept = options && options.skipDominate ? loose : cullDominated(loose, agg);
    return {
      aggregate: agg,
      dishes: kept.slice().sort((a, b) => priorityOf(b) - priorityOf(a))
    };
  }

  /**
   * 筛选条件过滤。wantKeys 为 WANT 的 key 数组；多选为且（同时满足）。
   * 自定义阈值：options.healMin 默认 10，options.sanityMin 默认 10
   */
  function filterWanted(dishes, wantKeys, options) {
    const opts = options || {};
    const healMin = opts.healMin == null ? 10 : num(opts.healMin);
    const sanityMin = opts.sanityMin == null ? 10 : num(opts.sanityMin);
    const keys = Array.isArray(wantKeys) ? wantKeys : [];
    if (!keys.length) return Array.isArray(dishes) ? dishes.slice() : [];

    const tests = {
      heal: d => num(d.health) > healMin,
      sanityUp: d => num(d.sanity) > sanityMin,
      healthDown: d => num(d.health) < 0,
      sanityDown: d => num(d.sanity) < 0,
      special: WANT.special.test,
      nonfood: isNonFoodDish
    };

    return (Array.isArray(dishes) ? dishes : []).filter(dish =>
      keys.every(key => typeof tests[key] === "function" && tests[key](dish))
    );
  }

  /** 只有一种度（且该度 > 0）的食材，适合做举例/填充 */
  function isPureDegree(ing) {
    if (!ing || !ing.degrees) return false;
    const keys = Object.keys(ing.degrees).filter(k => num(ing.degrees[k]) > 0);
    return keys.length === 1;
  }

  function pureDegreeKey(ing) {
    if (!isPureDegree(ing)) return "";
    return Object.keys(ing.degrees).find(k => num(ing.degrees[k]) > 0) || "";
  }

  /** 每种度取清单里第一个「纯单度」食材 */
  function puresByDegree(pool) {
    const map = {};
    pool.forEach(ing => {
      const key = pureDegreeKey(ing);
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(ing);
    });
    return map;
  }

  function dishIdOf(dish) {
    if (!dish) return "";
    if (dish.id != null && String(dish.id).trim()) return String(dish.id).trim();
    return String(dish.name || "").trim();
  }

  function slotsMakeDish(slots, dish, allDishes, pot) {
    const list = Array.isArray(allDishes) && allDishes.length ? allDishes : [dish];
    const check = cook(slots, list, pot);
    if (!check.ok) return false;
    return check.candidates.some(d => dishIdOf(d) === dishIdOf(dish));
  }

  /**
   * 在已有格子上补料，不替换已放入的食材。
   * 必用、度要求都在符合条件的食材里随机挑。
   * 都满足后，随机选一种不在 limit 里、优先锅里还没有的度，再用该度的食材随机填满空格。
   */
  function supplementFill(dish, existing, foods) {
    const slots = [null, null, null, null];
    (Array.isArray(existing) ? existing : []).slice(0, SLOTS).forEach((item, i) => {
      slots[i] = item || null;
    });
    if (!dish) return { slots };
    const preferOrigin = dish.origin != null ? dish.origin : "";
    const pool = (Array.isArray(foods) ? foods : []).map(ingredientFromFood).filter(Boolean);
    const pureGroups = puresByDegree(pool);
    const limits = Array.isArray(dish.limit) ? dish.limit : [];
    const limitedDegrees = {};
    limits.forEach(entry => {
      const raw = typeof entry === "string" ? entry : (entry && entry.degree);
      const key = normalizeDegreeKey(raw);
      if (key) limitedDegrees[key] = true;
    });

    function blocked(ing) {
      if (!ing) return true;
      const names = {};
      names[ing.id] = 1;
      if (ing.name !== ing.id) names[ing.name] = 1;
      return limits.some(entry => limitHits(entry, names, ing.degrees || {}));
    }

    function place(ing) {
      const i = slots.findIndex(slot => !slot);
      if (i < 0 || !ing || blocked(ing)) return false;
      slots[i] = ing;
      return true;
    }

    function foodsOfDegree(key) {
      const group = (pureGroups[key] || []).filter(ing => !blocked(ing));
      if (group.length) return group;
      return pool.filter(ing => !blocked(ing) && num((ing.degrees || {})[key]) > 0);
    }

    function mustHits(needName) {
      return pool.filter(ing => !blocked(ing) && ingredientMatchesMust(ing, needName, preferOrigin));
    }

    function resolveRandomMust(entry) {
      if (entry && Array.isArray(entry.or)) {
        const names = aggregate(slots).names;
        if (entry.or.some(part => mustSatisfied(part, names, preferOrigin))) return null;
        const options = entry.or.filter(part => {
          const name = mustNeedName(part);
          return !!name && mustHits(name).length;
        });
        return pickOne(options.length ? options : entry.or);
      }
      return entry;
    }

    function placeRandom(group) {
      if (!group || !group.length) return false;
      const fresh = group.filter(ing => !slots.some(slot => slot && (slot.id || slot.name) === (ing.id || ing.name)));
      return place(pickOne(fresh.length ? fresh : group));
    }

    const must = Array.isArray(dish.must) ? dish.must : [];
    must.forEach(entry => {
      const target = resolveRandomMust(entry);
      const needName = mustNeedName(target);
      if (!needName) return;
      const forceRaw = shouldForceRawMust(dish, needName, aggregate(slots).names);
      const pickName = forceRaw ? parseFormTags(needName).base : needName;
      const bases = forceRaw
        ? pool.filter(ing => !blocked(ing) && ingredientMatchesMust(ing, pickName, preferOrigin))
        : mustHits(needName);
      let guard = 0;
      while (!mustSatisfied(target, aggregate(slots).names, preferOrigin) && slots.some(slot => !slot) && guard < SLOTS) {
        guard += 1;
        if (!bases.length) break;
        const base = pickOne(bases);
        const shaped = forceRaw ? base : pickShapeForMust(base, needName);
        if (!place(shaped)) break;
      }
    });

    const requires = Array.isArray(dish.requires) ? dish.requires : [];
    requires.forEach(req => {
      const target = resolveRequireEntry(req, aggregate(slots).tags, part => requireCanFill(part, foodsOfDegree), aggregate(slots));
      if (!target || target.degree == null) return;
      const op = String(target.op || ">=");
      if (op !== ">" && op !== ">=" && op !== "==" && op !== "=" && !isUpperBoundOp(op)) return;
      const key = normalizeDegreeKey(target.degree);
      const group = foodsOfDegree(key);
      let guard = 0;
      while (!requireSatisfied(target, aggregate(slots).tags, aggregate(slots)) && slots.some(slot => !slot) && guard < SLOTS) {
        guard += 1;
        const tags = aggregate(slots).tags;
        const fits = group.filter(ing => requireAllowsAdd(target, tags, (ing.degrees || {})[key]));
        if (!fits.length || !placeRandom(fits)) break;
      }
    });

    const agg = aggregate(slots);
    const unmet = must.some(entry => !mustSatisfied(entry, agg.names, preferOrigin))
      || !atLeastOneRawSatisfied(dish, agg.names)
      || requires.some(req => !requireSatisfied(req, agg.tags, agg));
    if (!unmet && slots.some(slot => !slot)) {
      const usable = DEGREE_KEYS.filter(key => !limitedDegrees[key] && foodsOfDegree(key).length);
      const fresh = usable.filter(key => !(agg.tags[key] > 0));
      const key = pickOne(fresh.length ? fresh : usable);
      const group = key ? foodsOfDegree(key) : [];
      let guard = 0;
      while (group.length && slots.some(slot => !slot) && guard < SLOTS) {
        guard += 1;
        if (!placeRandom(group)) break;
      }
    }
    return { slots };
  }

  /**
   * 为料理生成示例填锅。优先用「只有一种度」的食材；must 仍按名字找。
   * foods 可含 hide:true 的原料；调用方应已去掉 plantOnly / noCook。
   */
  function sampleFill(dish, foods, allDishes, variant) {
    if (!dish) return { ok: false, slots: [], message: "未选择料理" };
    const preferOrigin = dish.origin != null ? dish.origin : "";
    const reqIndex = variant && typeof variant === "object" ? (Number(variant.reqIndex) || 0) : (Number(variant) || 0);
    const fillerIndex = variant && typeof variant === "object" ? (Number(variant.fillerIndex) || 0) : (Number(variant) || 0);
    const pool = (Array.isArray(foods) ? foods : [])
      .map(ingredientFromFood)
      .filter(Boolean);
    if (!pool.length) return { ok: false, slots: [], message: "没有基础食物数据" };

    const pureGroups = puresByDegree(pool);
    const slots = [];

    const push = ing => {
      if (!ing || slots.length >= SLOTS) return false;
      slots.push(ing);
      return true;
    };

    const blocked = ing => {
      const limits = Array.isArray(dish.limit) ? dish.limit : [];
      const names = {};
      const tags = Object.assign({}, ing.degrees);
      names[ing.id] = 1;
      if (ing.name !== ing.id) names[ing.name] = 1;
      return limits.some(entry => limitHits(entry, names, tags));
    };

    const must = Array.isArray(dish.must) ? dish.must : [];
    must.forEach(entry => {
      const target = resolveMustEntry(entry, aggregate(slots).names, part => {
        const name = mustNeedName(part);
        return !!name && pool.some(ing => !blocked(ing) && ingredientMatchesMust(ing, name, preferOrigin));
      }, preferOrigin);
      const needName = mustNeedName(target);
      if (!needName) return;
      const need = target && typeof target === "object" && target.value != null ? Math.ceil(num(target.value)) : 1;
      for (let n = 0; n < need && slots.length < SLOTS; n++) {
        const forceRaw = shouldForceRawMust(dish, needName, aggregate(slots).names);
        const pickName = forceRaw ? parseFormTags(needName).base : needName;
        const baseHit = pool.find(ing => !blocked(ing) && ingredientMatchesMust(ing, pickName, preferOrigin));
        const hit = forceRaw ? baseHit : pickShapeForMust(baseHit, needName);
        if (hit) push(hit);
      }
    });

    const requires = Array.isArray(dish.requires) ? dish.requires : [];
    requires.forEach(req => {
      const ofDeg = key => {
        const pure = (pureGroups[key] || []).filter(ing => !blocked(ing));
        if (pure.length) return pure;
        return pool.filter(ing => !blocked(ing) && num((ing.degrees || {})[key]) > 0);
      };
      const target = resolveRequireEntry(req, aggregate(slots).tags, part => requireCanFill(part, ofDeg), aggregate(slots));
      if (!target || target.degree == null || slots.length >= SLOTS) return;
      const key = normalizeDegreeKey(target.degree);
      const group = (pureGroups[key] || []).filter(ing => !blocked(ing));
      const mixed = pool.filter(ing => !blocked(ing) && num((ing.degrees || {})[key]) > 0);
      let guard = 0;
      while (!requireSatisfied(target, aggregate(slots).tags, aggregate(slots)) && slots.length < SLOTS && guard < SLOTS) {
        guard += 1;
        const tags = aggregate(slots).tags;
        const cands = (group.length ? group : mixed).filter(ing =>
          requireAllowsAdd(target, tags, (ing.degrees || {})[key])
        );
        if (!cands.length) break;
        const pick = group.length
          ? cands[Math.min(reqIndex, cands.length - 1)]
          : cands[0];
        if (!pick || !push(pick)) break;
      }
    });

    const fillerOrder = [
      "inedible", "ice", "veg", "fruit", "meat", "egg", "sweetener", "dairy",
      "fish", "monster", "magic", "fat", "seed", "decoration", "dried", "precook"
    ];
    const fillerCands = [];
    const pushCand = ing => {
      if (!ing || blocked(ing) || fillerCands.indexOf(ing) >= 0) return;
      fillerCands.push(ing);
    };
    fillerOrder.forEach(key => (pureGroups[key] || []).forEach(pushCand));
    pool.forEach(pushCand);
    const filler = fillerCands.length
      ? fillerCands[Math.min(fillerIndex, fillerCands.length - 1)]
      : null;
    while (slots.length < SLOTS) {
      if (!filler) break;
      push(filler);
    }

    if (slots.length < SLOTS) {
      return { ok: false, slots, message: "无法为该料理凑满 4 格示例配方（基础食物不足或全被 limit）" };
    }

    const ok = slotsMakeDish(slots, dish, allDishes);
    const check = cook(slots, Array.isArray(allDishes) && allDishes.length ? allDishes : [dish]);
    return {
      ok,
      slots,
      message: ok
        ? "示例配方"
        : (check.ok
          ? "示例被更高优先级挤掉：" + (check.candidates[0].name || "")
          : (check.message || "示例未匹配"))
    };
  }

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function pickOne(list) {
    if (!list || !list.length) return null;
    return list[Math.floor(Math.random() * list.length)];
  }

  /**
   * 随机凑一条 4 格配方。
   * 必用按名字放；度要求在该度的可选食材里随机挑。
   * 都满足后，空格从所有不在 limit 里的纯单度食材里随机再配。
   */
  function randomFill(dish, foods) {
    const slots = [];
    if (!dish) return slots;
    const preferOrigin = dish.origin != null ? dish.origin : "";
    const pool = (Array.isArray(foods) ? foods : []).map(ingredientFromFood).filter(Boolean);
    if (!pool.length) return slots;
    const pureGroups = puresByDegree(pool);
    const limits = Array.isArray(dish.limit) ? dish.limit : [];
    const limitedDegrees = {};
    limits.forEach(entry => {
      const raw = typeof entry === "string" ? entry : (entry && entry.degree);
      const key = normalizeDegreeKey(raw);
      if (key) limitedDegrees[key] = true;
    });

    function blocked(ing) {
      if (!ing) return true;
      const names = {};
      names[ing.id] = 1;
      if (ing.name !== ing.id) names[ing.name] = 1;
      return limits.some(entry => limitHits(entry, names, ing.degrees || {}));
    }

    function ofDegree(key, allowMixed) {
      const pure = (pureGroups[key] || []).filter(ing => !blocked(ing));
      if (pure.length || !allowMixed) return pure;
      return pool.filter(ing => !blocked(ing) && num((ing.degrees || {})[key]) > 0);
    }

    function push(ing) {
      if (!ing || slots.length >= SLOTS) return false;
      slots.push(ing);
      return true;
    }

    const must = Array.isArray(dish.must) ? dish.must : [];
    must.forEach(entry => {
      const target = resolveMustEntry(entry, aggregate(slots).names, part => {
        const name = mustNeedName(part);
        return !!name && pool.some(ing => !blocked(ing) && ingredientMatchesMust(ing, name, preferOrigin));
      }, preferOrigin);
      const needName = mustNeedName(target);
      if (!needName) return;
      const forceRaw = shouldForceRawMust(dish, needName, aggregate(slots).names);
      const pickName = forceRaw ? parseFormTags(needName).base : needName;
      const bases = pool.filter(ing => !blocked(ing) && ingredientMatchesMust(ing, pickName, preferOrigin));
      const need = target && typeof target === "object" && target.value != null ? Math.max(1, Math.ceil(num(target.value))) : 1;
      for (let n = 0; n < need && slots.length < SLOTS; n++) {
        const base = pickOne(bases);
        if (!base) break;
        push(forceRaw ? base : pickShapeForMust(base, needName));
      }
    });

    const requires = Array.isArray(dish.requires) ? dish.requires : [];
    requires.forEach(req => {
      const target = resolveRequireEntry(req, aggregate(slots).tags, part => requireCanFill(part, key => ofDegree(key, true)), aggregate(slots));
      if (!target || target.degree == null) return;
      const op = String(target.op || ">=");
      if (op !== ">" && op !== ">=" && op !== "==" && op !== "=" && !isUpperBoundOp(op)) return;
      const key = normalizeDegreeKey(target.degree);
      const group = ofDegree(key, true);
      let guard = 0;
      while (!requireSatisfied(target, aggregate(slots).tags, aggregate(slots)) && slots.length < SLOTS && guard < SLOTS) {
        guard += 1;
        const tags = aggregate(slots).tags;
        const fits = group.filter(ing => requireAllowsAdd(target, tags, (ing.degrees || {})[key]));
        if (!fits.length || !push(pickOne(fits))) break;
      }
    });

    const agg = aggregate(slots);
    const unmet = must.some(entry => !mustSatisfied(entry, agg.names, preferOrigin))
      || !atLeastOneRawSatisfied(dish, agg.names)
      || requires.some(req => !requireSatisfied(req, agg.tags, agg));
    if (unmet) return slots;

    let bag = [];
    DEGREE_KEYS.forEach(key => {
      if (limitedDegrees[key]) return;
      ofDegree(key, false).forEach(ing => {
        if (bag.indexOf(ing) < 0) bag.push(ing);
      });
    });
    bag = shuffle(bag);
    let guard = 0;
    while (slots.length < SLOTS && bag.length && guard < SLOTS * bag.length) {
      guard += 1;
      const fresh = bag.filter(ing => !slots.some(slot => (slot.id || slot.name) === (ing.id || ing.name)));
      push(pickOne(fresh.length ? fresh : bag));
    }
    return slots;
  }

  /**
   * 料理详情底部的可实现举例。每次随机配几条不同配方，只保留真正能做出该料理的结果。
   */
  function recipeKey(slots) {
    return (Array.isArray(slots) ? slots : []).map(slot => slot.id || slot.name).slice().sort().join("\0");
  }

  function exampleRecipes(dish, foods, allDishes, options) {
    if (isNoPotDish(dish)) return { recipes: [], note: "该料理不能通过烹饪锅合成", fresh: 0 };
    const note = "以下为随机举例，不是全部可行配方。";
    const pool = (Array.isArray(foods) ? foods : []).map(ingredientFromFood).filter(Boolean);
    if (!pool.length) return { recipes: [], note: "没有基础食物数据", fresh: 0 };
    const want = Math.max(1, Math.floor(num(options && options.want)) || 2);
    const blocked = {};
    const exclude = options && options.exclude;
    if (exclude && typeof exclude === "object") {
      Object.keys(exclude).forEach(key => { if (exclude[key]) blocked[key] = true; });
    }

    const pot = options && options.pot;
    function gather(skip, limit) {
      const found = [];
      const seen = Object.assign({}, skip);
      for (let i = 0; i < 96 && found.length < limit; i++) {
        const slots = randomFill(dish, foods);
        if (!slots || slots.length < SLOTS) continue;
        if (!slotsMakeDish(slots, dish, allDishes, pot)) continue;
        const key = recipeKey(slots);
        if (seen[key]) continue;
        seen[key] = true;
        found.push({
          slots,
          names: slots.map(slot => slot.name || slot.id),
          ok: true,
          message: "示例配方"
        });
      }
      return found;
    }

    const fresh = gather(blocked, want);
    const recipes = fresh.slice();
    if (recipes.length < want && Object.keys(blocked).length) {
      const already = {};
      recipes.forEach(rec => { already[recipeKey(rec.slots)] = true; });
      gather(already, want - recipes.length).forEach(rec => recipes.push(rec));
    }
    if (!recipes.length) return { recipes: [], note: "暂无示例配方", fresh: 0 };
    return { recipes, note, fresh: fresh.length };
  }

  return {
    SLOTS,
    DEGREE_KEYS,
    WANT,
    isNonFoodDish,
    num,
    useFoods,
    ingredientFromFood,
    aggregate,
    dishMatches,
    requireSatisfied,
    isFallbackDish,
    findFallbackDish,
    cook,
    previewPossible,
    cullDominated,
    dishMatchImplies,
    filterWanted,
    isPureDegree,
    sampleFill,
    supplementFill,
    exampleRecipes,
    priorityOf,
    POT,
    setPotGroups,
    cookGroupOf,
    isExclusiveDish,
    isNoPotDish,
    dishAllowedInPot,
    dishesForPot,
    onlyList,
    onlySatisfied,
    weightOf,
    topPriorityGroup
  };
});
