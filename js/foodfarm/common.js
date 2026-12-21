/**
 * 烹饪「度」（锅匹配）。颜色见 css/common-tags.css、rules/foodfarmrules.html。
 * 与 FOOD_TYPES 无关：度管锅，foodtype 管谁能吃。
 */
const FOOD_DEGREES = {
  meat: { key: "meat", name: "肉度", color: "#c2185b" },
  veg: { key: "veg", name: "蔬菜度", color: "#7dce7a" },
  fruit: { key: "fruit", name: "水果度", color: "#ff9b9b" },
  fish: { key: "fish", name: "鱼度", color: "#6d93ad" },
  egg: { key: "egg", name: "蛋度", color: "#e8c4a8" },
  sweetener: { key: "sweetener", name: "甜味剂度", color: "#ffb6c1" },
  monster: { key: "monster", name: "怪物度", color: "#c084fc" },
  dairy: { key: "dairy", name: "乳制品度", color: "#cfc8b4" },
  ice: { key: "ice", name: "冰度", color: "#8ec8f0" },
  inedible: { key: "inedible", name: "不可食用度", color: "#9a9a9a" },
  magic: { key: "magic", name: "魔法度", color: "#9b6bff" },
  fat: { key: "fat", name: "油脂度", color: "#e6b85c" },
  seed: { key: "seed", name: "种子度", color: "#a3c96b" },
  decoration: { key: "decoration", name: "装饰度", color: "#d4a0c8" },
  dried: { key: "dried", name: "干货度", color: "#b08968" },
  precook: { key: "precook", name: "预处理度", color: "#7eb8a8" }
};

function normalizeDegreeKey(key) {
  if (key == null || key === "") return "";
  return String(key).trim();
}

/** 肥料：与 wormwood 的 brown / grey / lightblue 同色 */
const FERTILIZER_TAGS = {
  manure: { key: "manure", name: "粪肥", color: "#d4925a", alias: "brown" },
  compost: { key: "compost", name: "堆肥", color: "#c5c5c5", alias: "grey" },
  formula: { key: "formula", name: "催长剂", color: "#b3e5ff", alias: "lightblue" }
};

/**
 * 食用类型（谁能吃）。基础食物 / 料理共用。
 * 写法：只有一个写 foodtype；多个写 foodtype + foodtype2 + foodtype3…
 * 或 foodtype1 + foodtype2…（写了 foodtype1 就必须有 foodtype2）。
 * 与烹饪「度」无关。
 */
const FOOD_TYPES = {
  veggie: { key: "veggie", name: "素食" },
  generic: { key: "generic", name: "通用" },
  meat: { key: "meat", name: "肉" },
  elemental: { key: "elemental", name: "元素" },
  gears: { key: "gears", name: "齿轮" },
  horrible: { key: "horrible", name: "可怕" },
  insect: { key: "insect", name: "昆虫" },
  seeds: { key: "seeds", name: "种子" },
  berry: { key: "berry", name: "浆果" },
  raw: { key: "raw", name: "生的" },
  burnt: { key: "burnt", name: "烧焦的" },
  nitre: { key: "nitre", name: "硝石" },
  roughage: { key: "roughage", name: "粗食" },
  wood: { key: "wood", name: "木制" },
  goodies: { key: "goodies", name: "好东西" },
  monster: { key: "monster", name: "怪物" },
  moonshard: { key: "moonshard", name: "月亮碎片" },
  miasma: { key: "miasma", name: "瘴气" },
  /** 不是给吃的东西，但不属于「非食物」：still 有食用类型，只是其它用途 */
  other: { key: "other", name: "其他" }
};

const MOD_CACHE_KEY = "foodfarm.mods";
const APP_ROOT = window.APP_ROOT || "../";

const DATA = {
  food: { items: [] },
  cook: { items: [] },
  mod: null,
  enabledTags: []
};

function $(id) {
  return document.getElementById(id);
}

