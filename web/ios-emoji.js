(() => {
  "use strict";

  const APPLE_CDN = "https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64";
  const EMOJI_SEGMENT_RE =
    /((?:[\u{1F1E6}-\u{1F1FF}]{2})|(?:[0-9#*]\uFE0F?\u20E3)|(?:[\u00A9\u00AE\u2122]\uFE0F)|(?:\p{Extended_Pictographic}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?(?:\uFE0F|\uFE0E)?)*))/gu;
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "SELECT", "OPTION", "CODE", "PRE", "SVG"]);

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function emojiToCodepoints(emoji) {
    let raw = String(emoji);
    // Normalize keycaps without FE0F (e.g. "1\u20E3" -> "1\uFE0F\u20E3") to match Apple datasource filenames.
    if (/^[0-9#*]\u20E3$/.test(raw)) {
      raw = `${raw[0]}\uFE0F\u20E3`;
    }
    const cps = [];
    for (const ch of raw) {
      const cp = ch.codePointAt(0);
      if (cp !== undefined) {
        cps.push(cp.toString(16).padStart(4, "0"));
      }
    }
    return cps.join("-");
  }

  function emojiToAppleUrl(emoji) {
    return `${APPLE_CDN}/${emojiToCodepoints(emoji)}.png`;
  }

  window.__emojiFallback = function (img) {
    if (!img) return;
    const step = img.dataset.fbStep || "0";
    if (step === "0" && img.src.includes("-fe0f")) {
      img.dataset.fbStep = "1";
      img.src = img.src.replace(/-fe0f(?=-|\.png$)/g, "");
      return;
    }
    if (step === "0" && !img.src.includes("-fe0f") && /\/[0-9a-f]{4}\.png$/i.test(img.src)) {
      img.dataset.fbStep = "1";
      img.src = img.src.replace(/\.png$/i, "-fe0f.png");
      return;
    }
    const span = document.createElement("span");
    span.className = "no-ios-emoji";
    span.textContent = img.alt || "";
    if (img.parentNode) img.parentNode.replaceChild(span, img);
  };

  function makeEmojiImg(emoji, extraClass = "ios-emoji") {
    const img = document.createElement("img");
    img.className = extraClass;
    img.src = emojiToAppleUrl(emoji);
    img.alt = emoji;
    img.loading = "lazy";
    img.decoding = "async";
    img.draggable = false;
    img.onerror = function () {
      window.__emojiFallback(this);
    };
    return img;
  }

  function appleEmojiHtml(emoji, extraClass = "ios-emoji") {
    if (!emoji) return "";
    const url = emojiToAppleUrl(emoji);
    const safeAlt = escapeHtml(emoji);
    return `<img class="${extraClass}" src="${url}" alt="${safeAlt}" loading="lazy" decoding="async" draggable="false" onerror="window.__emojiFallback(this)">`;
  }

  function formatTextWithAppleEmojis(text) {
    const raw = String(text || "");
    if (!raw) return "";
    let out = "";
    let lastIndex = 0;
    EMOJI_SEGMENT_RE.lastIndex = 0;
    let match;
    while ((match = EMOJI_SEGMENT_RE.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(raw.slice(lastIndex, match.index));
      }
      out += appleEmojiHtml(match[0], "ios-emoji");
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < raw.length) {
      out += escapeHtml(raw.slice(lastIndex));
    }
    return out;
  }

  function upgradeTextNode(textNode) {
    if (!textNode || textNode.nodeType !== 3) return;
    const val = textNode.nodeValue;
    if (!val) return;
    EMOJI_SEGMENT_RE.lastIndex = 0;
    if (!EMOJI_SEGMENT_RE.test(val)) return;

    const parent = textNode.parentNode;
    if (!parent || parent.nodeType !== 1) return;
    if (SKIP_TAGS.has(parent.tagName) || parent.closest(".no-ios-emoji, svg")) return;

    const frag = document.createDocumentFragment();
    let lastIndex = 0;
    EMOJI_SEGMENT_RE.lastIndex = 0;
    let match;
    while ((match = EMOJI_SEGMENT_RE.exec(val)) !== null) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(val.slice(lastIndex, match.index)));
      }
      frag.appendChild(makeEmojiImg(match[0], "ios-emoji"));
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < val.length) {
      frag.appendChild(document.createTextNode(val.slice(lastIndex)));
    }
    parent.replaceChild(frag, textNode);
  }

  function upgradeNode(root) {
    if (!root) return;
    if (root.nodeType === 3) {
      upgradeTextNode(root);
      return;
    }
    if (root.nodeType !== 1) return;
    if (SKIP_TAGS.has(root.tagName) || root.classList.contains("no-ios-emoji")) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const list = [];
    let node;
    while ((node = walker.nextNode())) {
      list.push(node);
    }
    for (const tn of list) upgradeTextNode(tn);
  }

  let observerStarted = false;
  function observeDocument() {
    if (observerStarted || typeof MutationObserver === "undefined" || !document.body) return;
    observerStarted = true;
    upgradeNode(document.body);
    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData") {
          upgradeTextNode(m.target);
        } else if (m.type === "childList") {
          for (const added of m.addedNodes) upgradeNode(added);
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  window.TeleEmoji = {
    escapeHtml,
    emojiToAppleUrl,
    appleEmojiHtml,
    formatTextWithAppleEmojis,
    upgradeNode,
    observeDocument,
  };
})();
