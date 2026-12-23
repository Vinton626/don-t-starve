/**
 * 全局正文标签逻辑：roles / repeat / table / character / notice / states
 * 以及潮湿度 / 伤害 / b / warn / keyboard 等内联标签转义
 * 规则见 rules/commonrules.html；样式见 css/common-tags.css
 * 用法（经典脚本）：
 *   <script src="../js/common/tags.js"></script>
 *   CommonTags.bind(root, { onCharacterClick });
 *   CommonTags.installNoticeTips({ tipId: "notice-tip", onBind });
 *   CommonTags.escapeKeepingTags(recipeText);
 * 也可用 ES module：import Tags from "../js/common/tags.js"
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof define === "function" && define.amd) define([], () => api);
  root.CommonTags = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  /** 全局内联标签（颜色见 css/common-tags.css；规则见 rules/commonrules.html） */
  const INLINE_TAGS = [
    "b",
    "health",
    "hunger",
    "sanity",
    "seablue",
    "trans",
    "damage",
    "physical",
    "planar",
    "warn",
    "keyboard",
    "green",
    "cyan",
    "lightcyan",
    "move",
    "eggyolk",
    "lightpurple",
    "age",
    "notice",
    "tips",
    "character",
    "creature",
    "something",
    "somebody",
    "somewhere",
    "digital",
    /** 正文跳转：<a href="...">文字</a>，不上色，只加下划线。带 class 的 a 仍是 repeat 副本锚点 */
    "a",
    "meat",
    "veg",
    "fruit",
    "fish",
    "egg",
    "sweetener",
    "monster",
    "dairy",
    "ice",
    "inedible",
    "magic",
    "fat",
    "seed",
    "decoration",
    "dried",
    "precook",
    "manure",
    "compost",
    "formula",
    "brown",
    "grey",
    "lightblue",
    "coldfood",
    "hotfood"
  ];

  /** 效果文案等富文本额外保留：折叠块、表格与标题（仍走 escapeKeepingTags） */
  const STRUCTURE_TAGS = [
    "details",
    "summary",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "caption",
    "br",
    "p",
    "ul",
    "ol",
    "li",
    /** 不渲染到画面，但仍在 DOM 里；主线可在表外放 digital 给 tools 补数据 */
    "hide"
  ];

  const EFFECT_TAGS = INLINE_TAGS.concat(STRUCTURE_TAGS);

  const TAG_COLORS = {
    b: "#7fd4ff",
    health: "#ff6b78",
    hunger: "#c49212",
    sanity: "#c65a12",
    seablue: "#3ec4e0",
    damage: "#5d7084",
    physical: "#ffd0f8",
    planar: "#bbf0fc",
    warn: "#ff3d2a",
    keyboard: "#b7c4d0",
    green: "#7dce7a",
    cyan: "#4dffea",
    lightcyan: "#b6fff3",
    /** <move>移动速度</move>：米黄。比 lightyellow(#F8EAB5) 更淡更黄一点，RGB 距离 25，肉眼可辨 */
    move: "#E8DCA8",
    notice: "#f0d060",
    character: "#d7a6ff",
    creature: "#ffb26b",
    something: "#ffffff",
    somebody: "#e89b7a",
    somewhere: "#c8960a",
    /** 培根煎蛋图标里蛋黄的青色（取自游戏内 64×64 图标 #207488），与力量值的 cyan #4dffea 区分 */
    eggyolk: "#207488",
    meat: "#c2185b",
    veg: "#7dce7a",
    fruit: "#ff9b9b",
    fish: "#6d93ad",
    egg: "#e8c4a8",
    sweetener: "#ffb6c1",
    monster: "#c084fc",
    dairy: "#cfc8b4",
    ice: "#8ec8f0",
    inedible: "#9a9a9a",
    magic: "#9b6bff",
    fat: "#e6b85c",
    seed: "#a3c96b",
    decoration: "#d4a0c8",
    dried: "#b08968",
    precook: "#7eb8a8",
    manure: "#d4925a",
    compost: "#c5c5c5",
    formula: "#b3e5ff",
    brown: "#d4925a",
    grey: "#c5c5c5",
    lightblue: "#b3e5ff",
    coldfood: "#6ec8f0",
    hotfood: "#e4572e"
  };

  function escapeHTML(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * 从 start（指向 "<"）开始扫一个完整的标签，返回结束位置（含 ">"）。
   * 属性值里被引号包住的内容（例如 notice 的 text）整段跳过：
   * 里面的 "<somebody>猪人</somebody>" 不能当成标签边界，否则 text 的引号会被提前吃掉。
   * 扫不到完整标签时返回 -1。
   */
  function scanTag(s, start) {
    let quote = "";
    for (let i = start + 1; i < s.length; i++) {
      const ch = s.charAt(i);
      if (quote) {
        if (ch === quote) quote = "";
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") return i + 1;
      else if (ch === "<") return -1;
    }
    return -1;
  }

  /** 转义文本，但保留白名单内联标签（配方 / 短文案 / effect），属性里的引号内容原样保留 */
  function escapeKeepingTags(text, tags) {
    const list = Array.isArray(tags) && tags.length ? tags : INLINE_TAGS;
    const known = new Set(list.map(tag => String(tag).toLowerCase()));
    const s = String(text == null ? "" : text);
    let html = "";
    let i = 0;
    while (i < s.length) {
      const lt = s.indexOf("<", i);
      if (lt < 0) {
        html += escapeHTML(s.slice(i));
        break;
      }
      html += escapeHTML(s.slice(i, lt));
      const end = scanTag(s, lt);
      const head = end > 0 ? s.slice(lt, end).match(/^<\s*(\/?)\s*([a-zA-Z][\w-]*)/) : null;
      if (head && known.has(head[2].toLowerCase())) {
        // 白名单标签（含属性）原样保留；属性里的 text="…<tag>…" 也因此不被拆散
        html += s.slice(lt, end);
        i = end;
      } else {
        // 不是白名单标签：只转义这个 "<"，后面继续按文本处理
        html += "&lt;";
        i = lt + 1;
      }
    }
    return html;
  }

  function bindRoleSwitch(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("roles").forEach(box => {
      if (box.querySelector(":scope > .role-switch")) return;
      const roles = ["role1", "role2", "role3", "role4", "role5", "role6", "role7"]
        .map(tag => box.querySelector(":scope > " + tag))
        .filter(Boolean);
      if (!roles.length) return;
      const bar = document.createElement("div");
      bar.className = "role-switch";
      const show = el => {
        roles.forEach(role => role.classList.toggle("is-on", role === el));
        bar.querySelectorAll("button").forEach(btn => {
          btn.classList.toggle("is-on", btn.dataset.role === el.tagName.toLowerCase());
        });
      };
      roles.forEach((el, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.dataset.role = el.tagName.toLowerCase();
        const title = el.querySelector("h3");
        btn.textContent = (title && title.textContent.trim()) || ("形态" + (i + 1));
        btn.addEventListener("click", () => show(el));
        bar.appendChild(btn);
      });
      box.insertBefore(bar, box.firstChild);
      show(roles[0]);
    });
  }

  function wrapWideTables(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("table").forEach(table => {
      if (table.parentElement && table.parentElement.classList.contains("table-scroll")) return;
      const wrap = document.createElement("div");
      wrap.className = "table-scroll";
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
  }

  function bindSharedCopies(root) {
    if (!root || !root.querySelectorAll) return;
    const sources = new Map();
    root.querySelectorAll("repeat").forEach(el => {
      const key = (el.getAttribute("class") || "").trim();
      if (key && !sources.has(key)) sources.set(key, el);
    });
    const fill = (anchor, stack) => {
      if (!anchor || anchor.dataset.copy || anchor.hasAttribute("href")) return;
      if (anchor.closest("repeat")) return;
      const key = (anchor.getAttribute("class") || "").trim();
      const source = sources.get(key);
      if (!source || stack.includes(key)) return;
      anchor.dataset.copy = "1";
      anchor.replaceChildren();
      [...source.childNodes].forEach(node => anchor.appendChild(node.cloneNode(true)));
      anchor.querySelectorAll("a[class]").forEach(inner => fill(inner, stack.concat(key)));
    };
    root.querySelectorAll("a[class]").forEach(anchor => fill(anchor, []));
  }

  /**
   * tips 标签：<tips text="说明">文字</tips>
   * 渲染成上标 + notice：<sup class="tips-sup"><notice text="说明">文字</notice></sup>，
   * 悬停（或触屏点按）弹出说明，文字颜色用浅蓝，与 notice 的金色区分。
   */
  function wrapTips(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("tips").forEach(el => {
      if (el.dataset.tipsDone) return;
      el.dataset.tipsDone = "1";
      const text = el.getAttribute("text") || "";
      const inner = el.innerHTML;
      const sup = document.createElement("sup");
      sup.className = "tips-sup";
      if (text) {
        const notice = document.createElement("notice");
        notice.setAttribute("text", text);
        notice.innerHTML = inner;
        sup.appendChild(notice);
      } else {
        sup.innerHTML = inner;
      }
      el.parentNode.insertBefore(sup, el);
      el.parentNode.removeChild(el);
    });
  }

  /**
   * 可跳转的内联标签：
   *   character（角色）/ somebody（生物）/ something（物品）/ somewhere（地点）/ creature（生物，旧标签）
   *   这几种必须写 name 字段才算可跳转——带下划线、手型光标、点击回调；
   *   不写 name 时只上色，不带下划线也不可点。
   *   name 里可以写名字，也可以写 id。
   */
  const LINK_TAGS = {
    character: "onCharacterClick",
    somebody: "onSomebodyClick",
    something: "onSomethingClick",
    somewhere: "onSomewhereClick",
    creature: "onCreatureClick"
  };

  /** 读可跳转标签的目标：没写 name 返回空串（表示不可跳转） */
  function namedLinkTarget(el) {
    if (!el) return "";
    const attr = el.getAttribute("name");
    return attr != null && String(attr).trim() ? String(attr).trim() : "";
  }

  /** 正文 <a href> 只保留可跳转地址；javascript: 等危险协议去掉 */
  function safeContentHref(href) {
    const raw = String(href == null ? "" : href).trim();
    if (!raw) return "";
    if (/^(?:https?:|mailto:)/i.test(raw)) return raw;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return "";
    return raw;
  }

  function bindContentAnchors(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("a[href]").forEach(anchor => {
      if (anchor.hasAttribute("class")) return;
      [...anchor.attributes].forEach(attr => {
        if (/^on/i.test(attr.name)) anchor.removeAttribute(attr.name);
      });
      const href = safeContentHref(anchor.getAttribute("href"));
      if (!href) {
        anchor.removeAttribute("href");
        return;
      }
      anchor.setAttribute("href", href);
    });
  }

  function bindTags(root, options) {
    if (!root) return;
    const opts = options || {};
    bindSharedCopies(root);
    bindContentAnchors(root);
    wrapWideTables(root);
    bindRoleSwitch(root);
    wrapTips(root);

    // 五种可跳转标签：写了 name 才可跳转，否则只上色
    Object.keys(LINK_TAGS).forEach(tagName => {
      const callback = opts[LINK_TAGS[tagName]];
      if (typeof callback !== "function") return;
      root.querySelectorAll(tagName).forEach(el => {
        const target = namedLinkTarget(el);
        if (!target) return;
        // 标记可跳转，供 CSS 加下划线与手型光标
        el.classList.add("is-link");
        el.addEventListener("click", () => {
          const now = namedLinkTarget(el);
          if (!now) return;
          callback(now, el);
        });
      });
    });
  }

  /** 缺值占位：三维（health / hunger / sanity）为 null 时页面显示 -·-（规则见 rules/commonrules.html） */
  const EMPTY_STATE_VALUE = "-·-";

  /** 数值是否缺值：null、undefined、空串都算 */
  function isEmptyStateValue(value) {
    if (value == null) return true;
    return !String(value).trim();
  }

  /** 正常数值包 b；缺值返回 -·-（不写 b，因为 b 表示真实数值） */
  function stateValueHTML(value) {
    if (isEmptyStateValue(value)) return EMPTY_STATE_VALUE;
    return "<b>" + escapeHTML(String(value).trim()) + "</b>";
  }

  /**
   * 生成三维 / 攻击力圆圈 HTML。label 有值时，悬停圆圈显示这段说明。
   * valueHTML 传空或 -·- 占位时，state 带 is-empty 标记，供样式弱化显示。
   */
  function stateOrbHTML(kind, valueHTML, emoji, label) {
    const map = {
      health: { className: "stat-health", emoji: "❤️" },
      hunger: { className: "stat-hunger", emoji: "🍗" },
      sanity: { className: "stat-sanity", emoji: "🧠" },
      attack: { className: "stat-attack", emoji: "⚔️" },
      formula: { className: "stat-formula", emoji: "🧪" },
      compost: { className: "stat-compost", emoji: "🍂" },
      manure: { className: "stat-manure", emoji: "💩" },
      water: { className: "stat-water", emoji: "💧" }
    };
    const conf = map[kind] || map.health;
    const face = emoji || conf.emoji;
    let orb = '<span class="stat-orb ' + conf.className + '"><span class="stat-emoji">' + face + "</span></span>";
    if (label) {
      const text = String(label).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      orb = '<notice text="' + text + '">' + orb + "</notice>";
    }
    const empty = isEmptyStateValue(valueHTML) || String(valueHTML).trim() === EMPTY_STATE_VALUE;
    return (
      "<state" + (empty ? ' class="is-empty"' : "") + ">" +
      orb +
      '<span class="stat-value">' + (empty ? EMPTY_STATE_VALUE : String(valueHTML)) + "</span>" +
      "</state>"
    );
  }

  function statesHTML(items) {
    const list = Array.isArray(items) ? items : [];
    return "<states>" + list.map(item => stateOrbHTML(item.kind, item.valueHTML, item.emoji, item.label)).join("") + "</states>";
  }

  let noticePinned = false;
  let noticeHideTimer = 0;
  let noticeOpts = {
    tipId: "notice-tip",
    frameSelectors: ".profile-drawer, .item-drawer, .insight-drawer, .char-notice, .notree-host, .app, .content-host, .page",
    scrollSelectors: ".profile-scroll, .item-scroll, .insight-drawer-panel, .char-notice-panel, .notree-host, .content-host",
    bindOptions: null
  };
  let noticeInstalled = false;

  function tipEl() {
    return document.getElementById(noticeOpts.tipId || "notice-tip");
  }

  function cancelNoticeHide() {
    clearTimeout(noticeHideTimer);
  }

  function scheduleNoticeHide() {
    if (noticePinned) return;
    cancelNoticeHide();
    noticeHideTimer = setTimeout(() => {
      if (noticePinned) return;
      const tip = tipEl();
      if (!tip) return;
      tip.hidden = true;
      tip._anchor = null;
    }, 220);
  }

  function noticeFrame(el) {
    const drawer = el.closest(noticeOpts.frameSelectors);
    const scroll = el.closest(noticeOpts.scrollSelectors);
    const box = (scroll || drawer || document.documentElement).getBoundingClientRect();
    const limit = (drawer || scroll || document.documentElement).getBoundingClientRect();
    const pad = 8;
    return {
      left: Math.max(limit.left + pad, pad),
      right: Math.min(limit.right - pad, window.innerWidth - pad),
      top: Math.max(box.top + 4, pad),
      bottom: Math.min(box.bottom - 4, window.innerHeight - pad)
    };
  }

  function hideNoticeTip() {
    noticePinned = false;
    cancelNoticeHide();
    const tip = tipEl();
    if (!tip) return;
    tip.hidden = true;
    tip._anchor = null;
  }

  function showNoticeTip(el) {
    cancelNoticeHide();
    const tip = tipEl();
    if (!tip) return;
    if (!el || !el.isConnected) {
      tip.hidden = true;
      return;
    }
    const text = el.getAttribute("text");
    if (!text) {
      tip.hidden = true;
      return;
    }
    const frame = noticeFrame(el);
    const maxW = frame.right - frame.left;
    const maxH = frame.bottom - frame.top;
    if (maxW < 8 || maxH < 8) {
      tip.hidden = true;
      return;
    }
    const anchor = el.getBoundingClientRect();
    const visible =
      anchor.bottom > frame.top &&
      anchor.top < frame.bottom &&
      anchor.right > frame.left &&
      anchor.left < frame.right;
    tip._anchor = el;
    // text 里可以写 <b>、<somebody> 等标签：先按白名单转义一遍再放进气泡，
    // 这样既能让标签上色，又不会把未列入白名单的 HTML 当成结构带进来
    tip.innerHTML = escapeKeepingTags(String(text).replace(/\\n|\r?\n/g, "<br>"));
    bindTags(tip, noticeOpts.bindOptions || {});
    tip.style.maxWidth = maxW + "px";
    tip.style.maxHeight = maxH + "px";
    if (!visible) {
      tip.hidden = true;
      return;
    }
    tip.hidden = false;
    tip.style.left = frame.left + "px";
    tip.style.top = frame.top + "px";
    const box = tip.getBoundingClientRect();
    let x = anchor.left;
    let y = anchor.bottom + 6;
    if (x + box.width > frame.right) x = frame.right - box.width;
    if (x < frame.left) x = frame.left;
    if (y + box.height > frame.bottom) {
      const above = anchor.top - 6 - box.height;
      y = above >= frame.top ? above : frame.top;
    }
    if (y < frame.top) y = frame.top;
    tip.style.left = Math.round(x) + "px";
    tip.style.top = Math.round(y) + "px";
  }

  function installNoticeTips(options) {
    noticeOpts = Object.assign({}, noticeOpts, options || {});
    if (noticeInstalled) return;
    noticeInstalled = true;

    document.addEventListener("pointerover", e => {
      if (e.pointerType === "touch") return;
      const tip = tipEl();
      if (tip && (e.target === tip || tip.contains(e.target))) {
        cancelNoticeHide();
        return;
      }
      const el = e.target.closest && e.target.closest("notice");
      if (!el || !el.getAttribute("text")) return;
      noticePinned = false;
      cancelNoticeHide();
      showNoticeTip(el);
    });

    document.addEventListener("pointerout", e => {
      if (e.pointerType === "touch" || noticePinned) return;
      const tip = tipEl();
      const notice = e.target.closest && e.target.closest("notice");
      const inTip = tip && (e.target === tip || tip.contains(e.target));
      if (!notice && !inTip) return;
      const to = e.relatedTarget;
      if (notice && to && notice.contains(to)) return;
      if (tip && to && (to === tip || tip.contains(to))) return;
      if (inTip && tip._anchor && to && (to === tip._anchor || tip._anchor.contains(to))) return;
      scheduleNoticeHide();
    });

    document.addEventListener("click", e => {
      if (!window.matchMedia("(hover: none), (pointer: coarse)").matches) return;
      const el = e.target.closest && e.target.closest("notice");
      const tip = tipEl();
      if (el && el.getAttribute("text")) {
        if (noticePinned && tip && tip._anchor === el && !tip.hidden) {
          hideNoticeTip();
          return;
        }
        noticePinned = true;
        showNoticeTip(el);
        return;
      }
      if (noticePinned) hideNoticeTip();
    });

    document.addEventListener(
      "scroll",
      () => {
        const tip = tipEl();
        if (!tip || tip.hidden || !tip._anchor) return;
        if (!tip._anchor.isConnected) {
          hideNoticeTip();
          return;
        }
        showNoticeTip(tip._anchor);
      },
      true
    );
  }

  return {
    INLINE_TAGS,
    STRUCTURE_TAGS,
    EFFECT_TAGS,
    TAG_COLORS,
    escapeHTML,
    escapeKeepingTags,
    bindRoleSwitch,
    wrapWideTables,
    bindSharedCopies,
    bind: bindTags,
    bindTags,
    stateOrbHTML,
    statesHTML,
    stateValueHTML,
    isEmptyStateValue,
    EMPTY_STATE_VALUE,
    installNoticeTips,
    showNoticeTip,
    hideNoticeTip
  };
});