function asset(path) {
  if (!path) return path;
  if (/^(?:https?:|data:|\/)/i.test(path)) return path;
  return APP_ROOT + String(path).replace(/^\.\//, "");
}

function escapeHTML(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 写不上的字段固定占位，页面原样显示，不追加「天」「%」等单位 */
const PENDING_VALUE = "【待确定】";

function isPendingValue(value) {
  return String(value == null ? "" : value).trim() === PENDING_VALUE;
}

/** spoilDays：数字是天数；「永久」不腐烂；【待确定】原样显示。空值不展示。 */
function spoilLabel(value) {
  if (value == null || value === "") return "";
  const text = String(value).trim();
  if (!text) return "";
  if (text === "永久" || isPendingValue(text)) return text;
  if (!Number.isFinite(Number(text))) return text;
  return text + " 天";
}

async function loadJson(path) {
  const res = await fetch(asset(path));
  if (!res.ok) throw new Error(path + " " + res.status);
  const text = await res.text();
  if (!String(text || "").trim()) return {};
  return JSON.parse(text);
}

function foodItems() {
  return Array.isArray(DATA.food && DATA.food.items) ? DATA.food.items : [];
}

function cookItems() {
  return Array.isArray(DATA.cook && DATA.cook.items) ? DATA.cook.items : [];
}

/** 钓鱼区域：键写在 fishing.areas 里。water 标明淡水(fresh) / 海(sea) */
const FISH_AREAS = {
  pond: { key: "pond", name: "池塘", water: "fresh" },
  mossy_pond: { key: "mossy_pond", name: "苔藓池塘", water: "fresh" },
  cherry_pond: { key: "cherry_pond", name: "樱花池塘", water: "fresh" },
  beach: { key: "beach", name: "海滨", water: "sea" },
  shallow: { key: "shallow", name: "浅海", water: "sea" },
  ocean: { key: "ocean", name: "中层海", water: "sea" },
  deep: { key: "deep", name: "深海", water: "sea" },
  dangerous: { key: "dangerous", name: "危险海域", water: "sea" },
  waterlogged: { key: "waterlogged", name: "水中木", water: "sea" }
};

const FISH_SEASONS = {
  spring: { key: "spring", name: "春" },
  summer: { key: "summer", name: "夏" },
  autumn: { key: "autumn", name: "秋" },
  winter: { key: "winter", name: "冬" }
};

/** 鱼类标识：fish === true，或字符串 "fish" */
function isFishItem(entry) {
  if (!entry) return false;
  if (entry.fish === true) return true;
  return String(entry.fish || "").trim().toLowerCase() === "fish";
}

function fishItems() {
  return foodItems().filter(item => item && (item.id || item.name) && isFishItem(item));
}

function fishAreaLabel(key) {
  const conf = FISH_AREAS[String(key || "").trim()];
  return (conf && conf.name) || String(key || "");
}

function fishSeasonLabel(key) {
  const conf = FISH_SEASONS[String(key || "").trim()];
  return (conf && conf.name) || String(key || "");
}

function fishingInfo(entry) {
  const raw = entry && entry.fishing;
  return raw && typeof raw === "object" ? raw : {};
}

function fishAreasOf(entry) {
  const areas = fishingInfo(entry).areas;
  return (Array.isArray(areas) ? areas : []).map(String).filter(Boolean);
}

/** 展示用：未写区域时提示不指定特殊区域 */
function fishAreasText(entry) {
  const list = fishAreasOf(entry).map(fishAreaLabel).filter(Boolean);
  if (!list.length) return "不指定特殊区域";
  return list.join("、");
}

/**
 * 水类别：fresh 淡水鱼 / sea 海鱼。
 * 只要任一区域是淡水就是淡水鱼；没写区域（有特殊生成机制）按海鱼处理。
 */
function fishWaterKind(entry) {
  const areas = fishAreasOf(entry);
  if (!areas.length) return "sea";
  const kinds = areas.map(key => (FISH_AREAS[key] && FISH_AREAS[key].water) || "").filter(Boolean);
  if (!kinds.length) return "sea";
  return kinds.includes("fresh") ? "fresh" : "sea";
}

/** 水类别中文名：淡水鱼 / 海鱼 */
function fishWaterLabel(entry) {
  return fishWaterKind(entry) === "fresh" ? "淡水鱼" : "海鱼";
}

/** 归一化 drops：支持数组，或单个对象/字符串 */
function normalizeDropsList(raw) {
  if (raw == null || raw === "") return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === "string" || typeof raw === "object") return [raw];
  return [];
}

/** 取 drops 原值；未写字段返回 undefined；显式 null 保留为 null */
function dropsRaw(entry) {
  if (!entry || typeof entry !== "object") return undefined;
  if (Object.prototype.hasOwnProperty.call(entry, "drops")) return entry.drops;
  const info = entry.fishing;
  if (info && typeof info === "object" && Object.prototype.hasOwnProperty.call(info, "drops")) {
    return info.drops;
  }
  return undefined;
}

/**
 * 掉落：条目顶层 drops（普通食物、之后怪物等通用）。
 * 鱼类若只写在 fishing.drops 里也认，兼容旧数据。
 * 显式 null / 未写字段 → 空数组（列表用）；展示请用 dropsDisplay。
 */
function dropsOf(entry) {
  const raw = dropsRaw(entry);
  if (raw == null) return [];
  return normalizeDropsList(raw);
}

function fishDropsOf(entry) {
  return dropsOf(entry);
}

function fishSeasonsOf(entry) {
  const seasons = fishingInfo(entry).seasons;
  const list = (Array.isArray(seasons) ? seasons : []).map(String).filter(Boolean);
  if (!list.length) return ["spring", "summer", "autumn", "winter"];
  return list;
}

/**
 * 展示用：
 * - 不写 seasons 或写空数组（或四季齐全）→ 「四季皆可遇见」
 * - 只写了某些季节 → 列出这些季节（春、夏…）
 */
function fishSeasonsText(entry) {
  const list = fishSeasonsOf(entry);
  const all = ["spring", "summer", "autumn", "winter"];
  if (list.length === 4 && all.every(key => list.indexOf(key) >= 0)) return "四季皆可遇见";
  return list.map(fishSeasonLabel).filter(Boolean).join("、");
}

function fishEventsOf(entry) {
  const events = fishingInfo(entry).events;
  return (Array.isArray(events) ? events : []).map(String).filter(Boolean);
}

function fishWeightRange(entry) {
  const info = fishingInfo(entry);
  const weight = info.weight && typeof info.weight === "object" ? info.weight : null;
  const min = weight && weight.min != null ? Number(weight.min) : (info.weightMin != null ? Number(info.weightMin) : NaN);
  const max = weight && weight.max != null ? Number(weight.max) : (info.weightMax != null ? Number(info.weightMax) : NaN);
  return {
    min: Number.isFinite(min) ? min : null,
    max: Number.isFinite(max) ? max : null
  };
}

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

/**
 * 掉落项的「重量档位」：读 drop.basic。
 * - { weight: "min" | "max" } → 返回 "min" / "max"，按重量区间切分
 * - "weight"（字符串简写）    → 返回 "weight"，按该鱼的掉落顺序自动分 min/max
 * - "total"  → 独立概率，不参与归一化
 * - "extra"  → 额外掉落，概率独立
 * 返回 "" 表示没有 basic 字段。
 */
function dropBasicKind(drop) {
  if (!drop || typeof drop !== "object") return "";
  const basic = drop.basic;
  if (basic == null) return "";
  if (typeof basic === "string") {
    const s = basic.trim().toLowerCase();
    if (s === "total" || s === "extra" || s === "weight") return s;
    return "";
  }
  if (typeof basic === "object") {
    const w = String(basic.weight == null ? "" : basic.weight).trim().toLowerCase();
    if (w === "min" || w === "max") return w;
    if (w === "total" || w === "extra") return w;
  }
  return "";
}

/** 「重量档位」：只认 basic.weight 的 min / max（给区间计算用） */
function dropWeightSlot(drop) {
  const kind = dropBasicKind(drop);
  return kind === "min" || kind === "max" ? kind : "";
}

/**
 * 把某条鱼（或怪物）所有 basic 掉落收集起来，按概率之和归一化。
 * 返回 { total, ratioOf(drop) }；ratioOf 给出该掉落占basic掉落总概率的比例。
 * - 概率加起来正好是 1 时，比例就是它自身的概率
 * - 不是 1 时按 total 归一化（例如 0.5+0.2=0.7 → 0.714 / 0.286）
 * - basic 为 "total"/"extra" 的不参与归一化
 */
/**
 * 分组归一化：drops 里的 chance 只在同一 group 内互相归一。
 * - 写了 group 的进对应组；没写 group 的都算第 1 组（旧数据自动迁移）
 * - 概率加起来正好是 1 时，比例就是它自身的概率
 * - 不是 1 时按该组 total 归一化（例如 0.5+0.2=0.7 → 0.714 / 0.286）
 * - basic 为 "total"/"extra" 的不参与归一化
 * 返回函数：ratioOf(drop) 给出该掉落在其组内的占比。
 */
function dropGroupKey(drop) {
  if (!drop || typeof drop !== "object") return 1;
  const g = drop.group;
  if (g == null || g === "") return 1;
  const n = Number(g);
  return Number.isFinite(n) ? n : String(g);
}

function basicDropRatios(owner) {
  const list = dropsOf(owner).filter(d => d && typeof d === "object");
  const basicDrops = list.filter(d => {
    const kind = dropBasicKind(d);
    return kind === "min" || kind === "max";
  });
  // 按 group 汇总概率与条目数
  const groupTotals = new Map();
  const groupCounts = new Map();
  basicDrops.forEach(d => {
    const key = dropGroupKey(d);
    const c = d.chance != null ? Number(d.chance) : 0;
    const add = Number.isFinite(c) && c > 0 ? c : 0;
    groupTotals.set(key, (groupTotals.get(key) || 0) + add);
    groupCounts.set(key, (groupCounts.get(key) || 0) + 1);
  });
  return {
    basicDrops,
    groupTotal(key) { return groupTotals.get(key) || 0; },
    groupCount(key) { return groupCounts.get(key) || 0; },
    ratioOf(drop) {
      if (!drop || typeof drop !== "object") return null;
      const kind = dropBasicKind(drop);
      if (kind !== "min" && kind !== "max") return null;
      const key = dropGroupKey(drop);
      const count = groupCounts.get(key) || 0;
      if (!count) return null;
      // 同组内只有 1 项 weight 掉落：它的 chance 强制按 1 算（占满整个重量区间）
      if (count < 2) return 1;
      const total = groupTotals.get(key) || 0;
      if (!(total > 0)) return null;
      const c = drop.chance != null ? Number(drop.chance) : 0;
      if (!(Number.isFinite(c) && c > 0)) return null;
      return c / total;
    }
  };
}

/**
 * 按概率把重量区间切成若干段，算出该掉落对应的那一段。
 * 概率在同 group 内归一化后，依次从最小端（min 档）/ 最大端（max 档）切。
 * 例：口水鱼 31.15–49.2，小鱼块 70% min → 31.15–43.785；生鱼肉 30% max → 43.785–49.2。
 * 返回 { min, max } 或 null（无重量数据 / 无数值可算）。
 */
function dropWeightRange(fish, drop) {
  const slot = dropWeightSlot(drop);
  if (!slot) return null;
  const range = fishWeightRange(fish);
  if (range.min == null || range.max == null) return null;
  const span = range.max - range.min;
  if (!(span > 0)) return null;

  const ratios = basicDropRatios(fish);
  const ratio = ratios.ratioOf(drop);
  if (ratio == null) return null;

  if (slot === "min") {
    // min 档：从最小端开始，占归一化后比例
    return { min: range.min, max: range.min + span * ratio };
  }
  // max 档：从最大端开始往回，占归一化后比例
  return { min: range.max - span * ratio, max: range.max };
}

/** 重量数字：保留两位小数，去掉多余的 0 */
function weightNumText(n) {
  if (!Number.isFinite(Number(n))) return "";
  return String(Math.round(Number(n) * 100) / 100);
}

/** 重量区间文案：「31.15–40.79」 */
function weightRangeText(range) {
  if (!range) return "";
  return weightNumText(range.min) + "–" + weightNumText(range.max);
}

/** 掉落名里的数量（×1、×2…）包进 <b>，与规则里的强调写法一致 */
function dropNameHTML(base) {
  const text = String(base == null ? "" : base);
  if (!text) return "";
  // 只处理「×数字」这一段，其余保持原样
  return text.replace(/(×\s*\d+(?:\.\d+)?)/g, "<b>$1</b>");
}

function dropLabel(drop, fish) {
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
  // basic.weight 的 min/max 是重量档位，算出具体区间；total / extra 不参与
  const basicKind = dropBasicKind(drop);
  const wRange = fish ? dropWeightRange(fish, drop) : null;
  const wText = weightRangeText(wRange);
  // extra 在怪物详情里已单独「额外」一行，这里只在非怪物场景标注，避免重复
  const partText = basicKind === "extra" ? "额外" : "";
  let out = nameHtml;
  const parts = [chance, wText, partText].filter(Boolean);
  if (parts.length) out += "（" + parts.join("，") + "）";
  return out;
}

function dropsText(entry) {
  return dropsOf(entry).map(d => dropLabel(d, entry)).filter(Boolean).join("、");
}

/**
 * 展示用掉落文案：
 * - 未写 drops → null（整行不显示）
 * - drops: null → 「无掉落物」
 * - 有内容 → 格式化列表；空数组仍不显示
 * 传入 fish 上下文时，带 basic.weight 的掉落会附带按概率算出的重量区间。
 */
function dropsDisplay(entry) {
  const raw = dropsRaw(entry);
  if (raw === undefined) return null;
  if (raw === null) return "无掉落物";
  const text = normalizeDropsList(raw).map(d => dropLabel(d, entry)).filter(Boolean).join("、");
  return text || null;
}

function fishChanceText(chance) {
  return dropChanceText(chance);
}

function fishDropLabel(drop, fish) {
  return dropLabel(drop, fish);
}

function modList() {
  const block = DATA.mod;
  if (!block) return [];
  return Array.isArray(block.mods) ? block.mods : [];
}

function modKey(mod) {
  return mod && mod.tag != null ? String(mod.tag) : "";
}

/** 锅的生产能力分组：不写 / pot / normal → 普通锅；warly → 便携锅；其它 id → 独立配方组 */
function normalizePotGroup(raw) {
  const group = String(raw == null ? "" : raw).trim();
  if (!group || group === "normal" || group === "pot") return "pot";
  return group;
}

/**
 * 当前已开启模组的烹饪锅清单。
 * 每项：{ id, name, hover, able, group, origin, originName }
 * able 缺省 / true 可选；false 只展示 hover，下拉不可点。
 * group 缺省为普通锅能力。
 */
function enabledModPots() {
  const out = [];
  const seen = new Set(["normal", "warly"]);
  modList().forEach(mod => {
    const tag = modKey(mod);
    if (!DATA.enabledTags.includes(tag)) return;
    const list = Array.isArray(mod && mod.pots) ? mod.pots : [];
    list.forEach(raw => {
      if (!raw || typeof raw !== "object") return;
      const id = String(raw.id || "").trim();
      if (!id || seen.has(id)) return;
      seen.add(id);
      const name = String(raw.name || id).trim() || id;
      const hover = raw.hover == null ? "" : String(raw.hover);
      const able = raw.able !== false;
      const group = normalizePotGroup(raw.group);
      out.push({
        id,
        name,
        hover,
        able,
        group,
        origin: tag,
        originName: (mod && mod.name) || tag || "原版"
      });
    });
  });
  return out;
}

function findModPot(id) {
  const key = String(id || "").trim();
  if (!key) return null;
  return enabledModPots().find(p => p.id === key) || null;
}

function isVanilla(entry) {
  return !entry || entry.origin == null || String(entry.origin).trim() === "";
}

function originLabel(entry) {
  if (isVanilla(entry)) return "原版";
  const tag = String(entry.origin || "").trim();
  const hit = modList().find(mod => modKey(mod) === tag);
  return (hit && hit.name) || tag;
}

/** 按 id 找食物本体、烤/晾形态或内嵌种子 */
function findCatalogById(id, preferOrigin) {
  const hit = findFoodById(id, preferOrigin);
  if (hit) return hit;
  const key = String(id || "").trim();
  if (!key) return null;
  const matches = [];
  foodItems().forEach(item => {
    itemIdentityScopes(item).forEach(scope => {
      if (!scope) return;
      const sid = scope.id != null ? String(scope.id).trim() : "";
      const base = scope.baseId != null ? String(scope.baseId).trim() : "";
      if (sid === key || base === key) matches.push({ item, scope });
    });
  });
  if (!matches.length) return null;
  if (preferOrigin != null) {
    const pref = matches.find(row => String(row.item.origin || "") === String(preferOrigin));
    if (pref) return pref.scope;
  }
  const vanilla = matches.find(row => !String(row.item.origin || "").trim());
  return (vanilla || matches[0]).scope;
}

/** 条目 source：获取/产出说明。整段是已知 id 时显示对应名字，其余按正文标签渲染。 */
function sourceHTML(entry) {
  const raw = entry && entry.source != null ? String(entry.source).trim() : "";
  if (!raw) return "";
  if (/^[A-Za-z0-9_]+$/.test(raw)) {
    const hit = findCatalogById(raw, entry.origin);
    if (hit) return escapeHTML(hit.name || hit.id || raw);
  }
  return effectHTML(raw);
}

function sourceDetailHTML(entry, asSpan) {
  const html = sourceHTML(entry);
  if (!html) return "";
  if (asSpan) return `<span class="meta-long tag-text food-source">来源：${html}</span>`;
  return `<p class="tag-text food-source">来源：${html}</p>`;
}

function originKeyOf(entry) {
  if (isVanilla(entry)) return "";
  return String(entry.origin || "").trim();
}

function foodTypeSortKey(entry) {
  return foodTypeKeys(entry).join("\0");
}

function isSeedsType(entry) {
  return foodTypeKeys(entry).indexOf("seeds") >= 0;
}

function itemDisplayName(item) {
  return String((item && (item.name || item.id)) || "");
}

function compareItemsByTypeThenName(a, b, metaOf) {
  const ma = metaOf ? metaOf(a) : a;
  const mb = metaOf ? metaOf(b) : b;
  // 非食物（foodtype 显式为 null）放到组内最下方，种子类紧随其后之上
  const na = isNonFood(ma);
  const nb = isNonFood(mb);
  if (na !== nb) return na ? 1 : -1;
  const sa = isSeedsType(ma);
  const sb = isSeedsType(mb);
  // 种子类放到组内最后，避免夹在普通食物中间
  if (sa !== sb) return sa ? 1 : -1;
  const ta = foodTypeSortKey(ma);
  const tb = foodTypeSortKey(mb);
  if (ta !== tb) return ta.localeCompare(tb, "zh");
  return itemDisplayName(a).localeCompare(itemDisplayName(b), "zh");
}

/** 先按模组配置顺序分组，组内再按 foodtype、名字排序。foodtype 不单独做标题。 */
function groupItemsByOrigin(items, metaOf) {
  const list = Array.isArray(items) ? items : [];
  const buckets = new Map();
  list.forEach(item => {
    const meta = metaOf ? metaOf(item) : item;
    const key = originKeyOf(meta);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  });
  const ordered = [];
  const seen = new Set();
  modList().forEach(mod => {
    const key = modKey(mod);
    if (!buckets.has(key)) return;
    seen.add(key);
    ordered.push({
      key,
      label: originLabel({ origin: key }),
      items: buckets.get(key).slice().sort((a, b) => compareItemsByTypeThenName(a, b, metaOf))
    });
  });
  [...buckets.keys()]
    .filter(key => !seen.has(key))
    .sort((a, b) => a.localeCompare(b, "zh"))
    .forEach(key => {
      ordered.push({
        key,
        label: originLabel({ origin: key }),
        items: buckets.get(key).slice().sort((a, b) => compareItemsByTypeThenName(a, b, metaOf))
      });
    });
  return ordered;
}

/** 收起的模组 tag；空集合表示全部展开 */
const collapsedOrigins = new Set();

function isOriginCollapsed(key) {
  return collapsedOrigins.has(key == null ? "" : String(key));
}

function toggleOriginCollapsed(key) {
  const k = key == null ? "" : String(key);
  if (collapsedOrigins.has(k)) collapsedOrigins.delete(k);
  else collapsedOrigins.add(k);
  return collapsedOrigins.has(k);
}

function syncOriginSection(section, collapsed) {
  if (!section) return;
  section.classList.toggle("is-collapsed", !!collapsed);
  const btn = section.querySelector("[data-origin-toggle]");
  const arrow = section.querySelector(".origin-section-arrow");
  const body = section.querySelector(".origin-section-body");
  if (btn) btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  if (arrow) arrow.textContent = collapsed ? "▸" : "▾";
  if (body) body.hidden = !!collapsed;
}

/**
 * 模组分区 HTML。
 * extraHTML(group.key) 有值时，会追加在该模组卡片网格末尾（用于「其他原料」这类特殊卡）。
 */
function originSectionsHTML(groups, cardHTML, extraHTML) {
  const renderCard = typeof cardHTML === "function" ? cardHTML : () => "";
  const renderExtra = typeof extraHTML === "function" ? extraHTML : () => "";
  return (
    `<div class="origin-sections">` +
    (Array.isArray(groups) ? groups : []).map(group => {
      const collapsed = isOriginCollapsed(group.key);
      const key = escapeHTML(group.key == null ? "" : String(group.key));
      const title = escapeHTML(group.label || "未分类");
      const count = Array.isArray(group.items) ? group.items.length : 0;
      const cards = (group.items || []).map(renderCard).join("");
      const extra = renderExtra(group.key) || "";
      return (
        `<section class="origin-section${collapsed ? " is-collapsed" : ""}" data-origin="${key}">` +
        `<button type="button" class="origin-section-toggle" data-origin-toggle="${key}" aria-expanded="${collapsed ? "false" : "true"}">` +
        `<span class="origin-section-arrow" aria-hidden="true">${collapsed ? "▸" : "▾"}</span>` +
        `<span class="origin-section-title">${title}</span>` +
        `<span class="origin-section-count">${count}</span>` +
        `</button>` +
        `<div class="origin-section-body"${collapsed ? " hidden" : ""}>` +
        `<div class="food-grid">${cards}${extra}</div>` +
        `</div>` +
        `</section>`
      );
    }).join("") +
    `</div>`
  );
}

function bindOriginSections(host) {
  if (!host || host.dataset.originBound === "1") return;
  host.dataset.originBound = "1";
  host.addEventListener("click", e => {
    const btn = e.target.closest("[data-origin-toggle]");
    if (!btn || !host.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const key = btn.getAttribute("data-origin-toggle") || "";
    const collapsed = toggleOriginCollapsed(key);
    syncOriginSection(btn.closest(".origin-section"), collapsed);
  });
}

function findFoodById(id, preferOrigin) {
  const key = String(id || "");
  if (!key) return null;
  const items = foodItems();
  const exact = items.filter(item => item && String(item.id) === key);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    if (preferOrigin != null) {
      const hit = exact.find(item => String(item.origin || "") === String(preferOrigin));
      if (hit) return hit;
    }
    return exact.find(item => !String(item.origin || "").trim()) || exact[0];
  }
  const byBase = items.filter(item => item && String(item.baseId || "") === key);
  if (!byBase.length) return null;
  if (preferOrigin != null) {
    const hit = byBase.find(item => String(item.origin || "") === String(preferOrigin));
    if (hit) return hit;
  }
  return byBase.find(item => !String(item.origin || "").trim()) || byBase[0];
}

/** seed 可以是内嵌对象，或另一条食物的 id（多种植株共用同一颗种子） */
function resolveSeed(item) {
  if (!item || item.seed == null || item.seed === "") return null;
  if (typeof item.seed === "string") return findFoodById(item.seed, item.origin);
  if (typeof item.seed === "object") return item.seed;
  return null;
}

/** 种植用：共用种子的肥、水、季节写在植株自己的 grow 上 */
function plantSeed(item) {
  const seed = resolveSeed(item);
  if (!seed) return null;
  const grow = item && item.grow;
  if (!grow || typeof grow !== "object") return seed;
  return Object.assign({}, seed, grow);
}

function plantEntries() {
  return foodItems()
    .filter(item => plantSeed(item))
    .map(item => ({
      food: item,
      seed: plantSeed(item)
    }));
}

/** 是否写了 degrees 对象（含空对象）。未写则不可入锅。 */
function hasDegreesField(food) {
  if (!food || !Object.prototype.hasOwnProperty.call(food, "degrees")) return false;
  return food.degrees != null && typeof food.degrees === "object";
}

function foodDegreeMap(food) {
  const raw = food && food.degrees && typeof food.degrees === "object" ? food.degrees : {};
  const map = {};
  Object.keys(raw).forEach(key => {
    const n = Number(raw[key]);
    const norm = normalizeDegreeKey(key);
    if (!norm) return;
    map[norm] = (map[norm] || 0) + (Number.isFinite(n) ? n : 0);
  });
  return map;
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

/**
 * limit 条目的 except 名单：这些食材即使带该度也不受限制。
 * 名字或 id 都认；只对「度」类条目生效（写 name / id 的条目本身已指名，无需 except）。
 */
function limitExceptList(entry) {
  if (!entry || typeof entry !== "object") return [];
  const raw = entry.except != null ? entry.except : entry.excepted;
  const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  return list.map(v => String(v == null ? "" : v).trim()).filter(Boolean);
}

/** 该食材是否在 except 名单里（按名字或 id） */
function foodInExceptList(food, list) {
  if (!food || !Array.isArray(list) || !list.length) return false;
  const id = food.id != null ? String(food.id).trim() : "";
  const name = food.name != null ? String(food.name).trim() : "";
  const baseId = food.baseId != null ? String(food.baseId).trim() : "";
  const baseName = food.baseName != null ? String(food.baseName).trim() : "";
  return list.some(one => one === id || one === name || one === baseId || one === baseName);
}

function limitEntryHitsFood(entry, food, degrees) {
  if (entry == null) return false;
  if (typeof entry === "string") {
    const s = entry.trim();
    if (!s) return false;
    if (food && (food.id === s || food.name === s)) return true;
    return Object.prototype.hasOwnProperty.call(degrees, s);
  }
  if (typeof entry !== "object") return false;
  const id = entry.id != null ? String(entry.id).trim() : "";
  const name = entry.name != null ? String(entry.name).trim() : "";
  if (food && id && food.id === id) return true;
  if (food && name && food.name === name) return true;
  const degree = normalizeDegreeKey(entry.degree);
  if (degree && Object.prototype.hasOwnProperty.call(degrees, degree) && degrees[degree] > 0) {
    // 例外名单里的食材不受这条度限制
    if (foodInExceptList(food, limitExceptList(entry))) return false;
    return true;
  }
  return false;
}

function dishLimitsFood(dish, food) {
  const degrees = foodDegreeMap(food);
  const limits = dish && Array.isArray(dish.limit) ? dish.limit : [];
  return limits.some(entry => limitEntryHitsFood(entry, food, degrees));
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

/** 冷食 / 热食：数据里写 <冷食>、<热食>，展示时展开说明 */
const COLD_FOOD_EFFECT =
  "在角色个体温度高于12°时生效，降低个体体感温度40°，";
const HOT_FOOD_EFFECT =
  "在角色个体温度低于62°时生效，提升个体体感温度40°(提升效果会随新鲜度减少而减少)，";

/**
 * effect 正文渲染。
 * options.stripDisplay：去掉 <display> 包裹只留内容，详情弹窗用（卡片位置才需要 display）。
 * 默认不剥，因为卡片传进来的已经是 display 里的内容。
 */
function effectHTML(raw, options) {
  const opts = options || {};
  let text = String(raw == null ? "" : raw).trim();
  if (!text) return "";
  if (opts.stripDisplay) text = stripDisplayTag(text).trim();
  if (!text) return "";
  let out = text
    .replace(/<\/?冷食>/g, m => (m.charAt(1) === "/" ? "" : "\0COLD\0"))
    .replace(/<\/?热食>/g, m => (m.charAt(1) === "/" ? "" : "\0HOT\0"));
  out = out
    .replace(/\0COLD\0/g, `<coldfood>冷食</coldfood>:${COLD_FOOD_EFFECT}`)
    .replace(/\0HOT\0/g, `<hotfood>热食</hotfood>:${HOT_FOOD_EFFECT}`);
  if (window.CommonTags && typeof CommonTags.escapeKeepingTags === "function") {
    const keep = CommonTags.EFFECT_TAGS || CommonTags.INLINE_TAGS;
    return CommonTags.escapeKeepingTags(out, keep);
  }
  return out;
}

/** 展示用：<烤>玉米 → 玉米/烤玉米；有 cooked.name / dried.name 时用真实名 */
function findFoodForMustBase(base, preferOrigin) {
  const key = String(base || "").trim();
  if (!key) return null;
  const items = foodItems().filter(item => {
    if (!item) return false;
    if (item.name === key || String(item.id || "") === key) return true;
    if (String(item.baseName || "") === key || String(item.baseId || "") === key) return true;
    return false;
  });
  if (!items.length) return null;
  if (preferOrigin != null) {
    const same = items.filter(item => String(item.origin || "") === String(preferOrigin));
    if (same.length) return same[0];
  }
  const exact = items.find(item => item.name === key || String(item.id || "") === key);
  if (exact) return exact;
  return items.find(item => !String(item.origin || "").trim()) || items[0];
}

function mustNameLabel(needName, preferOrigin) {
  const raw = String(needName || "").trim();
  if (!raw) return "";
  const spec = parseFormTags(raw);
  if (!spec.base) return raw;
  const food = findFoodForMustBase(spec.base, preferOrigin);
  const shown = food && food.name ? String(food.name) : spec.base;
  if (!spec.cooked && !spec.dried) return shown;
  const parts = [shown];
  if (spec.cooked) {
    const cookedName = food && food.cooked && String(food.cooked.name || "").trim()
      ? String(food.cooked.name).trim()
      : "烤" + shown;
    parts.push(cookedName);
  }
  if (spec.dried) {
    const driedName = food && food.dried && String(food.dried.name || "").trim()
      ? String(food.dried.name).trim()
      : "晾" + shown;
    parts.push(driedName);
  }
  return parts.join("/");
}

function foodMatchesMustName(food, needName) {
  if (!food || !needName) return false;
  const spec = parseFormTags(needName);
  if (!spec.base) return false;
  const id = food.id != null ? String(food.id).trim() : "";
  const isBase = food.name === spec.base || id === spec.base;
  if (!spec.cooked && !spec.dried) return isBase;
  if (isBase) return true;
  if (spec.cooked && food.cooked && String(food.cooked.id || "") === id) return true;
  if (spec.dried && food.dried && String(food.dried.id || "") === id) return true;
  return false;
}

function dishMustUseFood(dish, food) {
  if (!food || !dish) return false;
  const must = Array.isArray(dish.must) ? dish.must : [];
  return must.some(entry => {
    if (entry == null) return false;
    if (typeof entry === "string") return foodMatchesMustName(food, entry);
    if (typeof entry !== "object") return false;
    if (Array.isArray(entry.or)) return entry.or.some(part => dishMustUseFood({ must: [part] }, food));
    const id = entry.id != null ? String(entry.id).trim() : "";
    const name = entry.name != null ? String(entry.name).trim() : "";
    if (id && food.id === id) return true;
    if (name && foodMatchesMustName(food, name)) return true;
    return false;
  });
}

function foodSatisfiesRequire(food, req, degrees) {
  if (!req) return false;
  if (Array.isArray(req.or)) return req.or.some(part => foodSatisfiesRequire(food, part, degrees));
  if (req.degree == null) return false;
  const key = normalizeDegreeKey(req.degree);
  const amount = Object.prototype.hasOwnProperty.call(degrees, key) ? degrees[key] : 0;
  const op = String(req.op || ">=");
  // 与锅判定一致：< / <= 隐含该度必须 > 0
  if ((op === "<" || op === "<=") && !(amount > 0)) return false;
  return compareOp(amount, op, req.value);
}

function foodMatchesDishDegrees(food, dish) {
  const degrees = foodDegreeMap(food);
  const requires = dish && Array.isArray(dish.requires) ? dish.requires : [];
  return requires.some(req => foodSatisfiesRequire(food, req, degrees));
}

/** 食物能否作为该料理原料：非 limit，且（度命中 requires / must 指名） */
function foodMatchesDish(food, dish) {
  if (!food || !dish) return false;
  if (!dish.id && !dish.name) return false;
  if (dishLimitsFood(dish, food)) return false;
  if (dishMustUseFood(dish, food)) return true;
  if (foodMatchesDishDegrees(food, dish)) return true;
  return false;
}

function dishesForFood(food) {
  if (!food) return [];
  return cookItems().filter(dish => foodMatchesDish(food, dish));
}

function foodStatesHTML(entry) {
  if (!window.CommonTags || !entry) return "";
  // null / 空串 → -·-（不写 b）；具体规则见 rules/commonrules.html
  const val = n => CommonTags.stateValueHTML(n);
  return CommonTags.statesHTML([
    { kind: "health", valueHTML: val(entry.health) },
    { kind: "hunger", valueHTML: val(entry.hunger) },
    { kind: "sanity", valueHTML: val(entry.sanity) }
  ]);
}

/** 是否写了三维字段（任一），用来决定卡片显示三维还是 display 文案 */
function hasStateFields(entry) {
  if (!entry || typeof entry !== "object") return false;
  return Boolean(
    Object.prototype.hasOwnProperty.call(entry, "health") ||
    Object.prototype.hasOwnProperty.call(entry, "hunger") ||
    Object.prototype.hasOwnProperty.call(entry, "sanity")
  );
}

/**
 * 取出 effect 里 <display>…</display> 的内容（只用于卡片位置）。
 * 详情弹窗里这个标签要去掉、内容照常接在正文里，所以另用 stripDisplayTag。
 */
function displayTagContent(entry) {
  const effect = entry && entry.effect != null ? String(entry.effect) : "";
  const m = effect.match(/<display>([\s\S]*?)<\/display>/i);
  return m ? m[1] : "";
}

/** 去掉 <display> 包裹，只留内容，供详情正文使用 */
function stripDisplayTag(text) {
  return String(text == null ? "" : text).replace(/<\/?display>/gi, "");
}

/**
 * 卡片「三维位置」要显示什么：
 * - 有三维字段 → 三维圆圈（缺值仍显示 -·-）
 * - 没有三维字段且是非食物 → effect 里 <display> 的内容
 * - 其它 → 三维圆圈（原行为）
 * 返回 HTML，调用方负责包容器。
 */
function foodCardStatsHTML(entry) {
  if (!entry) return "";
  if (hasStateFields(entry)) return foodStatesHTML(entry);
  if (isNonFood(entry)) {
    const shown = displayTagContent(entry);
    if (String(shown).trim()) return effectHTML(shown);
  }
  return foodStatesHTML(entry);
}

function degreeLabel(key) {
  const norm = normalizeDegreeKey(key);
  const conf = FOOD_DEGREES[norm];
  return (conf && conf.name) || String(key == null ? "" : key);
}

function foodTypeLabel(key) {
  if (key == null || key === "") return "";
  const conf = FOOD_TYPES[String(key)];
  return (conf && conf.name) || String(key);
}

/**
 * 收集食用类型键：foodtype / foodtype2… 或 foodtype1 / foodtype2…
 * 遇到空档停止。写了 foodtype1 却没有 foodtype2 时只返回空（无效写法）。
 */
function foodTypeKeys(entry) {
  if (!entry || typeof entry !== "object") return [];
  const out = [];
  const push = v => {
    if (v == null) return false;
    const s = String(v).trim();
    if (!s) return false;
    out.push(s);
    return true;
  };

  const has1 = entry.foodtype1 != null && String(entry.foodtype1).trim() !== "";
  if (has1) {
    const has2 = entry.foodtype2 != null && String(entry.foodtype2).trim() !== "";
    if (!has2) return [];
    push(entry.foodtype1);
    for (let i = 2; i <= 16; i++) {
      if (!push(entry["foodtype" + i])) break;
    }
    return out;
  }

  push(entry.foodtype);
  for (let i = 2; i <= 16; i++) {
    if (!push(entry["foodtype" + i])) break;
  }
  return out;
}

/** 显式 foodtype: null → 非食物（与未写 foodtype 区分） */
function isNonFood(entry) {
  return !!(entry && Object.prototype.hasOwnProperty.call(entry, "foodtype") && entry.foodtype === null);
}

/** 展示例如「素食」或「肉 / 怪物」；foodtype 为 null 时为「非食物」 */
function foodTypeText(entry) {
  if (isNonFood(entry)) return "非食物";
  return foodTypeKeys(entry).map(foodTypeLabel).filter(Boolean).join(" / ");
}

/**
 * 没有 foodtype（未写或空串）的条目一律视为「不可直接食用」，不写类型。
 * 只有显式 foodtype: null 才显示「非食物」。
 */
function foodTypeHTML(entry) {
  if (isNonFood(entry)) return `<span class="muted">非食物</span>`;
  const text = foodTypeText(entry);
  if (!text) return "";
  return `<span class="food-type-chip">${escapeHTML(text)}</span>`;
}

function foodDegreesHTML(food) {
  if (!hasDegreesField(food)) {
    return `<span class="muted">该食物不可放入烹饪锅</span>`;
  }
  const degrees = foodDegreeMap(food);
  const keys = Object.keys(degrees).filter(k => degrees[k] !== 0);
  if (!keys.length) return `<span class="muted">无烹饪度</span>`;
  return keys.map(key => {
    const tag = FOOD_DEGREES[key] ? key : null;
    const label = escapeHTML(degreeLabel(key));
    const labeled = tag ? `<${tag}>${label}</${tag}>` : label;
    return `<span class="degree-chip"><b>${escapeHTML(String(degrees[key]))}</b> ${labeled}</span>`;
  }).join("");
}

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
  localStorage.setItem(MOD_CACHE_KEY, JSON.stringify(tags.map(String)));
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
 * 手机端按钮在收起时横排、展开时竖排。
 * 展开：先切竖排（is-vertical）再滑入；收起：先滑出再切回横排，避免文字在滑动中跳变。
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
    // 先变成竖排，再滑入
    drawer.classList.add("is-vertical");
    paintModHandle(true);
    // 下一帧再加 is-open，让过渡动画从竖排状态开始
    modDrawerTimer = setTimeout(() => drawer.classList.add("is-open"), 16);
    return;
  }

  // 先滑出，动画结束再还原成横排
  drawer.classList.remove("is-open");
  paintModHandle(false);
  modDrawerTimer = setTimeout(() => drawer.classList.remove("is-vertical"), 240);
}

function bindModDrawer() {
  const handle = $("mod-drawer-handle");
  if (!handle) return;
  handle.addEventListener("click", () => {
    const drawer = $("mod-drawer");
    setModDrawerOpen(!(drawer && drawer.classList.contains("is-open")));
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
    return `<label class="mod-check"><input type="checkbox" data-mod-tag="${escapeHTML(tag)}"${checked}><span>${escapeHTML(name)}</span></label>`;
  }).join("");
  host.querySelectorAll("input[data-mod-tag]").forEach(input => {
    input.addEventListener("change", async () => {
      const tags = [...host.querySelectorAll("input[data-mod-tag]:checked")].map(el => el.dataset.modTag || "");
      DATA.enabledTags = normalizeEnabledTags(tags.length ? tags : defaultEnabledTags());
      writeCachedTags(DATA.enabledTags);
      renderModList(onChange);
      await reloadEnabledData();
      if (typeof onChange === "function") onChange();
    });
  });
}

/** 合并条目；归属用 mod_config 的 tag 注入为 origin，JSON 里不必再写 */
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

function modDisplayName(tag) {
  const key = tag == null ? "" : String(tag);
  const hit = modList().find(mod => modKey(mod) === key);
  return (hit && hit.name) || key || "原版";
}

/** 一条食物上参与匹配的 id/name 节点（本体、烤、晾、内嵌种子及其烤） */
function itemIdentityScopes(item) {
  const scopes = [];
  if (!item || typeof item !== "object") return scopes;
  scopes.push(item);
  if (item.cooked && typeof item.cooked === "object") scopes.push(item.cooked);
  if (item.dried && typeof item.dried === "object") scopes.push(item.dried);
  if (item.seed && typeof item.seed === "object") {
    scopes.push(item.seed);
    if (item.seed.cooked && typeof item.seed.cooked === "object") scopes.push(item.seed.cooked);
  }
  return scopes;
}

/**
 * 跨模组同 id / 同名时：模组条目 id 加 tag_ 前缀，名字加「模组名·」前缀。
 * 原版保持原样。模组侧若与原版同 id，视为指向原版（如烤种子 seeds_cooked），不加前缀。
 * 仅出现在同一模组内的重复也不改。
 */
function disambiguateCollidingItems(items) {
  const list = Array.isArray(items) ? items : [];
  const idMap = new Map();
  const nameMap = new Map();
  const vanillaIds = new Set();

  list.forEach(item => {
    const isVanilla = !String(item.origin || "").trim();
    itemIdentityScopes(item).forEach(scope => {
      const id = scope.id != null ? String(scope.id).trim() : "";
      const name = scope.name != null ? String(scope.name).trim() : "";
      if (id) {
        if (isVanilla) vanillaIds.add(id);
        if (!idMap.has(id)) idMap.set(id, []);
        idMap.get(id).push({ item, scope });
      }
      if (name) {
        if (!nameMap.has(name)) nameMap.set(name, []);
        nameMap.get(name).push({ item, scope });
      }
    });
  });

  const originsOf = entries => {
    const set = new Set();
    entries.forEach(entry => set.add(String(entry.item.origin || "")));
    return set;
  };

  idMap.forEach((entries, id) => {
    if (originsOf(entries).size < 2) return;
    // 与原版同 id → 指原版，模组不加前缀
    if (vanillaIds.has(id)) return;
    entries.forEach(({ item, scope }) => {
      const tag = String(item.origin || "").trim();
      if (!tag) return;
      if (scope.baseId == null) scope.baseId = id;
      if (!String(scope.id).startsWith(tag + "_")) scope.id = tag + "_" + id;
    });
  });

  nameMap.forEach((entries, name) => {
    if (originsOf(entries).size < 2) return;
    entries.forEach(({ item, scope }) => {
      const tag = String(item.origin || "").trim();
      if (!tag) return;
      const scopeId = scope.id != null ? String(scope.id).trim() : "";
      const rawId = scope.baseId != null ? String(scope.baseId).trim() : scopeId;
      // 该节点 id 在原版存在 → 指原版，名字也不加前缀
      if (rawId && vanillaIds.has(rawId)) return;
      if (scopeId && vanillaIds.has(scopeId)) return;
      const label = modDisplayName(tag);
      if (scope.baseName == null) scope.baseName = name;
      const cur = String(scope.name || "");
      if (!cur.startsWith(label + "·")) scope.name = label + "·" + name;
    });
  });
}

async function loadModBlock(path) {
  if (!path) return { items: [] };
  return loadJson(path).catch(() => ({ items: [] }));
}

async function reloadEnabledData() {
  const mods = modList().filter(mod => DATA.enabledTags.includes(modKey(mod)));
  const [basicParts, advancedParts] = await Promise.all([
    Promise.all(
      mods.map(async mod => ({
        tag: modKey(mod),
        block: await loadModBlock(mod.basic)
      }))
    ),
    Promise.all(
      mods.map(async mod => ({
        tag: modKey(mod),
        block: await loadModBlock(mod.advanced)
      }))
    )
  ]);
  DATA.food = mergeItems(basicParts);
  disambiguateCollidingItems(DATA.food.items);
  DATA.cook = mergeItems(advancedParts);
  disambiguateCollidingItems(DATA.cook.items);
}

/**
 * 可跳转标签的回调。没写 name 字段的标签不会触发，只想上色就不写 name 即可。
 * 跨页面路径用 asset() 拼 root，food 页位于 page/foodfarm/ 下。
 */
function tagBindOptions() {
  /** 跳到怪物图鉴对应条目，名字或 id 都认 */
  const goMonster = target => {
    location.href = asset("../monster/monsters.html") + "?id=" + encodeURIComponent(target);
  };
  return {
    /** <character name="沃利">…</character>：跳到角色页 */
    onCharacterClick(target) {
      location.href = asset("../skill.html") + "?char=" + encodeURIComponent(target);
    },
    onSomebodyClick: goMonster,
    onCreatureClick: goMonster,
    /**
     * <something name="…">…</something>：部分特殊物品会跳到角色页的专属物品内容。
     * 路径与 character 同为目标页，具体落到哪个角色/条目由 skill 页按 name 解析；
     * 普通物品不写 name，就不会触发这里。
     */
    onSomethingClick(target) {
      location.href = asset("../skill.html") + "?item=" + encodeURIComponent(target);
    }
  };
}

function bindContentTags(root) {
  if (!window.CommonTags || !root) return;
  CommonTags.bind(root, tagBindOptions());
}

function setOverviewOpen(open) {
  const wrap = $("page-overview");
  const panel = $("page-overview-panel");
  const btn = $("page-overview-btn");
  if (!wrap || !panel || !btn || wrap.hidden) return;
  panel.hidden = !open;
  wrap.classList.toggle("is-open", !!open);
  btn.setAttribute("aria-expanded", open ? "true" : "false");
}

/** 右下角「概述」圆圈：与角色页 char-notice 同交互，文案写在页面 HTML 里 */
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

async function bootFoodfarm(options) {
  const opts = options || {};
  bindModDrawer();
  paintModHandle(false);
  bindPageOverview();
  if (window.CommonTags) {
    CommonTags.installNoticeTips({
      tipId: "notice-tip",
      bindOptions: {}
    });
  }
  try {
    DATA.mod = await loadJson("data/farmmings/mod_config.json");
    DATA.enabledTags = normalizeEnabledTags(readCachedTags() || defaultEnabledTags());
    writeCachedTags(DATA.enabledTags);
    renderModList(opts.onModsChange);
    if (opts.loadData !== false) await reloadEnabledData();
    if (typeof opts.onReady === "function") opts.onReady();
  } catch (err) {
    console.error(err);
    const host = $("mod-list");
    if (host) host.innerHTML = `<span class="panel-note">模组配置加载失败</span>`;
  }
}

window.Foodfarm = {
  FOOD_DEGREES,
  FERTILIZER_TAGS,
  FOOD_TYPES,
  FISH_AREAS,
  FISH_SEASONS,
  normalizeDegreeKey,
  DATA,
  $,
  asset,
  escapeHTML,
  PENDING_VALUE,
  isPendingValue,
  spoilLabel,
  foodItems,
  cookItems,
  fishItems,
  isFishItem,
  fishAreaLabel,
  fishSeasonLabel,
  fishingInfo,
  fishAreasOf,
  fishAreasText,
  fishWaterKind,
  fishWaterLabel,
  dropsOf,
  dropsRaw,
  dropsText,
  dropsDisplay,
  dropLabel,
  dropBasicKind,
  dropGroupKey,
  dropWeightSlot,
  dropWeightRange,
  weightRangeText,
  dropChanceText,
  fishDropsOf,
  fishSeasonsOf,
  fishSeasonsText,
  fishEventsOf,
  fishWeightRange,
  fishChanceText,
  fishDropLabel,
  modList,
  enabledModPots,
  findModPot,
  normalizePotGroup,
  plantEntries,
  findFoodById,
  resolveSeed,
  plantSeed,
  isVanilla,
  originLabel,
  originKeyOf,
  sourceHTML,
  sourceDetailHTML,
  groupItemsByOrigin,
  originSectionsHTML,
  bindOriginSections,
  isOriginCollapsed,
  hasDegreesField,
  foodDegreeMap,
  parseFormTags,
  mustNameLabel,
  effectHTML,
  foodMatchesDish,
  dishesForFood,
  foodStatesHTML,
  hasStateFields,
  displayTagContent,
  stripDisplayTag,
  foodCardStatsHTML,
  foodDegreesHTML,
  degreeLabel,
  foodTypeLabel,
  foodTypeKeys,
  isNonFood,
  foodTypeText,
  foodTypeHTML,
  bindContentTags,
  bootFoodfarm,
  reloadEnabledData
};
