/**
 * 页内查找：类似浏览器 Ctrl+F。
 * 手机顶栏置顶；电脑右上角。可关闭，再用「搜索」唤出。
 * 用法：页面加载本脚本即可，会自动挂到正文容器。
 */
(function (root) {
  const HIT = "page-find-hit";

  function $(id) {
    return document.getElementById(id);
  }

  function searchRoot() {
    return document.querySelector("#story-body") || document.querySelector("main") || document.body;
  }

  function isSkipped(node) {
    const el = node.parentElement;
    if (!el) return true;
    if (el.closest("script, style, hide, .page-find-bar, .page-find-fab, .story-toc-drawer, .story-tools-drawer, .notice-tip")) {
      return true;
    }
    if (el.closest("[hidden]")) return true;
    return false;
  }

  function clearHits(root) {
    if (!root) return;
    root.querySelectorAll("mark." + HIT).forEach(mark => {
      const parent = mark.parentNode;
      if (!parent) return;
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
      parent.removeChild(mark);
      parent.normalize();
    });
  }

  function collectTextNodes(root) {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (isSkipped(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let cur = walker.nextNode();
    while (cur) {
      nodes.push(cur);
      cur = walker.nextNode();
    }
    return nodes;
  }

  function highlightNode(textNode, query) {
    const text = textNode.nodeValue;
    const lower = text.toLowerCase();
    const q = query.toLowerCase();
    let idx = 0;
    let found = false;
    const frag = document.createDocumentFragment();
    while (idx < text.length) {
      const at = lower.indexOf(q, idx);
      if (at < 0) {
        frag.appendChild(document.createTextNode(text.slice(idx)));
        break;
      }
      found = true;
      if (at > idx) frag.appendChild(document.createTextNode(text.slice(idx, at)));
      const mark = document.createElement("mark");
      mark.className = HIT;
      mark.textContent = text.slice(at, at + query.length);
      frag.appendChild(mark);
      idx = at + query.length;
    }
    if (found && textNode.parentNode) textNode.parentNode.replaceChild(frag, textNode);
    return found;
  }

  function openDetailsFor(el) {
    let cur = el;
    while (cur) {
      if (cur.tagName === "DETAILS") cur.open = true;
      cur = cur.parentElement;
    }
  }

  function install() {
    if ($("page-find-bar")) return;

    const fab = document.createElement("button");
    fab.type = "button";
    fab.id = "page-find-fab";
    fab.className = "page-find-fab";
    fab.textContent = "搜索";
    fab.title = "搜索本页";
    fab.setAttribute("aria-controls", "page-find-bar");
    fab.setAttribute("aria-expanded", "false");

    const bar = document.createElement("div");
    bar.id = "page-find-bar";
    bar.className = "page-find-bar";
    bar.hidden = true;
    bar.setAttribute("role", "search");
    bar.innerHTML =
      '<input type="search" class="page-find-input" id="page-find-input" placeholder="搜索本页" autocomplete="off" enterkeyhint="search">' +
      '<span class="page-find-count" id="page-find-count">0/0</span>' +
      '<button type="button" class="page-find-btn" id="page-find-prev" title="上一个" aria-label="上一个">↑</button>' +
      '<button type="button" class="page-find-btn" id="page-find-next" title="下一个" aria-label="下一个">↓</button>' +
      '<button type="button" class="page-find-btn" id="page-find-close" title="关闭" aria-label="关闭搜索">×</button>';

    document.body.appendChild(fab);
    document.body.appendChild(bar);

    const input = $("page-find-input");
    const countEl = $("page-find-count");
    const prevBtn = $("page-find-prev");
    const nextBtn = $("page-find-next");
    const closeBtn = $("page-find-close");

    let hits = [];
    let index = -1;
    let timer = 0;
    let observer = null;
    let observedRoot = null;

    /** 高亮会改动正文 DOM；改动期间断开监听，避免自己触发自己导致死循环 */
    function withoutObserver(fn) {
      if (observer) observer.disconnect();
      try {
        fn();
      } finally {
        if (observer && observedRoot) {
          observer.takeRecords();
          observer.observe(observedRoot, { childList: true, subtree: true });
        }
      }
    }

    function setCount() {
      const total = hits.length;
      const cur = total && index >= 0 ? index + 1 : 0;
      countEl.textContent = cur + "/" + total;
      prevBtn.disabled = total < 1;
      nextBtn.disabled = total < 1;
    }

    function paintCurrent() {
      hits.forEach((el, i) => el.classList.toggle("is-current", i === index));
      const current = hits[index];
      if (!current) return;
      openDetailsFor(current);
      if (typeof current.scrollIntoView === "function") {
        try {
          current.scrollIntoView({ block: "center", inline: "nearest" });
        } catch (e) {
          // 旧浏览器不支持 option 对象时降级
          try { current.scrollIntoView(); } catch (e2) {}
        }
      }
    }

    function runSearch(keepIndex) {
      const rootEl = searchRoot();
      const query = String(input.value || "").trim();
      withoutObserver(() => {
        clearHits(rootEl);
        hits = [];
        if (!query) return;
        collectTextNodes(rootEl).forEach(node => highlightNode(node, query));
        hits = [...rootEl.querySelectorAll("mark." + HIT)];
        if (!hits.length) index = -1;
        else if (keepIndex && index >= 0) index = Math.min(index, hits.length - 1);
        else index = 0;
        if (index >= 0) paintCurrent();
      });
      if (!query) index = -1;
      setCount();
    }

    function openBar() {
      bar.hidden = false;
      fab.hidden = true;
      fab.setAttribute("aria-expanded", "true");
      document.body.classList.add("page-find-open");
      input.focus();
      input.select();
      if (String(input.value || "").trim()) runSearch(true);
    }

    function closeBar() {
      bar.hidden = true;
      fab.hidden = false;
      fab.setAttribute("aria-expanded", "false");
      document.body.classList.remove("page-find-open");
      withoutObserver(() => clearHits(searchRoot()));
      hits = [];
      index = -1;
      setCount();
    }

    function step(delta) {
      if (!hits.length) return;
      index = (index + delta + hits.length) % hits.length;
      setCount();
      // 滚动/展开 details 可能触发 MutationObserver，同样要断开监听
      withoutObserver(paintCurrent);
    }

    fab.addEventListener("click", openBar);
    closeBtn.addEventListener("click", closeBar);
    prevBtn.addEventListener("click", () => step(-1));
    nextBtn.addEventListener("click", () => step(1));
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => runSearch(false), 80);
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeBar();
      }
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !bar.hidden) {
        closeBar();
      }
    });

    // 正文异步加载完成后，若搜索框开着且有关键词，自动重搜一次（防抖）
    observedRoot = searchRoot();
    if (observedRoot && window.MutationObserver) {
      let reTimer = 0;
      observer = new MutationObserver(() => {
        if (bar.hidden || !String(input.value || "").trim()) return;
        clearTimeout(reTimer);
        reTimer = setTimeout(() => runSearch(true), 150);
      });
      observer.observe(observedRoot, { childList: true, subtree: true });
    }

    setCount();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", install);
  } else {
    install();
  }

  root.PageFind = { install };
})(typeof globalThis !== "undefined" ? globalThis : window);
