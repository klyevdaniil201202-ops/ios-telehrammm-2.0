(() => {
  "use strict";

  const EMOJIS = [
    "😀","😃","😄","😁","😆","😂","🤣","😊","😇","🙂","😉","😍","🥰","😘","😋","😜",
    "🤪","😎","🤩","🥳","😏","😒","😔","😢","😭","😡","🤯","😱","🤔","🫡","🤫","🤭",
    "👍","👎","👏","🙌","🤝","🙏","💪","❤️","🧡","💛","💚","💙","💜","🔥","✨","🎉",
    "🚀","⚡","💯","👀","🎵","📸","📎","✅","❌","❓","❗"
  ];
  const STICKERS = ["😎","🥳","🚀","🔥","❤️‍🔥","🤯","😂","🤝","🫡","🫶","🎉","👑","🐱","🐶","🦊","⚡"];
  const PREMIUM_EMOJI_ANIMS = {
    "💎": "sparkle",
    "👑": "float",
    "🔥": "pulse",
    "⚡": "zap",
    "🚀": "float",
    "💖": "beat",
    "🌟": "spin",
    "🦊": "bounce",
    "🛸": "float",
    "🦋": "bounce",
    "🌈": "sparkle",
    "🎭": "pulse",
  };
  const PREMIUM_EMOJIS = Object.entries(PREMIUM_EMOJI_ANIMS).map(([emoji, anim]) => ({ emoji, anim }));
  const WALLPAPERS = [
    { id: "classic", name: "Liquid Glass (Светлый iOS)" },
    { id: "emerald", name: "Классика Telegram (Зелёный)" },
    { id: "ocean", name: "Океан" },
    { id: "sunset", name: "Закат" },
    { id: "midnight", name: "Полночь" },
    { id: "minimal", name: "Минимализм (без узора)" },
  ];

  const state = {
    token: localStorage.getItem("telefree_token") || "",
    serverUrl: localStorage.getItem("telefree_server_url") || (window.__TELEFREE_DEFAULT_SERVER__ || ""),
    theme: localStorage.getItem("telefree_theme") || "dark",
    wallpaper: localStorage.getItem("telefree_wallpaper") || "classic",
    animations: localStorage.getItem("telefree_animations") || "on",
    profileV2: localStorage.getItem("telefree_profile_v2") || "on",
    user: null,
    config: { app_name: "TeleFree", max_upload_mb: 15, ice_servers: [{ urls: ["stun:stun.l.google.com:19302"] }] },
    chats: [],
    stories: [],
    activeChatId: null,
    activeFolder: "all",
    messagesByChat: new Map(),
    hasMoreByChat: new Map(),
    typingByChat: new Map(),
    searchQuery: "",
    inChatSearch: "",
    replyTo: null,
    editingMsg: null,
    contextMsg: null,
    ws: null,
    wsReconnectDelay: 1000,
    wsPingTimer: null,
    lastTypingSentAt: 0,
    recorder: null,
    recChunks: [],
    recStartedAt: 0,
    recTimerInterval: null,
    recCancelled: false,
    activeAudio: null,
    call: null
  };

  const $ = (id) => document.getElementById(id);

  function isNativeShell() {
    return (
      Boolean(window.Capacitor) ||
      location.protocol === "capacitor:" ||
      location.protocol === "file:"
    );
  }

  function getServerBase() {
    const custom = (state.serverUrl || "").trim().replace(/\/+$/, "");
    if (custom) return custom;
    if (!isNativeShell()) return window.location.origin;
    return "";
  }

  function resolveMediaUrl(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return `${getServerBase()}${path}`;
  }

  function wsUrl(token) {
    const u = new URL(getServerBase());
    u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
    u.pathname = "/ws";
    u.search = `?token=${encodeURIComponent(token)}`;
    return u.toString();
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initialsOf(name) {
    const parts = (name || "?").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0] || "?").slice(0, 2).toUpperCase();
  }

  function formatTime(iso) {
    if (!iso) return "";
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function formatDateDivider(iso) {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = (a, b) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
    if (sameDay(d, now)) return "Сегодня";
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (sameDay(d, yesterday)) return "Вчера";
    return d.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  }

  function formatLastSeen(iso) {
    if (!iso) return "был(а) недавно";
    const d = new Date(iso);
    const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return "был(а) только что";
    if (diffSec < 3600) return `был(а) ${Math.floor(diffSec / 60)} мин. назад`;
    if (diffSec < 86400) return `был(а) сегодня в ${formatTime(iso)}`;
    return `был(а) ${d.toLocaleDateString("ru-RU")}`;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDuration(sec) {
    const total = Math.max(0, Math.round(sec || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  let toastTimer = null;
  function showToast(text) {
    const el = $("toast");
    el.textContent = text;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  function spawnReactionBurst(emoji, clientX, clientY) {
    if (state.animations === "off") return;
    const layer = $("burst-layer");
    const x = clientX || window.innerWidth / 2;
    const y = clientY || window.innerHeight / 2;
    for (let i = 0; i < 3; i++) {
      const node = document.createElement("div");
      node.className = "burst-item";
      node.textContent = emoji;
      node.style.left = `${x + (i - 1) * 18}px`;
      node.style.top = `${y - i * 6}px`;
      node.style.animationDelay = `${i * 0.06}s`;
      layer.appendChild(node);
      setTimeout(() => node.remove(), 1000);
    }
  }

  const iosEmoji = (em, cls = "ios-emoji") =>
    window.TeleEmoji ? window.TeleEmoji.appleEmojiHtml(em, cls) : escapeHtml(em);
  const formatIosText = (txt) =>
    window.TeleEmoji ? window.TeleEmoji.formatTextWithAppleEmojis(txt) : escapeHtml(txt);
  const nftSvg = (slug, modelName, size = 80, opts = {}) =>
    window.TeleNftModels ? window.TeleNftModels.renderNftModelSvg(slug, modelName, size, opts) : "";

  function renderPremiumEmojiHtml(emoji) {
    if (!emoji) return "";
    const anim = PREMIUM_EMOJI_ANIMS[emoji] || "sparkle";
    return `<span class="prem-emoji prem-anim-${anim}">${iosEmoji(emoji)}</span>`;
  }

  function renderBadgesHtml(user) {
    if (!user) return "";
    let out = "";
    if (user.is_premium) {
      out += `<span class="prem-badge" title="TeleFree Premium">✦</span>`;
    }
    if (user.emoji_status) {
      out += ` <span title="Эмодзи-статус">${renderPremiumEmojiHtml(user.emoji_status)}</span>`;
    }
    return out;
  }

  function renderAvatar(el, { title, avatarUrl, accentColor, isOnline, type }) {
    el.innerHTML = "";
    el.style.background = accentColor || "#3390ec";
    if (type === "saved") {
      el.style.background = "linear-gradient(145deg, #37aee2, #007aff)";
      el.innerHTML = `<svg viewBox="0 0 24 24" width="52%" height="52%" fill="#fff" aria-hidden="true"><path d="M6 3.5A1.5 1.5 0 0 1 7.5 2h9A1.5 1.5 0 0 1 18 3.5v18l-6-4.2L6 21.5V3.5z"/></svg>`;
    } else if (avatarUrl) {
      const img = document.createElement("img");
      img.src = resolveMediaUrl(avatarUrl);
      img.alt = title || "";
      el.appendChild(img);
    } else {
      el.textContent = initialsOf(title);
    }
    if (isOnline) {
      const dot = document.createElement("span");
      dot.className = "online-dot";
      el.appendChild(dot);
    }
  }

  async function apiFetch(path, options = {}) {
    const base = getServerBase();
    if (!base) throw new Error("Укажите адрес сервера (URL вашего хоста).");
    const headers = new Headers(options.headers || {});
    if (state.token) headers.set("Authorization", `Bearer ${state.token}`);
    if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${base}${path}`, { ...options, headers });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { detail: text }; }
    if (!res.ok) {
      if (res.status === 401 && state.user) logout();
      throw new Error(data.detail || `Ошибка сервера (${res.status})`);
    }
    return data;
  }

  // ---------- Appearance, Theme & iOS Preferences ----------

  const DEFAULT_PREFS = {
    fontSize: 15,
    bubbleRadius: 17,
    notifPrivate: true,
    notifGroups: true,
    notifChannels: true,
    notifSound: true,
    notifVibrate: true,
    privacyPhone: "Контакты",
    privacyLastSeen: "Все",
    privacyCalls: "Все",
    passcode: "",
    language: "Русский",
    folders: [
      { id: "all", name: "Все чаты", enabled: true, locked: true },
      { id: "direct", name: "Личные", enabled: true },
      { id: "group", name: "Группы", enabled: true },
      { id: "channel", name: "Каналы", enabled: true },
    ],
  };

  function getPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem("telefree_prefs") || "{}");
      return { ...DEFAULT_PREFS, ...saved };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(patch) {
    const next = { ...getPrefs(), ...patch };
    localStorage.setItem("telefree_prefs", JSON.stringify(next));
    applyPrefsToDom(next);
    return next;
  }

  function applyPrefsToDom(prefs = getPrefs()) {
    document.documentElement.style.setProperty("--msg-font-size", `${prefs.fontSize || 15}px`);
    document.documentElement.style.setProperty("--bubble-radius", `${prefs.bubbleRadius || 17}px`);
    document.querySelectorAll(".folder-tab").forEach((tab) => {
      const f = (prefs.folders || []).find((x) => x.id === tab.dataset.folder);
      if (f && !f.locked) tab.classList.toggle("hidden", !f.enabled);
    });
  }

  function applyTheme(theme) {
    state.theme = ["dark", "night-blue"].includes(theme) ? theme : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem("telefree_theme", state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = state.theme === "dark" ? "#000000" : state.theme === "night-blue" ? "#19232f" : "#0088ff";
    const icon = $("theme-icon");
    if (icon) icon.textContent = state.theme === "light" ? "🌙" : "☀️";
    const ms = $("mobile-settings-view");
    if (ms && !ms.classList.contains("hidden") && state.user) renderMobileSettings();
  }

  function applyWallpaper(wp) {
    state.wallpaper = wp || "classic";
    document.documentElement.setAttribute("data-wallpaper", state.wallpaper);
    localStorage.setItem("telefree_wallpaper", state.wallpaper);
  }

  function applyAnimations(flag) {
    state.animations = flag === "off" ? "off" : "on";
    document.documentElement.setAttribute("data-animations", state.animations);
    localStorage.setItem("telefree_animations", state.animations);
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && !isNativeShell()) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }

  // ---------- Auth Flow ----------

  let authMode = "login";

  function setAuthMode(mode) {
    authMode = mode;
    $("tab-login").classList.toggle("active", mode === "login");
    $("tab-register").classList.toggle("active", mode === "register");
    $("register-name-wrap").classList.toggle("hidden", mode === "login");
    $("auth-display-name").required = mode === "register";
    $("auth-submit").textContent = mode === "login" ? "Войти" : "Создать аккаунт";
    $("auth-error").classList.add("hidden");
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errEl = $("auth-error");
    errEl.classList.add("hidden");

    const customUrl = $("auth-server-url").value.trim().replace(/\/+$/, "");
    state.serverUrl = customUrl;
    if (customUrl) localStorage.setItem("telefree_server_url", customUrl);
    else localStorage.removeItem("telefree_server_url");

    const username = $("auth-username").value.trim();
    const password = $("auth-password").value;
    const displayName = $("auth-display-name").value.trim();

    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const body = authMode === "login" ? { username, password } : { username, display_name: displayName, password };
      const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(body) });
      state.token = data.token;
      state.user = data.user;
      localStorage.setItem("telefree_token", state.token);
      await startAppSession();
    } catch (err) {
      errEl.textContent = err.message || "Не удалось выполнить вход";
      errEl.classList.remove("hidden");
    }
  }

  function logout() {
    endCall(false);
    if (state.ws) { state.ws.close(); state.ws = null; }
    clearInterval(state.wsPingTimer);
    state.token = "";
    state.user = null;
    state.chats = [];
    state.activeChatId = null;
    state.messagesByChat.clear();
    localStorage.removeItem("telefree_token");
    $("app-shell").classList.add("hidden");
    $("auth-screen").classList.remove("hidden");
    closeDrawer();
  }

  // ---------- App Session ----------

  async function startAppSession() {
    $("auth-screen").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    renderDrawerProfile();
    try { state.config = await apiFetch("/api/config"); } catch {}
    await refreshChats();
    await refreshStories();
    connectWebSocket();
  }

  function renderDrawerProfile() {
    if (!state.user) return;
    renderAvatar($("drawer-avatar"), {
      title: state.user.display_name,
      avatarUrl: state.user.avatar_url,
      accentColor: state.user.name_color || state.user.accent_color,
      isOnline: true,
    });
    const banner = $("drawer-profile-banner");
    if (state.user.name_color) {
      banner.style.background = `linear-gradient(135deg, ${state.user.name_color}, #1e293b)`;
    } else {
      banner.style.background = "";
    }
    $("drawer-name").innerHTML = `${escapeHtml(state.user.display_name)}${renderBadgesHtml(state.user)}`;
    const phonePart = state.user.phone_number ? ` · ${escapeHtml(state.user.phone_number)}` : "";
    $("drawer-username").textContent = `@${state.user.username}${phonePart}`;
    $("drawer-stars-chip").textContent = `⭐ ${state.user.stars_balance ?? 0}`;
    if ($("rail-avatar")) {
      renderAvatar($("rail-avatar"), {
        title: state.user.display_name,
        avatarUrl: state.user.avatar_url,
        accentColor: state.user.name_color || state.user.accent_color,
      });
    }
  }

  async function refreshChats() {
    const data = await apiFetch("/api/chats");
    state.chats = data.chats || [];
    renderChatList();
    if (state.activeChatId) {
      const active = getActiveChat();
      if (active) {
        renderChatHeader(active);
        renderPinnedBanner(active);
        renderComposerAccess(active);
      } else {
        closeActiveChat();
      }
    }
  }

  function getActiveChat() {
    return state.chats.find((c) => c.id === state.activeChatId) || null;
  }

  // ---------- WebSocket Real-Time ----------

  function connectWebSocket() {
    if (!state.token || !getServerBase()) return;
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) return;

    $("ws-status-bar").classList.remove("hidden");
    const ws = new WebSocket(wsUrl(state.token));
    state.ws = ws;

    ws.onopen = () => {
      state.wsReconnectDelay = 1000;
      $("ws-status-bar").classList.add("hidden");
      clearInterval(state.wsPingTimer);
      state.wsPingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" }));
      }, 20000);
    };

    ws.onmessage = (event) => {
      try { handleWsEvent(JSON.parse(event.data)); } catch {}
    };

    ws.onclose = (ev) => {
      clearInterval(state.wsPingTimer);
      if (ev.code === 4001) { logout(); return; }
      if (!state.token) return;
      $("ws-status-bar").classList.remove("hidden");
      const delay = state.wsReconnectDelay;
      state.wsReconnectDelay = Math.min(15000, delay * 1.6);
      setTimeout(connectWebSocket, delay);
    };
  }

  function handleWsEvent(ev) {
    switch (ev.type) {
      case "message:new": {
        const msg = ev.message;
        const list = state.messagesByChat.get(msg.chat_id);
        if (list && !list.some((m) => m.id === msg.id)) list.push(msg);

        const chat = state.chats.find((c) => c.id === msg.chat_id);
        if (chat) {
          chat.last_message = msg;
          chat.sort_ts = msg.created_at;
          if (msg.sender_id !== state.user.id && state.activeChatId !== msg.chat_id) {
            chat.unread_count = (chat.unread_count || 0) + 1;
          }
          sortChats();
          renderChatList();
        } else {
          refreshChats().catch(() => {});
        }
        if (state.activeChatId === msg.chat_id) {
          renderMessages(true, "last");
          if (msg.sender_id !== state.user.id) markRead(msg.chat_id, msg.id);
        }
        break;
      }
      case "message:edited": {
        const msg = ev.message;
        const list = state.messagesByChat.get(msg.chat_id);
        if (list) {
          const idx = list.findIndex((m) => m.id === msg.id);
          if (idx >= 0) list[idx] = msg;
        }
        const chat = state.chats.find((c) => c.id === msg.chat_id);
        if (chat && chat.last_message && chat.last_message.id === msg.id) chat.last_message = msg;
        renderChatList();
        if (state.activeChatId === msg.chat_id) renderMessages(false, "none");
        break;
      }
      case "message:deleted": {
        const list = state.messagesByChat.get(ev.chat_id);
        if (list) state.messagesByChat.set(ev.chat_id, list.filter((m) => m.id !== ev.message_id));
        refreshChats().catch(() => {});
        if (state.activeChatId === ev.chat_id) renderMessages(false, "none");
        break;
      }
      case "message:reaction": {
        const list = state.messagesByChat.get(ev.chat_id);
        if (list) {
          const target = list.find((m) => m.id === ev.message_id);
          if (target) {
            target.reactions = (ev.reactions || []).map((r) => ({
              emoji: r.emoji,
              count: r.count,
              me: Array.isArray(r.user_ids) && r.user_ids.includes(state.user.id),
            }));
          }
        }
        if (state.activeChatId === ev.chat_id) renderMessages(false, "none");
        break;
      }
      case "message:stars": {
        const list = state.messagesByChat.get(ev.chat_id);
        if (list) {
          const target = list.find((m) => m.id === ev.message_id);
          if (target) target.stars_count = ev.stars_count;
        }
        if (state.activeChatId === ev.chat_id) renderMessages(false, "none");
        break;
      }
      case "chat:read": {
        const chat = state.chats.find((c) => c.id === ev.chat_id);
        if (chat && ev.last_read_msg_id > (chat.other_last_read_msg_id || 0)) {
          chat.other_last_read_msg_id = ev.last_read_msg_id;
          renderChatList();
          if (state.activeChatId === ev.chat_id) renderMessages(false, "none");
        }
        break;
      }
      case "chat:updated":
      case "user:updated": {
        if (ev.user && state.user && ev.user.id === state.user.id) {
          state.user = ev.user;
          renderDrawerProfile();
        }
        refreshChats().catch(() => {});
        break;
      }
      case "story:new": {
        refreshStories().catch(() => {});
        break;
      }
      case "presence": {
        let touchedActive = false;
        for (const c of state.chats) {
          if (c.other_user && c.other_user.id === ev.user_id) {
            c.other_user.is_online = ev.is_online;
            c.other_user.last_seen_at = ev.last_seen_at;
            if (c.id === state.activeChatId) touchedActive = true;
          }
        }
        renderChatList();
        if (touchedActive) {
          const active = getActiveChat();
          if (active) renderChatHeader(active);
        }
        break;
      }
      case "typing": {
        const map = state.typingByChat.get(ev.chat_id) || new Map();
        if (ev.action === "cancel") map.delete(ev.user_id);
        else map.set(ev.user_id, { name: ev.display_name, action: ev.action, expiresAt: Date.now() + 3500 });
        state.typingByChat.set(ev.chat_id, map);
        renderChatList();
        if (state.activeChatId === ev.chat_id) {
          const active = getActiveChat();
          if (active) renderChatHeader(active);
        }
        setTimeout(() => pruneTyping(ev.chat_id), 3600);
        break;
      }
      case "call:offer":
      case "call:answer":
      case "call:ice":
      case "call:hangup":
      case "call:reject":
        handleCallSignal(ev);
        break;
    }
  }

  function pruneTyping(chatId) {
    const map = state.typingByChat.get(chatId);
    if (!map) return;
    const now = Date.now();
    let changed = false;
    for (const [uid, info] of map.entries()) {
      if (info.expiresAt <= now) { map.delete(uid); changed = true; }
    }
    if (changed) {
      renderChatList();
      if (state.activeChatId === chatId) {
        const active = getActiveChat();
        if (active) renderChatHeader(active);
      }
    }
  }

  function getTypingText(chatId) {
    const map = state.typingByChat.get(chatId);
    if (!map || map.size === 0) return "";
    const entries = Array.from(map.values()).filter((v) => v.expiresAt > Date.now());
    if (!entries.length) return "";
    const first = entries[0];
    const verb = first.action === "recording" ? "записывает голосовое" : "печатает";
    return entries.length === 1 ? `${first.name} ${verb}` : `${entries.length} чел. печатают`;
  }

  function sortChats() {
    state.chats.sort((a, b) => {
      const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      return (b.sort_ts || "").localeCompare(a.sort_ts || "");
    });
  }

  // ---------- Sidebar & Global Search ----------

  let searchTimer = null;

  // ---------- Stories & Folder Badges ----------

  let storyTimer = null;

  async function refreshStories() {
    try {
      const res = await apiFetch("/api/stories");
      state.stories = res.stories || [];
      renderStoriesStrip();
    } catch {}
  }

  function renderStoriesStrip() {
    const strip = $("stories-strip");
    if (!strip) return;
    strip.innerHTML = "";

    const addPill = document.createElement("div");
    addPill.className = "story-pill";
    addPill.onclick = openCreateStoryModal;
    const addRing = document.createElement("div");
    addRing.className = "story-ring add-own";
    const av = document.createElement("div");
    av.className = "avatar";
    renderAvatar(av, {
      title: state.user ? state.user.display_name : "+",
      avatarUrl: state.user ? state.user.avatar_url : null,
      accentColor: state.user ? (state.user.name_color || state.user.accent_color) : "#3390ec",
    });
    const plus = document.createElement("span");
    plus.className = "story-add-plus";
    plus.textContent = "+";
    addRing.append(av, plus);
    const lbl = document.createElement("div");
    lbl.className = "story-pill-name";
    lbl.textContent = "История";
    addPill.append(addRing, lbl);
    strip.appendChild(addPill);

    for (const st of state.stories) {
      const pill = document.createElement("div");
      pill.className = "story-pill";
      pill.onclick = () => openStoryViewer(st);
      const ring = document.createElement("div");
      ring.className = "story-ring";
      const sav = document.createElement("div");
      sav.className = "avatar";
      renderAvatar(sav, {
        title: st.user.display_name,
        avatarUrl: st.user.avatar_url,
        accentColor: st.user.name_color || st.user.accent_color,
      });
      ring.appendChild(sav);
      const slbl = document.createElement("div");
      slbl.className = "story-pill-name";
      slbl.textContent = st.user.id === state.user.id ? "Вы" : st.user.display_name;
      pill.append(ring, slbl);
      strip.appendChild(pill);
    }
  }

  function openStoryViewer(st) {
    clearTimeout(storyTimer);
    const viewer = $("story-viewer");
    const card = $("story-card");
    card.style.background = st.bg_color || "linear-gradient(135deg,#3390ec,#7c3aed)";
    renderAvatar($("story-user-av"), {
      title: st.user.display_name,
      avatarUrl: st.user.avatar_url,
      accentColor: st.user.accent_color,
    });
    $("story-user-name").innerHTML = `${escapeHtml(st.user.display_name)}${renderBadgesHtml(st.user)}`;
    $("story-time").textContent = formatTime(st.created_at);
    const mediaWrap = $("story-media-wrap");
    mediaWrap.innerHTML = "";
    if (st.media_url) {
      const img = document.createElement("img");
      img.src = resolveMediaUrl(st.media_url);
      mediaWrap.appendChild(img);
    }
    $("story-caption").textContent = st.caption || "";
    const delBtn = $("story-delete-btn");
    delBtn.classList.toggle("hidden", st.user.id !== state.user.id);
    delBtn.onclick = async () => {
      await apiFetch(`/api/stories/${st.id}`, { method: "DELETE" });
      viewer.classList.add("hidden");
      await refreshStories();
    };
    const fill = $("story-progress-fill");
    fill.style.transition = "none";
    fill.style.width = "0%";
    viewer.classList.remove("hidden");
    requestAnimationFrame(() => {
      fill.style.transition = "width 6s linear";
      fill.style.width = "100%";
    });
    storyTimer = setTimeout(() => viewer.classList.add("hidden"), 6200);
  }

  function openCreateStoryModal() {
    openModal("Новая история (24 часа)", (body) => {
      const form = document.createElement("form");
      form.className = "auth-form";
      form.innerHTML = `
        <div class="field-group">
          <label>Текст истории</label>
          <textarea id="st-caption" rows="3" maxlength="300" placeholder="Что нового?"></textarea>
        </div>
        <div class="field-group">
          <label>Фото (необязательно)</label>
          <input id="st-file" type="file" accept="image/*">
        </div>
        <button type="submit" class="btn-primary">Опубликовать историю</button>
      `;
      body.appendChild(form);
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          let mediaId = null;
          const file = form.querySelector("#st-file").files[0];
          if (file) {
            const up = await uploadFile(file);
            mediaId = up.media_id;
          }
          await apiFetch("/api/stories", {
            method: "POST",
            body: JSON.stringify({
              caption: form.querySelector("#st-caption").value.trim(),
              media_id: mediaId,
            }),
          });
          closeModal();
          await refreshStories();
          showToast("История опубликована!");
        } catch (err) {
          showToast(err.message);
        }
      };
    });
  }

  function updateFolderBadges() {
    const counts = { all: 0, direct: 0, group: 0, channel: 0 };
    for (const c of state.chats) {
      const u = c.unread_count || 0;
      counts.all += u;
      if (c.type === "direct" || c.type === "saved") counts.direct += u;
      else if (c.type === "group") counts.group += u;
      else if (c.type === "channel") counts.channel += u;
    }
    for (const [key, val] of Object.entries(counts)) {
      for (const prefix of ["fbadge", "rbadge"]) {
        const el = $(`${prefix}-${key}`);
        if (!el) continue;
        el.textContent = val > 99 ? "99+" : String(val);
        el.classList.toggle("hidden", val <= 0);
      }
    }
    const mobBadge = $("mob-unread-badge");
    if (mobBadge) {
      mobBadge.textContent = counts.all > 99 ? "99+" : String(counts.all);
      mobBadge.classList.toggle("hidden", counts.all <= 0);
    }
  }

  let chatCtxTarget = null;
  function openChatContextMenu(ev, chat) {
    ev.preventDefault();
    ev.stopPropagation();
    chatCtxTarget = chat;
    const menu = $("chat-ctx-menu");
    $("cctx-pin").textContent = chat.pinned ? "Открепить чат" : "📌 Закрепить чат";
    $("cctx-mute").textContent = chat.muted ? "🔔 Включить звук" : "🔕 Без звука";
    $("cctx-leave").classList.toggle("hidden", chat.type === "saved");
    menu.classList.remove("hidden");
    $("msg-menu-backdrop").classList.remove("hidden");
    menu.style.left = `${Math.min(window.innerWidth - 260, Math.max(10, ev.clientX || 40))}px`;
    menu.style.top = `${Math.min(window.innerHeight - 170, Math.max(10, ev.clientY || 120))}px`;
  }

  function renderChatList() {
    updateFolderBadges();
    const container = $("chat-list");
    if (state.searchQuery.trim()) return;

    const filtered = state.chats.filter((c) => {
      if (state.activeFolder === "all") return true;
      if (state.activeFolder === "direct") return c.type === "direct" || c.type === "saved";
      return c.type === state.activeFolder;
    });

    container.innerHTML = "";
    if (!filtered.length) {
      container.innerHTML = `<div class="empty-pill" style="margin:24px auto;background:var(--bg-secondary);color:var(--text-sec);">Чатов пока нет. Найдите людей через поиск сверху!</div>`;
      return;
    }

    for (const chat of filtered) {
      const item = document.createElement("div");
      item.className = `chat-item${chat.id === state.activeChatId ? " active" : ""}`;
      item.addEventListener("click", () => openChat(chat.id));
      item.addEventListener("contextmenu", (ev) => openChatContextMenu(ev, chat));

      const av = document.createElement("div");
      av.className = "avatar";
      renderAvatar(av, {
        title: chat.title,
        avatarUrl: chat.avatar_url,
        accentColor: chat.accent_color,
        isOnline: chat.other_user ? chat.other_user.is_online : false,
        type: chat.type,
      });

      const main = document.createElement("div");
      main.className = "chat-item-main";

      const top = document.createElement("div");
      top.className = "chat-item-top";

      const titleSpan = document.createElement("span");
      titleSpan.className = "chat-item-title";
      const prefix = chat.type === "channel" ? "📢 " : chat.type === "group" ? "👥 " : "";
      titleSpan.innerHTML = `${prefix}${escapeHtml(chat.title)}${chat.other_user ? renderBadgesHtml(chat.other_user) : ""}`;

      const timeSpan = document.createElement("span");
      timeSpan.className = "chat-item-time";
      const last = chat.last_message;
      if (last && last.sender_id === state.user.id && chat.type !== "saved") {
        const isRead = last.id <= (chat.other_last_read_msg_id || 0);
        const tick = document.createElement("span");
        tick.className = `chat-item-tick${isRead ? " read" : ""}`;
        tick.textContent = isRead ? "✓✓" : "✓";
        timeSpan.appendChild(tick);
      }
      if (last) {
        timeSpan.appendChild(document.createTextNode(formatTime(last.created_at)));
      }
      top.append(titleSpan, timeSpan);

      const bottom = document.createElement("div");
      bottom.className = "chat-item-bottom";

      const preview = document.createElement("span");
      preview.className = "chat-item-preview";
      const typingText = getTypingText(chat.id);
      if (typingText) {
        preview.innerHTML = `${escapeHtml(typingText)}<span class="typing-dots"><i></i><i></i><i></i></span>`;
        preview.style.color = chat.id === state.activeChatId ? "#fff" : "var(--accent)";
      } else if (last) {
        let bodyText = last.content;
        if (last.type === "image") bodyText = bodyText ? `🖼 ${bodyText}` : "🖼 Фотография";
        else if (last.type === "video") bodyText = bodyText ? `🎥 ${bodyText}` : `🎥 Видео${last.media_duration ? ` (${formatDuration(last.media_duration)})` : ""}`;
        else if (last.type === "video_note") bodyText = `📹 Видеосообщение (${formatDuration(last.media_duration)})`;
        else if (last.type === "voice") bodyText = `🎤 Голосовое (${formatDuration(last.media_duration)})`;
        else if (last.type === "file") bodyText = `📎 ${last.media_name || "Файл"}`;
        else if (last.type === "sticker" || last.type === "premium_emoji") bodyText = `${last.content} Стикер`;
        else if (last.type === "gift") bodyText = `🎁 Подарок NFT`;
        else if (last.type === "stars") bodyText = `⭐ ${last.content}`;

        if (chat.type === "group" && last.type !== "system" && last.sender) {
          const senderPrefix = last.sender_id === state.user.id ? "Вы" : last.sender.display_name;
          bodyText = `${senderPrefix}: ${bodyText}`;
        }
        preview.innerHTML = formatIosText(bodyText);
      } else {
        preview.textContent = chat.type === "channel" ? "Канал создан" : "Нет сообщений";
      }

      bottom.appendChild(preview);

      if (chat.unread_count > 0) {
        const badge = document.createElement("span");
        badge.className = `badge-unread${chat.muted ? " muted" : ""}`;
        badge.textContent = String(chat.unread_count);
        bottom.appendChild(badge);
      } else if (chat.pinned) {
        const pin = document.createElement("span");
        pin.style.fontSize = "12px";
        pin.textContent = "📌";
        bottom.appendChild(pin);
      }

      main.append(top, bottom);
      item.append(av, main);
      container.appendChild(item);
    }
  }

  async function runGlobalSearch(q) {
    const container = $("chat-list");
    if (!q.trim()) { renderChatList(); return; }
    try {
      const res = await apiFetch(`/api/search?q=${encodeURIComponent(q.trim())}`);
      container.innerHTML = "";
      const users = res.users || [];
      const pubChats = res.public_chats || [];

      if (users.length) {
        const lbl = document.createElement("div");
        lbl.className = "section-label";
        lbl.textContent = "Люди";
        container.appendChild(lbl);
        for (const u of users) {
          const row = document.createElement("div");
          row.className = "chat-item";
          row.addEventListener("click", () => startDirectWithUser(u.id));
          const av = document.createElement("div");
          av.className = "avatar";
          renderAvatar(av, {
            title: u.display_name,
            avatarUrl: u.avatar_url,
            accentColor: u.name_color || u.accent_color,
            isOnline: u.is_online,
          });
          const main = document.createElement("div");
          main.className = "chat-item-main";
          main.innerHTML = `<div class="chat-item-title">${escapeHtml(u.display_name)}${renderBadgesHtml(u)}</div>
            <div class="chat-item-preview">@${escapeHtml(u.username)} · ${u.is_online ? "в сети" : formatLastSeen(u.last_seen_at)}</div>`;
          row.append(av, main);
          container.appendChild(row);
        }
      }

      if (pubChats.length) {
        const lbl = document.createElement("div");
        lbl.className = "section-label";
        lbl.textContent = "Публичные группы и каналы";
        container.appendChild(lbl);
        for (const c of pubChats) {
          const row = document.createElement("div");
          row.className = "chat-item";
          row.addEventListener("click", () => joinOrOpenPublicChat(c.id));
          const av = document.createElement("div");
          av.className = "avatar";
          renderAvatar(av, { title: c.title, avatarUrl: c.avatar_url, accentColor: c.accent_color });
          const main = document.createElement("div");
          main.className = "chat-item-main";
          const icon = c.type === "channel" ? "📢 " : "👥 ";
          main.innerHTML = `<div class="chat-item-title">${icon}${escapeHtml(c.title)}</div>
            <div class="chat-item-preview">${c.username ? "@" + escapeHtml(c.username) + " · " : ""}${c.joined ? "вы подписаны" : "нажмите, чтобы открыть"}</div>`;
          row.append(av, main);
          container.appendChild(row);
        }
      }

      if (!users.length && !pubChats.length) {
        container.innerHTML = `<div class="empty-pill" style="margin:24px auto;background:var(--bg-secondary);color:var(--text-sec);">Ничего не найдено</div>`;
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  async function startDirectWithUser(userId) {
    try {
      const res = await apiFetch("/api/chats/direct", { method: "POST", body: JSON.stringify({ user_id: userId }) });
      clearGlobalSearch();
      await refreshChats();
      await openChat(res.chat.id);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function joinOrOpenPublicChat(chatId) {
    try {
      const res = await apiFetch(`/api/chats/${chatId}/join`, { method: "POST" });
      clearGlobalSearch();
      await refreshChats();
      await openChat(res.chat.id);
    } catch (err) {
      showToast(err.message);
    }
  }

  function clearGlobalSearch() {
    state.searchQuery = "";
    $("global-search-input").value = "";
    $("btn-clear-search").classList.add("hidden");
    renderChatList();
  }

  // ---------- Active Chat & Messages ----------

  async function openChat(chatId) {
    state.activeChatId = chatId;
    state.inChatSearch = "";
    $("in-chat-search-input").value = "";
    $("in-chat-search-bar").classList.add("hidden");
    cancelComposerContext();
    closeEmojiPanel();
    closeRightInfoPane();

    $("empty-chat-state").classList.add("hidden");
    $("active-chat-view").classList.remove("hidden");
    $("app-shell").classList.add("mobile-chat-open");

    const chat = getActiveChat();
    if (chat) {
      renderChatHeader(chat);
      renderPinnedBanner(chat);
      renderComposerAccess(chat);
    }
    renderChatList();
    await loadChatMessages(chatId);
  }

  function closeActiveChat() {
    state.activeChatId = null;
    closeRightInfoPane();
    $("app-shell").classList.remove("mobile-chat-open");
    $("active-chat-view").classList.add("hidden");
    $("empty-chat-state").classList.remove("hidden");
    renderChatList();
  }

  function renderChatHeader(chat) {
    const avatarOpts = {
      title: chat.title,
      avatarUrl: chat.avatar_url,
      accentColor: chat.accent_color,
      isOnline: chat.other_user ? chat.other_user.is_online : false,
      type: chat.type,
    };
    renderAvatar($("chat-header-avatar"), avatarOpts);
    const mobAv = $("chat-header-avatar-mobile");
    if (mobAv) renderAvatar(mobAv, avatarOpts);
    $("chat-header-title").innerHTML = `${escapeHtml(chat.title)}${chat.other_user ? renderBadgesHtml(chat.other_user) : ""}`;

    const statusEl = $("chat-header-status");
    const typingText = getTypingText(chat.id);
    statusEl.classList.remove("online");
    if (typingText) {
      statusEl.innerHTML = `${escapeHtml(typingText)}<span class="typing-dots"><i></i><i></i><i></i></span>`;
      statusEl.classList.add("online");
    } else if (chat.type === "saved") {
      statusEl.textContent = "личные заметки и файлы";
    } else if (chat.type === "direct" && chat.other_user) {
      if (chat.other_user.is_online) {
        statusEl.textContent = "в сети";
        statusEl.classList.add("online");
      } else {
        statusEl.textContent = formatLastSeen(chat.other_user.last_seen_at);
      }
    } else if (chat.type === "channel") {
      statusEl.textContent = `${chat.member_count} подписч.`;
    } else {
      statusEl.textContent = `${chat.member_count} участн.`;
    }

    const canCall = chat.type === "direct" && Boolean(chat.other_user);
    $("btn-call-audio").classList.toggle("hidden", !canCall);
    $("btn-call-video").classList.toggle("hidden", !canCall);
    $("btn-send-gift").classList.toggle("hidden", !(canCall || chat.type === "saved"));
  }

  function renderPinnedBanner(chat) {
    const banner = $("pinned-banner");
    if (!chat.pinned_message) { banner.classList.add("hidden"); return; }
    banner.classList.remove("hidden");
    const pm = chat.pinned_message;
    $("pinned-text").textContent = pm.content || pm.media_name || (pm.type === "voice" ? "Голосовое сообщение" : "Медиа");
    $("btn-unpin").classList.toggle("hidden", chat.type === "channel" && !["owner", "admin"].includes(chat.my_role));
  }

  function renderComposerAccess(chat) {
    const readOnlyChannel = chat.type === "channel" && !["owner", "admin"].includes(chat.my_role);
    $("composer").classList.toggle("hidden", readOnlyChannel);
    $("channel-readonly-bar").classList.toggle("hidden", !readOnlyChannel);
    if (readOnlyChannel) {
      const btn = $("btn-channel-action");
      btn.textContent = chat.muted ? "🔔 Включить уведомления" : "🔕 Отключить уведомления";
      btn.onclick = async () => {
        await apiFetch(`/api/chats/${chat.id}/settings`, { method: "PATCH", body: JSON.stringify({ muted: !chat.muted }) });
        await refreshChats();
      };
    }
  }

  async function loadChatMessages(chatId, beforeId = null) {
    const params = new URLSearchParams({ limit: "60" });
    if (beforeId) params.set("before_id", String(beforeId));
    if (state.inChatSearch.trim()) params.set("q", state.inChatSearch.trim());

    const data = await apiFetch(`/api/chats/${chatId}/messages?${params.toString()}`);
    const incoming = data.messages || [];
    state.hasMoreByChat.set(chatId, Boolean(data.has_more));

    if (beforeId) {
      const existing = state.messagesByChat.get(chatId) || [];
      const merged = [...incoming, ...existing.filter((m) => !incoming.some((n) => n.id === m.id))];
      state.messagesByChat.set(chatId, merged);
      renderMessages(false, "none");
    } else {
      state.messagesByChat.set(chatId, incoming);
      renderMessages(true, "all");
      if (incoming.length) markRead(chatId, incoming[incoming.length - 1].id);
    }
  }

  async function markRead(chatId, messageId) {
    const chat = state.chats.find((c) => c.id === chatId);
    if (chat) {
      chat.unread_count = 0;
      if (messageId > (chat.last_read_msg_id || 0)) chat.last_read_msg_id = messageId;
      renderChatList();
    }
    try {
      await apiFetch(`/api/chats/${chatId}/read`, { method: "POST", body: JSON.stringify({ message_id: messageId }) });
    } catch {}
  }

  function renderMessages(scrollToBottom, animateMode = "none") {
    const chat = getActiveChat();
    if (!chat) return;

    const listEl = $("messages-list");
    const scroller = $("messages-scroll");
    const msgs = state.messagesByChat.get(chat.id) || [];
    $("btn-load-older").classList.toggle("hidden", !state.hasMoreByChat.get(chat.id));

    listEl.innerHTML = "";
    let lastDateStr = "";

    msgs.forEach((msg, index) => {
      const dateStr = formatDateDivider(msg.created_at);
      if (dateStr !== lastDateStr) {
        lastDateStr = dateStr;
        const div = document.createElement("div");
        div.className = "date-divider";
        div.textContent = dateStr;
        listEl.appendChild(div);
      }

      if (msg.type === "system") {
        const sys = document.createElement("div");
        sys.className = "msg-system";
        sys.textContent = msg.content;
        listEl.appendChild(sys);
        return;
      }

      const isOut = msg.sender_id === state.user.id && chat.type !== "channel";
      const prevMsg = index > 0 ? msgs[index - 1] : null;
      const nextMsg = index < msgs.length - 1 ? msgs[index + 1] : null;
      const samePrev =
        prevMsg &&
        prevMsg.type !== "system" &&
        prevMsg.sender_id === msg.sender_id &&
        formatDateDivider(prevMsg.created_at) === dateStr;
      const sameNext =
        nextMsg &&
        nextMsg.type !== "system" &&
        nextMsg.sender_id === msg.sender_id &&
        formatDateDivider(nextMsg.created_at) === dateStr;

      const row = document.createElement("div");
      const shouldAnimate =
        animateMode === "all" || (animateMode === "last" && index === msgs.length - 1);
      row.className = `msg-row ${isOut ? "out" : "in"}${samePrev ? " grouped-prev" : ""}${sameNext ? "" : " tail"}${shouldAnimate ? " animate-in" : ""}`;
      if (animateMode === "all") {
        row.style.animationDelay = `${Math.min(0.25, Math.max(0, msgs.length - 1 - index) * 0.015)}s`;
      }
      row.dataset.msgId = String(msg.id);

      if (!isOut && chat.type === "group" && msg.sender) {
        if (!sameNext) {
          const av = document.createElement("div");
          av.className = "avatar avatar-sm";
          av.style.cursor = "pointer";
          renderAvatar(av, {
            title: msg.sender.display_name,
            avatarUrl: msg.sender.avatar_url,
            accentColor: msg.sender.name_color || msg.sender.accent_color,
          });
          av.onclick = (e) => { e.stopPropagation(); openUserProfileModal(msg.sender.id); };
          row.appendChild(av);
        } else {
          const spacer = document.createElement("div");
          spacer.style.width = "36px";
          spacer.style.flexShrink = "0";
          row.appendChild(spacer);
        }
      }

      const bubble = document.createElement("div");
      const isStickerOnly = (msg.type === "sticker" || msg.type === "premium_emoji") && !msg.reply_preview;
      const isVideoNoteOnly = msg.type === "video_note" && !msg.reply_preview;
      bubble.className = `msg-bubble${isStickerOnly ? " sticker-only" : ""}${isVideoNoteOnly ? " video-note-only" : ""}`;
      let lastTapTs = 0;
      bubble.addEventListener("click", (e) => {
        if (e.target.closest("a, button, img.msg-image, video, .msg-video-wrap, .msg-vnote-wrap, .reaction-pill")) return;
        const now = Date.now();
        if (now - lastTapTs < 260) {
          lastTapTs = 0;
          toggleReaction(msg.id, "❤️", e);
          return;
        }
        lastTapTs = now;
        openMessageMenu(e, msg);
      });
      bubble.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        openMessageMenu(e, msg);
      });

      const swipeInd = document.createElement("div");
      swipeInd.className = "msg-swipe-indicator";
      swipeInd.innerHTML = typeof tgIcon === "function" ? tgIcon("reply", 16) : "↩";
      let swStartX = 0;
      let swStartY = 0;
      let swDx = 0;
      let swActive = false;
      row.addEventListener("touchstart", (ev) => {
        if (ev.touches.length !== 1) return;
        swStartX = ev.touches[0].clientX;
        swStartY = ev.touches[0].clientY;
        swDx = 0;
        swActive = true;
      }, { passive: true });
      row.addEventListener("touchmove", (ev) => {
        if (!swActive || ev.touches.length !== 1) return;
        const dx = ev.touches[0].clientX - swStartX;
        const dy = ev.touches[0].clientY - swStartY;
        if (Math.abs(dy) > 22 && Math.abs(dx) < 18) { swActive = false; return; }
        if (dx < -8) {
          swDx = Math.max(-72, dx);
          row.classList.add("swiping");
          bubble.style.transform = `translateX(${swDx}px)`;
          swipeInd.classList.toggle("ready", swDx <= -44);
        }
      }, { passive: true });
      const endSwipe = () => {
        if (!swActive) return;
        swActive = false;
        row.classList.remove("swiping");
        bubble.style.transform = "";
        swipeInd.classList.remove("ready");
        if (swDx <= -44) {
          if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
          setReplyContext(msg);
          $("msg-input").focus();
        }
        swDx = 0;
      };
      row.addEventListener("touchend", endSwipe, { passive: true });
      row.addEventListener("touchcancel", endSwipe, { passive: true });

      if (!isOut && chat.type === "group" && msg.sender && !samePrev) {
        const sName = document.createElement("div");
        sName.className = "msg-sender-name";
        sName.style.color = msg.sender.name_color || msg.sender.accent_color || "var(--accent)";
        sName.innerHTML = `${escapeHtml(msg.sender.display_name)}${renderBadgesHtml(msg.sender)}`;
        bubble.appendChild(sName);
      }

      if (msg.forwarded_from_name) {
        const fwd = document.createElement("div");
        fwd.className = "msg-forwarded";
        fwd.textContent = `Переслано от ${msg.forwarded_from_name}`;
        bubble.appendChild(fwd);
      }

      if (msg.reply_preview) {
        const rep = document.createElement("div");
        rep.className = "msg-reply";
        rep.innerHTML = `<div class="msg-reply-name">${escapeHtml(msg.reply_preview.sender_name)}</div>
          <div class="msg-reply-text">${escapeHtml(msg.reply_preview.text)}</div>`;
        rep.addEventListener("click", (ev) => { ev.stopPropagation(); scrollToMessage(msg.reply_preview.id); });
        bubble.appendChild(rep);
      }

      if (msg.type === "image" && msg.media_url) {
        const img = document.createElement("img");
        img.className = "msg-image";
        img.loading = "lazy";
        img.src = resolveMediaUrl(msg.media_url);
        img.alt = msg.media_name || "Фото";
        img.addEventListener("click", (ev) => { ev.stopPropagation(); openLightbox(img.src); });
        bubble.appendChild(img);
      } else if (msg.type === "video" && msg.media_url) {
        bubble.appendChild(buildVideoPlayer(msg));
      } else if (msg.type === "video_note" && msg.media_url) {
        bubble.appendChild(buildVideoNotePlayer(msg));
      } else if (msg.type === "voice" && msg.media_url) {
        bubble.appendChild(buildVoicePlayer(msg));
      } else if (msg.type === "file" && msg.media_url) {
        const link = document.createElement("a");
        link.className = "msg-file-card";
        link.href = resolveMediaUrl(msg.media_url);
        link.download = msg.media_name || "file";
        link.target = "_blank";
        link.rel = "noopener";
        link.innerHTML = `<div class="msg-file-icon">📄</div>
          <div class="msg-file-meta">
            <div class="msg-file-name">${escapeHtml(msg.media_name || "Файл")}</div>
            <div class="msg-file-size">${formatBytes(msg.media_size)}</div>
          </div>`;
        bubble.appendChild(link);
      } else if (msg.type === "sticker") {
        bubble.classList.add("sticker-only");
        const st = document.createElement("div");
        st.className = "msg-sticker";
        st.innerHTML = iosEmoji(msg.content);
        bubble.appendChild(st);
      } else if (msg.type === "premium_emoji") {
        bubble.classList.add("sticker-only");
        const st = document.createElement("div");
        st.className = "msg-sticker";
        st.innerHTML = renderPremiumEmojiHtml(msg.content);
        bubble.appendChild(st);
      } else if (msg.type === "gift" && msg.payload) {
        const g = msg.payload;
        const card = document.createElement("div");
        card.className = "msg-gift-card";
        card.style.background = g.backdrop_color || "linear-gradient(135deg,#3390ec,#7c3aed)";
        const patternSym = iosEmoji(g.pattern_emoji || "✦");
        const watermark = Array.from({ length: 12 }, () => `<span>${patternSym}</span>`).join("");
        const kicker = g.transferred
          ? `Передан NFT от ${escapeHtml(g.from_name || "")}`
          : g.is_upgraded
          ? "Коллекционный NFT"
          : "Подарок Telegram";
        const modelVisual = nftSvg(g.slug || g.kind, g.model_name || "Classic Plush", 86, {
          serialNumber: g.serial_number,
          isUpgraded: !!g.is_upgraded,
          kind: g.kind || "gift_nft",
          thumbUrl: g.thumb_url || "",
        }) || `<div class="msg-gift-emoji">${iosEmoji(g.emoji)}</div>`;
        card.innerHTML = `
          <div class="nft-watermark">${watermark}</div>
          <div class="msg-gift-kicker">${kicker}</div>
          <div class="msg-gift-emoji">${modelVisual}</div>
          <div class="msg-gift-title">${escapeHtml(g.title)}</div>
          <div class="msg-gift-badges">
            <span class="gift-pill">#${String(g.serial_number).padStart(4, "0")}</span>
            <span class="gift-pill">${escapeHtml(g.rarity)}</span>
            ${g.model_name ? `<span class="gift-pill">${escapeHtml(g.model_name)}</span>` : ""}
          </div>
          ${msg.content ? `<div class="msg-gift-note">${formatIosText(msg.content)}</div>` : ""}
          <button type="button" class="msg-gift-open-btn">Открыть NFT</button>
        `;
        card.querySelector(".msg-gift-open-btn").onclick = (ev) => {
          ev.stopPropagation();
          openNftDetailModal(g.collectible_id);
        };
        bubble.appendChild(card);
      } else if (msg.type === "stars" && msg.payload) {
        const sc = document.createElement("div");
        sc.className = "msg-stars-card";
        sc.innerHTML = `
          <div class="msg-stars-amount">${iosEmoji("⭐")} ${msg.payload.amount}</div>
          <div style="font-size:12.5px;margin-top:2px;">${formatIosText(msg.content)}</div>
        `;
        bubble.appendChild(sc);
      }

      if (msg.content && !["sticker", "premium_emoji", "gift", "stars"].includes(msg.type)) {
        const txt = document.createElement("div");
        txt.className = "msg-text";
        txt.innerHTML = formatIosText(msg.content);
        bubble.appendChild(txt);
      }

      if ((msg.reactions && msg.reactions.length) || msg.stars_count > 0) {
        const rxWrap = document.createElement("div");
        rxWrap.className = "msg-reactions";
        if (msg.stars_count > 0) {
          const sp = document.createElement("button");
          sp.type = "button";
          sp.className = "reaction-pill star-pill";
          sp.innerHTML = `${iosEmoji("⭐")} ${msg.stars_count}`;
          sp.onclick = (ev) => { ev.stopPropagation(); sendStarReaction(msg.id, ev); };
          rxWrap.appendChild(sp);
        }
        for (const r of msg.reactions || []) {
          const pill = document.createElement("button");
          pill.type = "button";
          pill.className = `reaction-pill${r.me ? " me" : ""}`;
          pill.innerHTML = `${iosEmoji(r.emoji)} ${r.count}`;
          pill.addEventListener("click", (ev) => { ev.stopPropagation(); toggleReaction(msg.id, r.emoji, ev); });
          rxWrap.appendChild(pill);
        }
        bubble.appendChild(rxWrap);
      }

      const footer = document.createElement("div");
      footer.className = "msg-footer";
      const editedLabel = msg.edited_at ? "изм. " : "";
      let checkHtml = "";
      if (isOut && chat.type !== "saved") {
        const isRead = msg.id <= (chat.other_last_read_msg_id || 0);
        checkHtml = `<span style="color:${isRead ? "var(--accent)" : "inherit"};font-weight:700;">${isRead ? "✓✓" : "✓"}</span>`;
      }
      footer.innerHTML = `<span>${editedLabel}${formatTime(msg.created_at)}</span>${checkHtml}`;
      bubble.appendChild(footer);

      row.append(bubble, swipeInd);
      listEl.appendChild(row);
    });

    if (scrollToBottom) {
      scroller.scrollTop = scroller.scrollHeight;
      $("btn-scroll-bottom").classList.add("hidden");
    }
  }

  function buildVoicePlayer(msg) {
    const wrap = document.createElement("div");
    wrap.className = "voice-player";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "voice-play-btn";
    playBtn.textContent = "▶";

    const track = document.createElement("div");
    track.className = "voice-track";
    const barsWrap = document.createElement("div");
    barsWrap.className = "voice-bars";
    const barCount = 24;
    const bars = [];
    for (let i = 0; i < barCount; i++) {
      const b = document.createElement("div");
      b.className = "voice-bar";
      b.style.height = `${6 + ((msg.id * 7 + i * 13) % 14)}px`;
      barsWrap.appendChild(b);
      bars.push(b);
    }

    const meta = document.createElement("div");
    meta.className = "voice-meta";
    const durSpan = document.createElement("span");
    durSpan.textContent = formatDuration(msg.media_duration);
    const speedBtn = document.createElement("button");
    speedBtn.type = "button";
    speedBtn.className = "voice-speed-btn";
    speedBtn.textContent = "1x";
    meta.append(durSpan, speedBtn);

    track.append(barsWrap, meta);
    wrap.append(playBtn, track);

    let audio = null;
    const speeds = [1, 1.5, 2];
    let speedIdx = 0;

    speedBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      speedIdx = (speedIdx + 1) % speeds.length;
      speedBtn.textContent = `${speeds[speedIdx]}x`;
      if (audio) audio.playbackRate = speeds[speedIdx];
    });

    playBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!audio) {
        audio = new Audio(resolveMediaUrl(msg.media_url));
        audio.playbackRate = speeds[speedIdx];
        audio.ontimeupdate = () => {
          const frac = audio.duration ? audio.currentTime / audio.duration : 0;
          const activeCount = Math.floor(frac * barCount);
          bars.forEach((b, idx) => b.classList.toggle("played", idx <= activeCount));
          durSpan.textContent = formatDuration(audio.currentTime);
        };
        audio.onended = () => {
          playBtn.textContent = "▶";
          bars.forEach((b) => b.classList.remove("played"));
          durSpan.textContent = formatDuration(msg.media_duration);
        };
      }
      if (audio.paused) {
        if (state.activeAudio && state.activeAudio.audio !== audio) {
          state.activeAudio.audio.pause();
          state.activeAudio.btn.textContent = "▶";
        }
        state.activeAudio = { audio, btn: playBtn };
        audio.play().catch(() => showToast("Не удалось воспроизвести аудио"));
        playBtn.textContent = "⏸";
      } else {
        audio.pause();
        playBtn.textContent = "▶";
      }
    });

    return wrap;
  }

  function scrollToMessage(msgId) {
    const row = document.querySelector(`.msg-row[data-msg-id="${msgId}"]`);
    if (row) {
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.style.background = "var(--accent-soft)";
      setTimeout(() => { row.style.background = ""; }, 1200);
    }
  }

  // ---------- Composer, Uploads, Voice ----------

  function updateComposerButton() {
    const hasText = $("msg-input").value.trim().length > 0 || Boolean(state.editingMsg);
    $("icon-send").classList.toggle("hidden", !hasText);
    $("icon-mic").classList.toggle("hidden", hasText);
  }

  function sendTypingSignal(action) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN || !state.activeChatId) return;
    state.ws.send(JSON.stringify({ type: "typing", chat_id: state.activeChatId, action }));
  }

  async function submitTextMessage() {
    const input = $("msg-input");
    const content = input.value.trim();
    if (!content || !state.activeChatId) return;

    if (state.editingMsg) {
      const targetId = state.editingMsg.id;
      try {
        await apiFetch(`/api/messages/${targetId}`, { method: "PATCH", body: JSON.stringify({ content }) });
        input.value = "";
        input.style.height = "auto";
        cancelComposerContext();
        updateComposerButton();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const payload = { type: "text", content, reply_to_id: state.replyTo ? state.replyTo.id : null };
    input.value = "";
    input.style.height = "auto";
    cancelComposerContext();
    updateComposerButton();
    sendTypingSignal("cancel");

    try {
      await apiFetch(`/api/chats/${state.activeChatId}/messages`, { method: "POST", body: JSON.stringify(payload) });
    } catch (err) {
      showToast(err.message);
    }
  }

  async function sendSticker(emoji, type = "sticker") {
    if (!state.activeChatId) return;
    closeEmojiPanel();
    try {
      await apiFetch(`/api/chats/${state.activeChatId}/messages`, {
        method: "POST",
        body: JSON.stringify({ type, content: emoji, reply_to_id: state.replyTo ? state.replyTo.id : null }),
      });
      cancelComposerContext();
    } catch (err) {
      showToast(err.message);
    }
  }

  async function uploadFile(file) {
    const fd = new FormData();
    fd.append("file", file);
    return apiFetch("/api/media/upload", { method: "POST", body: fd });
  }

  function buildVideoPlayer(msg) {
    const wrap = document.createElement("div");
    wrap.className = "msg-video-wrap";

    const video = document.createElement("video");
    video.className = "msg-video";
    video.src = `${resolveMediaUrl(msg.media_url)}#t=0.001`;
    video.preload = "metadata";
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");

    const playBadge = document.createElement("div");
    playBadge.className = "msg-video-play-badge";
    playBadge.textContent = "▶";

    const metaPill = document.createElement("div");
    metaPill.className = "msg-video-meta-pill";
    metaPill.textContent = msg.media_duration ? formatDuration(msg.media_duration) : "Видео";

    const fsBtn = document.createElement("button");
    fsBtn.type = "button";
    fsBtn.className = "msg-video-fs-btn";
    fsBtn.title = "На весь экран";
    fsBtn.textContent = "⛶";
    fsBtn.onclick = (ev) => {
      ev.stopPropagation();
      if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    };

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        metaPill.textContent = formatDuration(video.duration);
      }
    };
    video.ontimeupdate = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        metaPill.textContent = `${formatDuration(video.currentTime)} / ${formatDuration(video.duration)}`;
      }
    };
    video.onplay = () => { wrap.classList.add("is-playing"); video.controls = true; };
    video.onpause = () => { wrap.classList.remove("is-playing"); };
    video.onended = () => { wrap.classList.remove("is-playing"); video.controls = false; };

    wrap.onclick = (ev) => {
      ev.stopPropagation();
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    };

    wrap.append(video, playBadge, metaPill, fsBtn);
    return wrap;
  }

  function buildVideoNotePlayer(msg) {
    const wrap = document.createElement("div");
    wrap.className = "msg-vnote-wrap";

    const video = document.createElement("video");
    video.className = "msg-vnote-video";
    video.src = `${resolveMediaUrl(msg.media_url)}#t=0.001`;
    video.preload = "auto";
    video.playsInline = true;
    video.muted = true;
    video.loop = true;
    video.autoplay = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.setAttribute("muted", "");

    const R = 109;
    const C = 2 * Math.PI * R;
    const svgNs = "http://www.w3.org/2000/svg";
    const ring = document.createElementNS(svgNs, "svg");
    ring.setAttribute("class", "msg-vnote-ring");
    ring.setAttribute("viewBox", "0 0 224 224");
    const circ = document.createElementNS(svgNs, "circle");
    circ.setAttribute("cx", "112");
    circ.setAttribute("cy", "112");
    circ.setAttribute("r", String(R));
    circ.style.strokeDasharray = String(C);
    circ.style.strokeDashoffset = String(C);
    ring.appendChild(circ);

    const badge = document.createElement("div");
    badge.className = "msg-vnote-badge";
    const baseDur = msg.media_duration ? formatDuration(msg.media_duration) : "0:00";
    badge.textContent = `🔇 ${baseDur}`;

    let soundActive = false;
    video.onloadedmetadata = () => {
      if (!soundActive && Number.isFinite(video.duration) && video.duration > 0) {
        badge.textContent = `🔇 ${formatDuration(video.duration)}`;
      }
    };
    video.ontimeupdate = () => {
      if (soundActive && Number.isFinite(video.duration) && video.duration > 0) {
        const pct = Math.min(1, video.currentTime / video.duration);
        circ.style.strokeDashoffset = String(C * (1 - pct));
        badge.textContent = `🔊 ${formatDuration(Math.max(0, video.duration - video.currentTime))}`;
      }
    };
    video.onended = () => {
      soundActive = false;
      video.muted = true;
      video.loop = true;
      circ.style.strokeDashoffset = String(C);
      badge.textContent = `🔇 ${Number.isFinite(video.duration) ? formatDuration(video.duration) : baseDur}`;
      video.play().catch(() => {});
    };

    wrap.onclick = (ev) => {
      ev.stopPropagation();
      if (!soundActive) {
        document.querySelectorAll("video.msg-vnote-video").forEach((other) => {
          if (other !== video) { other.muted = true; other.loop = true; }
        });
        soundActive = true;
        video.muted = false;
        video.loop = false;
        video.currentTime = 0;
        video.play().catch(() => {});
      } else if (!video.paused) {
        video.pause();
        badge.textContent = `⏸ ${formatDuration(video.currentTime)}`;
      } else {
        video.play().catch(() => {});
      }
    };

    wrap.append(video, ring, badge);
    return wrap;
  }

  function probeVideoDuration(file) {
    return new Promise((resolve) => {
      try {
        const v = document.createElement("video");
        v.preload = "metadata";
        const u = URL.createObjectURL(file);
        v.onloadedmetadata = () => {
          const d = Number.isFinite(v.duration) ? v.duration : null;
          URL.revokeObjectURL(u);
          resolve(d);
        };
        v.onerror = () => { URL.revokeObjectURL(u); resolve(null); };
        v.src = u;
      } catch {
        resolve(null);
      }
    });
  }

  function isVideoFile(file, uploadedMime) {
    const m = (uploadedMime || file.type || "").toLowerCase();
    if (m.startsWith("video/")) return true;
    return /\.(mp4|mov|webm|m4v|ogv)$/i.test(file.name || "");
  }

  async function sendUploadedVideoAs(file, msgType = "video") {
    if (!state.activeChatId || !file) return;
    try {
      showToast(msgType === "video_note" ? "Отправка кружка..." : `Загрузка видео ${file.name}...`);
      const durationSec = await probeVideoDuration(file);
      const uploaded = await uploadFile(file);
      const caption = msgType === "video" ? $("msg-input").value.trim() : "";
      if (caption) {
        $("msg-input").value = "";
        $("msg-input").style.height = "auto";
        updateComposerButton();
      }
      await apiFetch(`/api/chats/${state.activeChatId}/messages`, {
        method: "POST",
        body: JSON.stringify({
          type: msgType,
          content: caption,
          media_id: uploaded.media_id,
          media_name: uploaded.filename,
          media_size: uploaded.size_bytes,
          media_mime: uploaded.mime_type,
          media_duration: durationSec,
          reply_to_id: state.replyTo ? state.replyTo.id : null,
        }),
      });
      cancelComposerContext();
    } catch (err) {
      showToast(err.message);
    }
  }

  let vnSession = null;
  let vnFacing = "user";

  function closeVideoNoteRecorder(sendRecorded = false) {
    if (!vnSession) {
      $("video-note-overlay").classList.add("hidden");
      return;
    }
    const s = vnSession;
    s.shouldSend = sendRecorded;
    clearInterval(s.timer);
    if (s.recorder && s.recorder.state === "recording") {
      try { s.recorder.stop(); } catch {}
    } else {
      if (s.stream) s.stream.getTracks().forEach((t) => t.stop());
      $("vn-preview").srcObject = null;
      $("video-note-overlay").classList.add("hidden");
      vnSession = null;
    }
  }

  async function openVideoNoteRecorder() {
    if (!state.activeChatId) return;
    if (vnSession) closeVideoNoteRecorder(false);
    const ov = $("video-note-overlay");
    const preview = $("vn-preview");
    const fallback = $("vn-camera-fallback");
    const ringFg = $("vn-ring-progress");
    const timerEl = $("vn-timer");
    const circle = preview.parentElement;
    circle.classList.toggle("rear", vnFacing === "environment");
    fallback.classList.add("hidden");
    preview.classList.remove("hidden");
    timerEl.textContent = "0:00";
    ringFg.style.strokeDashoffset = "823";
    ov.classList.remove("hidden");

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      preview.classList.add("hidden");
      fallback.classList.remove("hidden");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: vnFacing, width: { ideal: 480 }, height: { ideal: 480 } },
        audio: true,
      });
      preview.srcObject = stream;
      preview.play().catch(() => {});

      const codecs = [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4",
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
      ];
      const mimeType = codecs.find((c) => MediaRecorder.isTypeSupported(c)) || "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 1200000 }) : new MediaRecorder(stream);

      const s = { stream, recorder, chunks: [], startedAt: Date.now(), shouldSend: false, timer: null };
      vnSession = s;

      recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) s.chunks.push(e.data); };
      recorder.onstop = async () => {
        clearInterval(s.timer);
        stream.getTracks().forEach((t) => t.stop());
        preview.srcObject = null;
        ov.classList.add("hidden");
        vnSession = null;
        sendTypingSignal("cancel");

        if (!s.shouldSend || !s.chunks.length || !state.activeChatId) return;
        const durSec = Math.max(1, (Date.now() - s.startedAt) / 1000);
        const blobMime = recorder.mimeType || "video/webm";
        const ext = blobMime.includes("mp4") ? "mp4" : "webm";
        const f = new File([new Blob(s.chunks, { type: blobMime })], `round_${Date.now()}.${ext}`, { type: blobMime });
        try {
          showToast("Отправка кружка...");
          const uploaded = await uploadFile(f);
          await apiFetch(`/api/chats/${state.activeChatId}/messages`, {
            method: "POST",
            body: JSON.stringify({
              type: "video_note",
              content: "",
              media_id: uploaded.media_id,
              media_name: uploaded.filename,
              media_size: uploaded.size_bytes,
              media_mime: uploaded.mime_type,
              media_duration: durSec,
              reply_to_id: state.replyTo ? state.replyTo.id : null,
            }),
          });
          cancelComposerContext();
        } catch (err) {
          showToast(err.message);
        }
      };

      recorder.start(250);
      sendTypingSignal("recording");
      const maxSec = 60;
      s.timer = setInterval(() => {
        const sec = (Date.now() - s.startedAt) / 1000;
        timerEl.textContent = formatDuration(sec);
        const pct = Math.min(1, sec / maxSec);
        ringFg.style.strokeDashoffset = String(823 * (1 - pct));
        if (sec >= maxSec) closeVideoNoteRecorder(true);
      }, 100);
    } catch {
      preview.classList.add("hidden");
      fallback.classList.remove("hidden");
      showToast("Камера недоступна — можно выбрать видео кнопкой «Из видео»");
    }
  }

  function openAttachmentSheet() {
    if (!state.activeChatId) return;
    const chat = getActiveChat();
    openModal("Прикрепить", (body) => {
      const grid = document.createElement("div");
      grid.className = "tg-attach-grid";
      const icon = (n) => (typeof tgIcon === "function" ? tgIcon(n, 22) : "");
      const items = [
        { label: "Фото / Видео", color: "#0a84ff", ico: "camera", fn: () => { closeModal(); $("media-input").click(); } },
        { label: "Кружок", color: "#ff375f", ico: "features", fn: () => { closeModal(); openVideoNoteRecorder(); } },
        { label: "Файл", color: "#5e5ce6", ico: "folders", fn: () => { closeModal(); $("file-input").click(); } },
      ];
      if (chat && chat.other_user) {
        items.push(
          { label: "Подарок NFT", color: "#30d158", ico: "gift", fn: () => { closeModal(); openSendGiftModal(chat.other_user); } },
          { label: "Звёзды ⭐", color: "#ff9f0a", ico: "stars", fn: () => { closeModal(); openSendStarsModal(chat.other_user); } },
        );
      }
      for (const it of items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tg-attach-tile";
        b.innerHTML = `<span class="tg-attach-ico" style="background:${it.color};">${icon(it.ico)}</span><span>${escapeHtml(it.label)}</span>`;
        b.onclick = it.fn;
        grid.appendChild(b);
      }
      body.appendChild(grid);
    });
  }

  async function handleFilesSelected(files) {
    if (!state.activeChatId || !files || !files.length) return;
    for (const file of files) {
      if (isVideoFile(file, file.type)) {
        await sendUploadedVideoAs(file, "video");
        continue;
      }
      try {
        showToast(`Загрузка ${file.name}...`);
        const uploaded = await uploadFile(file);
        const isImage = (uploaded.mime_type || "").startsWith("image/") && uploaded.mime_type !== "image/svg+xml";
        const isVid = isVideoFile(file, uploaded.mime_type);
        const caption = (isImage || isVid) ? $("msg-input").value.trim() : "";
        if (caption) {
          $("msg-input").value = "";
          $("msg-input").style.height = "auto";
          updateComposerButton();
        }
        await apiFetch(`/api/chats/${state.activeChatId}/messages`, {
          method: "POST",
          body: JSON.stringify({
            type: isVid ? "video" : isImage ? "image" : "file",
            content: caption,
            media_id: uploaded.media_id,
            media_name: uploaded.filename,
            media_size: uploaded.size_bytes,
            media_mime: uploaded.mime_type,
            reply_to_id: state.replyTo ? state.replyTo.id : null,
          }),
        });
        cancelComposerContext();
      } catch (err) {
        showToast(err.message);
      }
    }
  }

  async function toggleVoiceRecording() {
    if (state.recorder && state.recorder.state === "recording") {
      state.recCancelled = false;
      state.recorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
      showToast("Запись голоса доступна только по HTTPS или на localhost.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      state.recorder = recorder;
      state.recChunks = [];
      state.recCancelled = false;
      state.recStartedAt = Date.now();

      recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) state.recChunks.push(e.data); };
      recorder.onstop = async () => {
        clearInterval(state.recTimerInterval);
        stream.getTracks().forEach((t) => t.stop());
        $("voice-recording-ui").classList.add("hidden");
        $("msg-input").classList.remove("hidden");
        $("btn-send-or-mic").classList.remove("recording");
        sendTypingSignal("cancel");

        const durationSec = Math.max(1, (Date.now() - state.recStartedAt) / 1000);
        if (state.recCancelled || !state.recChunks.length || !state.activeChatId) {
          state.recorder = null;
          return;
        }
        const blobType = recorder.mimeType || "audio/webm";
        const ext = blobType.includes("mp4") ? "m4a" : blobType.includes("ogg") ? "ogg" : "webm";
        const file = new File([new Blob(state.recChunks, { type: blobType })], `voice_${Date.now()}.${ext}`, { type: blobType });
        state.recorder = null;
        try {
          const uploaded = await uploadFile(file);
          await apiFetch(`/api/chats/${state.activeChatId}/messages`, {
            method: "POST",
            body: JSON.stringify({
              type: "voice",
              content: "",
              media_id: uploaded.media_id,
              media_name: uploaded.filename,
              media_size: uploaded.size_bytes,
              media_mime: uploaded.mime_type,
              media_duration: durationSec,
              reply_to_id: state.replyTo ? state.replyTo.id : null,
            }),
          });
          cancelComposerContext();
        } catch (err) {
          showToast(err.message);
        }
      };

      recorder.start(250);
      $("msg-input").classList.add("hidden");
      $("voice-recording-ui").classList.remove("hidden");
      $("btn-send-or-mic").classList.add("recording");
      $("rec-timer").textContent = "0:00";
      sendTypingSignal("recording");
      state.recTimerInterval = setInterval(() => {
        $("rec-timer").textContent = formatDuration((Date.now() - state.recStartedAt) / 1000);
        sendTypingSignal("recording");
      }, 1000);
    } catch {
      showToast("Нет доступа к микрофону.");
    }
  }

  function cancelVoiceRecording() {
    if (state.recorder && state.recorder.state === "recording") {
      state.recCancelled = true;
      state.recorder.stop();
    }
  }

  // ---------- Context Menu, Reactions, Star Reaction ----------

  function openMessageMenu(event, msg) {
    state.contextMsg = msg;
    const chat = getActiveChat();
    const isMine = msg.sender_id === state.user.id;
    const canAdmin = chat && ["owner", "admin"].includes(chat.my_role);

    $("ctx-edit").classList.toggle("hidden", !(isMine && msg.type === "text"));
    $("ctx-delete").classList.toggle("hidden", !(isMine || canAdmin));
    $("ctx-copy").classList.toggle("hidden", !msg.content);
    $("ctx-pin").classList.toggle("hidden", chat && chat.type === "channel" && !canAdmin);

    const menu = $("msg-context-menu");
    menu.classList.remove("hidden");
    $("msg-menu-backdrop").classList.remove("hidden");
    menu.style.left = `${Math.min(window.innerWidth - 260, Math.max(10, event.clientX || 40))}px`;
    menu.style.top = `${Math.min(window.innerHeight - 300, Math.max(10, event.clientY || 120))}px`;
  }

  function closeMessageMenu() {
    $("msg-context-menu").classList.add("hidden");
    $("msg-menu-backdrop").classList.add("hidden");
  }

  function setReplyContext(msg) {
    state.editingMsg = null;
    state.replyTo = msg;
    $("composer-context-title").textContent = `Ответ для ${msg.sender ? msg.sender.display_name : "сообщения"}`;
    $("composer-context-body").textContent = msg.content || msg.media_name || "Медиа";
    $("composer-context").classList.remove("hidden");
    $("msg-input").focus();
  }

  function setEditContext(msg) {
    state.replyTo = null;
    state.editingMsg = msg;
    $("composer-context-title").textContent = "Редактирование сообщения";
    $("composer-context-body").textContent = msg.content;
    $("composer-context").classList.remove("hidden");
    $("msg-input").value = msg.content;
    $("msg-input").focus();
    updateComposerButton();
  }

  function cancelComposerContext() {
    state.replyTo = null;
    state.editingMsg = null;
    $("composer-context").classList.add("hidden");
  }

  async function toggleReaction(messageId, emoji, ev) {
    if (ev) spawnReactionBurst(emoji, ev.clientX, ev.clientY);
    try {
      await apiFetch(`/api/messages/${messageId}/react`, { method: "POST", body: JSON.stringify({ emoji }) });
    } catch (err) {
      showToast(err.message);
    }
  }

  async function sendStarReaction(messageId, ev) {
    if (ev) spawnReactionBurst("⭐", ev.clientX, ev.clientY);
    try {
      const res = await apiFetch(`/api/messages/${messageId}/star-react`, { method: "POST" });
      if (state.user) {
        state.user.stars_balance = res.stars_balance;
        renderDrawerProfile();
      }
      showToast("Отправлена реакция ⭐ (-1 ⭐)");
    } catch (err) {
      showToast(err.message);
    }
  }

  // ---------- Emoji, Premium Emoji & Sticker Panel ----------

  function initEmojiPanel() {
    const quickBar = $("quick-reactions-bar");
    if (quickBar) {
      quickBar.querySelectorAll("button").forEach((b) => {
        const em = b.dataset.react || "⭐";
        b.innerHTML = iosEmoji(em);
      });
    }

    const grid = $("emoji-grid");
    for (const em of EMOJIS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "emoji-cell";
      btn.innerHTML = iosEmoji(em);
      btn.addEventListener("click", () => {
        const inp = $("msg-input");
        inp.value += em;
        inp.focus();
        updateComposerButton();
      });
      grid.appendChild(btn);
    }

    const pgrid = $("premium-emoji-grid");
    for (const pe of PREMIUM_EMOJIS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sticker-cell";
      btn.innerHTML = renderPremiumEmojiHtml(pe.emoji);
      btn.addEventListener("click", () => sendSticker(pe.emoji, "premium_emoji"));
      pgrid.appendChild(btn);
    }

    const sgrid = $("sticker-grid");
    for (const st of STICKERS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sticker-cell";
      btn.innerHTML = iosEmoji(st);
      btn.addEventListener("click", () => sendSticker(st, "sticker"));
      sgrid.appendChild(btn);
    }
  }

  function closeEmojiPanel() {
    $("emoji-panel").classList.add("hidden");
  }

  // ---------- Drawer & Modals ----------

  function openDrawer() {
    $("nav-drawer").classList.add("open");
    $("drawer-backdrop").classList.remove("hidden");
  }

  function closeDrawer() {
    $("nav-drawer").classList.remove("open");
    $("drawer-backdrop").classList.add("hidden");
  }

  function openModal(title, builderFn, opts = {}) {
    $("modal-title").textContent = title;
    const dlg = document.querySelector("#modal-overlay .modal-dialog");
    if (dlg) dlg.classList.toggle("modal-ios-profile", Boolean(opts && opts.iosProfile));
    const body = $("modal-body");
    body.innerHTML = "";
    builderFn(body);
    $("modal-overlay").classList.remove("hidden");
  }

  function closeModal() {
    stopProfileMusic();
    $("modal-overlay").classList.add("hidden");
    const dlg = document.querySelector("#modal-overlay .modal-dialog");
    if (dlg) dlg.classList.remove("modal-ios-profile");
    $("modal-body").innerHTML = "";
  }

  // ---------- Full Telegram User Profile Modal & Profile v2 (Dancing + Music Beat) ----------

  const PROFILE_TRACKS = [
    { id: "midnight", title: "Liquid Midnight", artist: "Telegram Beats · 120 BPM", bpm: 120, notes: [261.63, 311.13, 392.0, 466.16, 523.25, 392.0, 311.13, 349.23] },
    { id: "starlight", title: "Starlight Dance", artist: "Profile v2 Synth · 128 BPM", bpm: 128, notes: [293.66, 349.23, 440.0, 523.25, 587.33, 440.0, 392.0, 349.23] },
    { id: "neonglass", title: "Neon Glass", artist: "iOS 13.3 Groove · 104 BPM", bpm: 104, notes: [220.0, 261.63, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66] },
  ];

  let profileMusicSession = null;

  function stopProfileMusic() {
    if (!profileMusicSession) return;
    try {
      profileMusicSession.stopped = true;
      if (profileMusicSession.stepTimer) clearInterval(profileMusicSession.stepTimer);
      if (profileMusicSession.rafId) cancelAnimationFrame(profileMusicSession.rafId);
      if (profileMusicSession.audioEl) {
        profileMusicSession.audioEl.pause();
        profileMusicSession.audioEl.src = "";
      }
      if (profileMusicSession.objUrl) URL.revokeObjectURL(profileMusicSession.objUrl);
      if (profileMusicSession.ctx) profileMusicSession.ctx.close().catch(() => {});
    } catch {}
    profileMusicSession = null;
  }

  function startProfileSynthTrack(track, hero, onUiUpdate) {
    stopProfileMusic();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = AudioCtx ? new AudioCtx() : null;
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});

    const session = {
      stopped: false,
      playing: true,
      mode: "synth",
      track,
      duration: 45,
      elapsed: 0,
      stepIdx: 0,
      beatEnergy: 0,
      ctx,
      stepTimer: null,
      rafId: null,
    };
    profileMusicSession = session;

    const triggerStep = () => {
      if (session.stopped || !session.playing) return;
      const step = session.stepIdx % 16;
      const isKick = step % 4 === 0;
      const isSnare = step % 8 === 4;
      if (isKick) session.beatEnergy = 1.0;
      else if (isSnare) session.beatEnergy = Math.max(session.beatEnergy, 0.72);
      else if (step % 2 === 0) session.beatEnergy = Math.max(session.beatEnergy, 0.42);

      if (ctx) {
        const now = ctx.currentTime;
        if (isKick) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(132, now);
          osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
          gain.gain.setValueAtTime(0.28, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
          osc.connect(gain).connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.17);
        }
        if (step % 2 === 0) {
          const freq = track.notes[(step / 2) % track.notes.length];
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.085, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
          osc.connect(gain).connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.2);
        }
      }
      session.stepIdx += 1;
    };

    const stepMs = Math.max(90, Math.round((60 / track.bpm / 4) * 1000));
    let lastTs = performance.now();
    triggerStep();
    session.stepTimer = setInterval(triggerStep, stepMs);

    const frame = (ts) => {
      if (session.stopped) return;
      const dt = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;
      if (session.playing) {
        session.elapsed = (session.elapsed + dt) % session.duration;
        session.beatEnergy = Math.max(0, session.beatEnergy - dt * 3.1);
        const tilt = Math.sin(session.elapsed * 7.5) * session.beatEnergy * 4.5;
        hero.classList.add("is-dancing");
        hero.style.setProperty("--beat", session.beatEnergy.toFixed(3));
        hero.style.setProperty("--beat-tilt", tilt.toFixed(2));
      } else {
        hero.classList.remove("is-dancing");
        hero.style.setProperty("--beat", "0");
        hero.style.setProperty("--beat-tilt", "0");
      }
      onUiUpdate(session.elapsed, session.duration, session.playing);
      session.rafId = requestAnimationFrame(frame);
    };
    session.rafId = requestAnimationFrame(frame);
    return session;
  }

  function startProfileAudioFile(file, hero, onUiUpdate) {
    stopProfileMusic();
    const objUrl = URL.createObjectURL(file);
    const audio = new Audio(objUrl);
    audio.loop = true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    let analyser = null;
    let bins = null;
    if (AudioCtx) {
      try {
        ctx = new AudioCtx();
        const src = ctx.createMediaElementSource(audio);
        analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        src.connect(analyser);
        analyser.connect(ctx.destination);
        bins = new Uint8Array(analyser.frequencyBinCount);
      } catch {}
    }

    const session = {
      stopped: false,
      playing: true,
      mode: "file",
      duration: 60,
      elapsed: 0,
      audioEl: audio,
      objUrl,
      ctx,
      rafId: null,
    };
    profileMusicSession = session;
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) session.duration = audio.duration;
    };
    audio.play().catch(() => {});

    const frame = () => {
      if (session.stopped) return;
      session.playing = !audio.paused;
      session.elapsed = audio.currentTime || 0;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : session.duration;
      session.duration = dur;
      let energy = 0;
      if (session.playing && analyser && bins) {
        analyser.getByteFrequencyData(bins);
        const bass = (bins[0] + bins[1] + bins[2] + bins[3]) / (4 * 255);
        energy = Math.min(1, bass * 1.35);
      } else if (session.playing) {
        energy = (Math.sin(session.elapsed * 8) + 1) * 0.35;
      }
      hero.classList.toggle("is-dancing", session.playing);
      hero.style.setProperty("--beat", session.playing ? energy.toFixed(3) : "0");
      hero.style.setProperty("--beat-tilt", session.playing ? (Math.sin(session.elapsed * 6) * energy * 4).toFixed(2) : "0");
      onUiUpdate(session.elapsed, dur, session.playing);
      session.rafId = requestAnimationFrame(frame);
    };
    session.rafId = requestAnimationFrame(frame);
    return session;
  }

  function openDebugSettingsModal() {
    openModal("Debug Settings", (body) => {
      const info = document.createElement("div");
      info.className = "hint";
      info.innerHTML = `Секретное меню разработчика (вызывается 10 нажатиями на кнопку «Настройки», как в Telegram 13.3).`;
      body.appendChild(info);

      const card = document.createElement("div");
      card.className = "tg-info-card";
      card.innerHTML = `
        <div class="tg-info-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <div class="tg-info-val">Profile v2 (Танцующие профили)</div>
            <div class="tg-info-lbl">Бесшовный фон, орбитальные NFT-подарки и плеер с битом</div>
          </div>
          <input type="checkbox" id="dbg-profile-v2" ${state.profileV2 === "on" ? "checked" : ""} style="width:20px;height:20px;accent-color:var(--accent);cursor:pointer;">
        </div>
        <div class="tg-info-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <div class="tg-info-val">Анимации интерфейса</div>
            <div class="tg-info-lbl">Плавные переходы iOS Liquid Glass и стикеры</div>
          </div>
          <input type="checkbox" id="dbg-anims" ${state.animations === "on" ? "checked" : ""} style="width:20px;height:20px;accent-color:var(--accent);cursor:pointer;">
        </div>
      `;
      body.appendChild(card);

      card.querySelector("#dbg-profile-v2").onchange = (e) => {
        state.profileV2 = e.target.checked ? "on" : "off";
        localStorage.setItem("telefree_profile_v2", state.profileV2);
        showToast(state.profileV2 === "on" ? "Profile v2 включён ✨" : "Profile v2 выключен");
      };
      card.querySelector("#dbg-anims").onchange = (e) => {
        applyAnimations(e.target.checked ? "on" : "off");
        showToast(e.target.checked ? "Анимации включены" : "Анимации выключены");
      };

      const testBtn = document.createElement("button");
      testBtn.type = "button";
      testBtn.className = "btn-primary";
      testBtn.textContent = "✨ Открыть мой Profile v2 сейчас";
      testBtn.onclick = () => {
        if (state.user) openUserProfileModal(state.user.id);
      };
      body.appendChild(testBtn);

      const cacheBtn = document.createElement("button");
      cacheBtn.type = "button";
      cacheBtn.className = "btn-secondary";
      cacheBtn.textContent = "🔄 Сбросить PWA-кэш и перезагрузить";
      cacheBtn.onclick = async () => {
        if (window.caches) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        location.reload();
      };
      body.appendChild(cacheBtn);
    });
  }

  function openRightInfoPane(title, builderFn) {
    $("right-info-title").textContent = title;
    const body = $("right-info-body");
    body.innerHTML = "";
    $("right-info-pane").classList.remove("hidden");
    $("app-shell").classList.add("right-open");
    builderFn(body);
  }

  function closeRightInfoPane() {
    stopProfileMusic();
    $("right-info-pane").classList.add("hidden");
    $("app-shell").classList.remove("right-open");
    $("right-info-body").innerHTML = "";
  }

  async function renderUserProfileInto(body, userId, opts = {}) {
      stopProfileMusic();
      body.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text-sec);">Загрузка профиля...</div>`;
      try {
        const data = await apiFetch(`/api/users/${userId}/profile`);
        const u = data.user;
        const gifts = data.gifts || [];
        const numbers = data.numbers || [];
        const usernames = data.usernames || [];
        const isV2 = state.profileV2 === "on";

        body.innerHTML = "";
        const hero = document.createElement("div");
        hero.className = `tg-profile-hero-ios${isV2 ? " is-v2" : ""}`;
        hero.style.background = `linear-gradient(155deg, ${u.name_color || u.accent_color || "#5bb4c4"}, #1b2838)`;

        const bgVisual = isV2
          ? `${u.avatar_url ? `<img class="tg-v2-backdrop-img" src="${escapeHtml(resolveMediaUrl(u.avatar_url))}" alt="">` : ""}<div class="tg-v2-aurora"></div><div class="tg-v2-beat-glow"></div>`
          : u.avatar_url
          ? `<img class="tg-profile-hero-bg" src="${escapeHtml(resolveMediaUrl(u.avatar_url))}" alt="${escapeHtml(u.display_name)}">`
          : `<div class="tg-profile-hero-initial">${escapeHtml(initialsOf(u.display_name))}</div>`;

        const isSelf = u.id === state.user.id;
        const svgCircle = (pathD, lbl, id) => `
          <button type="button" class="tg-glass-act-btn" id="${id}">
            <span class="tg-glass-act-circle">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">${pathD}</svg>
            </span>
            <span class="tg-glass-act-lbl">${lbl}</span>
          </button>`;

        const actionButtonsHtml = !isSelf
          ? [
              svgCircle(`<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>`, "звонок", "prof-act-call"),
              svgCircle(`<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>`, "видео", "prof-act-video"),
              svgCircle(`<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>`, "подарок", "prof-act-gift"),
              svgCircle(`<circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/>`, "поиск", "prof-act-search"),
              svgCircle(`<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`, "звёзды", "prof-act-stars"),
            ].join("")
          : [
              svgCircle(`<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>`, "изм.", "prof-act-edit"),
              svgCircle(`<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20"/>`, "маркет", "prof-act-shop"),
              svgCircle(`<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>`, "себе NFT", "prof-act-gift"),
              svgCircle(`<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`, "звёзды", "prof-act-stars-self"),
              svgCircle(`<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.79 1 1.44 1.07H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>`, "вид", "prof-act-theme"),
            ].join("");

        const topLeftHtml = opts.inModal
          ? `<button type="button" class="tg-hero-pill" id="prof-hero-back-btn" style="padding:7px 10px;" aria-label="Назад"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>`
          : `<span class="tg-hero-pill">${isV2 ? "✨ Profile v2" : (u.is_online ? "● в сети" : "TeleFree")} · 💎 ${gifts.length}</span>`;

        const stageHtml = isV2
          ? `<div class="tg-v2-stage" id="prof-v2-stage">
               <div class="tg-v2-avatar-wrap"><div id="prof-v2-avatar" class="avatar"></div></div>
             </div>`
          : "";

        hero.innerHTML = `
          ${bgVisual}
          <div class="tg-profile-hero-scrim"></div>
          <div class="tg-profile-hero-top">
            ${topLeftHtml}
            <button type="button" class="tg-hero-pill" id="prof-hero-top-btn">${isSelf ? "Изм." : "Написать"}</button>
          </div>
          ${stageHtml}
          <div class="tg-profile-hero-bottom">
            <div class="tg-profile-hero-meta">
              <div class="tg-profile-hero-name">${escapeHtml(u.display_name)}${renderBadgesHtml(u)}</div>
              <div class="tg-profile-hero-status">${escapeHtml(u.is_online ? "в сети" : formatLastSeen(u.last_seen_at))}</div>
            </div>
            <div class="tg-profile-actions-glass">${actionButtonsHtml}</div>
          </div>
        `;
        body.appendChild(hero);

        if (isV2) {
          const v2Av = hero.querySelector("#prof-v2-avatar");
          if (v2Av) {
            renderAvatar(v2Av, { title: u.display_name, avatarUrl: u.avatar_url, accentColor: u.name_color || u.accent_color, isOnline: u.is_online });
          }
          const stage = hero.querySelector("#prof-v2-stage");
          const orbitCoords = [[-104, -22], [104, -22], [-122, 28], [122, 28], [-74, -60], [74, -60]];
          gifts.slice(0, 6).forEach((g, idx) => {
            const [dx, dy] = orbitCoords[idx];
            const bubble = document.createElement("button");
            bubble.type = "button";
            bubble.className = "tg-v2-orbit-gift";
            bubble.title = `${g.title} #${String(g.serial_number).padStart(4, "0")}`;
            bubble.style.left = `calc(50% + ${dx}px)`;
            bubble.style.top = `calc(50% + ${dy}px)`;
            bubble.style.transform = "translate(-50%, -50%)";
            bubble.style.setProperty("--dur", `${2.8 + (idx % 3) * 0.5}s`);
            bubble.style.setProperty("--delay", `${-(idx * 0.45)}s`);
            bubble.innerHTML = nftSvg(g.slug || g.kind, g.model_name, 32, {
              serialNumber: g.serial_number,
              isUpgraded: !!g.is_upgraded,
              kind: g.kind || "gift_nft",
              thumbUrl: g.thumb_url || "",
            }) || iosEmoji(g.emoji);
            bubble.onclick = (ev) => { ev.stopPropagation(); openNftDetailModal(g.id); };
            stage.appendChild(bubble);
          });
        }

        const backBtn = hero.querySelector("#prof-hero-back-btn");
        if (backBtn) backBtn.onclick = closeModal;
        hero.querySelector("#prof-hero-top-btn").onclick = async () => {
          if (isSelf) openProfileModal();
          else { closeModal(); await startDirectWithUser(u.id); }
        };
        if (!isSelf) {
          hero.querySelector("#prof-act-call").onclick = async () => { closeModal(); await startDirectWithUser(u.id); startCall(false); };
          hero.querySelector("#prof-act-video").onclick = async () => { closeModal(); await startDirectWithUser(u.id); startCall(true); };
          hero.querySelector("#prof-act-gift").onclick = () => openSendGiftModal(u);
          hero.querySelector("#prof-act-search").onclick = async () => {
            closeModal();
            await startDirectWithUser(u.id);
            $("in-chat-search-bar").classList.remove("hidden");
            $("in-chat-search-input").focus();
          };
          hero.querySelector("#prof-act-stars").onclick = () => openSendStarsModal(u);
        } else {
          hero.querySelector("#prof-act-edit").onclick = () => openProfileModal();
          hero.querySelector("#prof-act-shop").onclick = () => openShopModal("gifts");
          hero.querySelector("#prof-act-gift").onclick = () => openSendGiftModal(u);
          hero.querySelector("#prof-act-stars-self").onclick = () => openShopModal("stars");
          hero.querySelector("#prof-act-theme").onclick = () => openAppearanceModal();
        }

        const optsHtml = PROFILE_TRACKS.map((t, idx) => `<option value="${idx}">${escapeHtml(t.title)}</option>`).join("")
          + `<option value="file">📁 Свой трек...</option>`;
        let activeTrackIdx = 0;

        if (isV2) {
          const pill = document.createElement("div");
          pill.className = "tg-v2-music-pill";
          pill.innerHTML = `
            <button type="button" class="tg-v2-music-pill-play" id="prof-pill-play" title="Воспроизвести / Пауза">▶</button>
            <div class="tg-v2-music-pill-mid">
              <div class="tg-v2-music-pill-title" id="prof-pill-title">${escapeHtml(PROFILE_TRACKS[0].title)}</div>
              <div class="tg-v2-music-pill-sub" id="prof-pill-sub">${escapeHtml(PROFILE_TRACKS[0].artist)}</div>
            </div>
            <button type="button" class="icon-btn" id="prof-pill-expand" style="color:var(--text-sec);" title="Открыть плеер">⋯</button>
            <input id="prof-music-file" type="file" accept="audio/*" class="hidden">
          `;
          body.appendChild(pill);

          const pillPlay = pill.querySelector("#prof-pill-play");
          const pillTitle = pill.querySelector("#prof-pill-title");
          const pillSub = pill.querySelector("#prof-pill-sub");
          const fileEl = pill.querySelector("#prof-music-file");

          const syncPillState = (_cur, _dur, playing) => {
            pillPlay.textContent = playing ? "⏸" : "▶";
          };

          const toggleAudioPlayback = () => {
            if (profileMusicSession && profileMusicSession.mode === "file" && profileMusicSession.audioEl) {
              if (profileMusicSession.audioEl.paused) {
                if (profileMusicSession.ctx && profileMusicSession.ctx.state === "suspended") profileMusicSession.ctx.resume().catch(() => {});
                profileMusicSession.audioEl.play().catch(() => {});
              } else {
                profileMusicSession.audioEl.pause();
              }
              return;
            }
            if (profileMusicSession && profileMusicSession.mode === "synth") {
              profileMusicSession.playing = !profileMusicSession.playing;
              if (profileMusicSession.playing && profileMusicSession.ctx && profileMusicSession.ctx.state === "suspended") {
                profileMusicSession.ctx.resume().catch(() => {});
              }
              syncPillState(profileMusicSession.elapsed, profileMusicSession.duration, profileMusicSession.playing);
              return;
            }
            const tr = PROFILE_TRACKS[activeTrackIdx] || PROFILE_TRACKS[0];
            pillTitle.textContent = tr.title;
            pillSub.textContent = tr.artist;
            startProfileSynthTrack(tr, hero, syncPillState);
          };

          const openFullPlayer = () => {
            openModal("Скачанные треки", (pb) => {
              const sheet = document.createElement("div");
              sheet.className = "tg-player-sheet";
              const curTrack = PROFILE_TRACKS[activeTrackIdx] || PROFILE_TRACKS[0];
              sheet.innerHTML = `
                <div class="tg-player-cover">🎧</div>
                <div style="text-align:center;">
                  <div id="pl-title" style="font-size:19px;font-weight:800;">${escapeHtml(curTrack.title)}</div>
                  <div id="pl-artist" style="font-size:13.5px;color:var(--text-sec);margin-top:2px;">${escapeHtml(curTrack.artist)}</div>
                </div>
                <div style="width:100%;display:flex;flex-direction:column;gap:4px;">
                  <input id="pl-seek" class="tg-v2-seek" type="range" min="0" max="45" step="0.1" value="0" style="width:100%;">
                  <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--text-sec);">
                    <span id="pl-cur">0:00</span><span id="pl-dur">0:45</span>
                  </div>
                </div>
                <div class="tg-player-controls-row">
                  <button type="button" class="tg-player-icon-btn" id="pl-prev" title="Предыдущий">⏮</button>
                  <button type="button" class="tg-player-main-btn" id="pl-toggle">${profileMusicSession && profileMusicSession.playing ? "⏸" : "▶"}</button>
                  <button type="button" class="tg-player-icon-btn" id="pl-next" title="Следующий">⏭</button>
                </div>
                <select id="pl-select" class="market-select" style="width:100%;">${optsHtml}</select>
                <button type="button" class="btn-secondary" id="pl-back" style="width:100%;">Назад в профиль</button>
              `;
              pb.appendChild(sheet);
              const sEl = sheet.querySelector("#pl-seek");
              const cEl = sheet.querySelector("#pl-cur");
              const dEl = sheet.querySelector("#pl-dur");
              const tBtn = sheet.querySelector("#pl-toggle");
              const sel = sheet.querySelector("#pl-select");
              sel.value = String(activeTrackIdx);
              let scrubbing = false;
              const uiHook = (cur, dur, playing) => {
                tBtn.textContent = playing ? "⏸" : "▶";
                syncPillState(cur, dur, playing);
                if (!scrubbing) {
                  sEl.max = String(Math.max(1, dur));
                  sEl.value = String(cur);
                }
                cEl.textContent = formatDuration(cur);
                dEl.textContent = formatDuration(dur);
              };
              const playIdx = (idx) => {
                activeTrackIdx = (idx + PROFILE_TRACKS.length) % PROFILE_TRACKS.length;
                const tr = PROFILE_TRACKS[activeTrackIdx];
                sheet.querySelector("#pl-title").textContent = tr.title;
                sheet.querySelector("#pl-artist").textContent = tr.artist;
                pillTitle.textContent = tr.title;
                pillSub.textContent = tr.artist;
                sel.value = String(activeTrackIdx);
                startProfileSynthTrack(tr, hero, uiHook);
              };
              tBtn.onclick = () => {
                if (!profileMusicSession) playIdx(activeTrackIdx);
                else {
                  toggleAudioPlayback();
                  tBtn.textContent = profileMusicSession.playing ? "⏸" : "▶";
                }
              };
              sheet.querySelector("#pl-prev").onclick = () => playIdx(activeTrackIdx - 1);
              sheet.querySelector("#pl-next").onclick = () => playIdx(activeTrackIdx + 1);
              sEl.oninput = () => { scrubbing = true; };
              sEl.onchange = () => {
                scrubbing = false;
                if (!profileMusicSession) playIdx(activeTrackIdx);
                const val = parseFloat(sEl.value) || 0;
                if (profileMusicSession.mode === "file" && profileMusicSession.audioEl) profileMusicSession.audioEl.currentTime = val;
                else if (profileMusicSession) profileMusicSession.elapsed = val;
              };
              sel.onchange = () => {
                if (sel.value === "file") { fileEl.click(); return; }
                playIdx(parseInt(sel.value, 10) || 0);
              };
              sheet.querySelector("#pl-back").onclick = () => openUserProfileModal(u.id);
            });
          };

          pillPlay.onclick = (ev) => { ev.stopPropagation(); toggleAudioPlayback(); };
          pill.onclick = openFullPlayer;

          fileEl.onchange = () => {
            const f = fileEl.files && fileEl.files[0];
            if (!f) return;
            pillTitle.textContent = f.name;
            pillSub.textContent = "Локальный трек · Beat Sync";
            startProfileAudioFile(f, hero, syncPillState);
          };
        }

        const info = document.createElement("div");
        info.className = "tg-info-card";
        info.innerHTML = `
          ${u.phone_number ? `<div class="tg-info-row"><div class="tg-info-val">${escapeHtml(u.phone_number)}</div><div class="tg-info-lbl">мобильный</div></div>` : ""}
          <div class="tg-info-row" style="display:flex;align-items:center;justify-content:space-between;">
            <div>
              <div class="tg-info-val" style="color:var(--accent);">@${escapeHtml(u.username)}</div>
              <div class="tg-info-lbl">имя пользователя</div>
            </div>
            <button type="button" class="icon-btn" id="prof-qr-inline" title="QR-код профиля" style="color:var(--accent);font-size:18px;">⊞</button>
          </div>
          <div class="tg-info-row">
            <div class="tg-info-val">${u.bio ? escapeHtml(u.bio) : "Не заполнено"}</div>
            <div class="tg-info-lbl">о себе</div>
          </div>
        `;
        body.appendChild(info);
        info.querySelector("#prof-qr-inline").onclick = () => openQrProfileModal(u);

        if (numbers.length || usernames.length) {
          const colWrap = document.createElement("div");
          colWrap.className = "tg-profile-section";
          colWrap.innerHTML = `<div class="section-label" style="padding-left:0;">Коллекционные +888 и @ники</div>`;
          const chips = document.createElement("div");
          chips.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;";
          for (const item of [...numbers, ...usernames]) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn-secondary";
            btn.style.cssText = "padding:6px 10px;font-size:12.5px;";
            btn.textContent = `${item.emoji} ${item.title}`;
            btn.onclick = () => openNftDetailModal(item.id);
            chips.appendChild(btn);
          }
          colWrap.appendChild(chips);
          body.appendChild(colWrap);
        }

        const segRow = document.createElement("div");
        segRow.className = "tg-profile-seg-pills";
        segRow.innerHTML = `
          <button type="button" class="tg-seg-pill active" data-pseg="gifts">Подарки ${iosEmoji("💞")}</button>
          <button type="button" class="tg-seg-pill" data-pseg="posts">Публикации</button>
          <button type="button" class="tg-seg-pill" data-pseg="archive">Архив</button>
        `;
        body.appendChild(segRow);

        const subRow = document.createElement("div");
        subRow.className = "tg-profile-sub-pills";
        subRow.innerHTML = `
          <button type="button" class="tg-sub-pill active" data-psub="all">Все подарки</button>
          <button type="button" class="tg-sub-pill" data-psub="nft">NFT</button>
          <button type="button" class="tg-sub-pill" data-psub="limited">Лимитки</button>
          <button type="button" class="tg-sub-pill" data-psub="default">Дефолт</button>
        `;
        body.appendChild(subRow);

        const profContent = document.createElement("div");
        profContent.className = "tg-profile-section";
        profContent.style.padding = "4px 0 18px";
        body.appendChild(profContent);

        let curSeg = "gifts";
        let curSub = "all";

        const renderProfileTabBody = () => {
          profContent.innerHTML = "";
          subRow.classList.toggle("hidden", curSeg !== "gifts");
          if (curSeg === "posts") {
            const empty = document.createElement("div");
            empty.className = "tg-info-card";
            empty.innerHTML = `<div class="tg-info-row"><div class="tg-info-val">Публикации и истории</div><div class="tg-info-lbl">Добавляйте сторис и посты в каналы TeleFree — они появятся в этом разделе.</div></div>`;
            profContent.appendChild(empty);
            return;
          }
          const sourceList = curSeg === "archive"
            ? gifts.filter((g) => !g.is_upgraded)
            : gifts.filter((g) => {
                if (curSub === "nft") return !!g.is_upgraded;
                if (curSub === "limited") return (g.supply || 999999) <= 25000 || g.rarity === "Mythic" || g.rarity === "Epic";
                if (curSub === "default") return !g.is_upgraded;
                return true;
              });
          if (!sourceList.length) {
            const empty = document.createElement("div");
            empty.style.cssText = "font-size:13px;color:var(--text-sec);text-align:center;padding:18px;";
            empty.textContent = curSeg === "archive" ? "В архиве подарков пусто." : "Пока нет подарков в этой категории.";
            profContent.appendChild(empty);
            return;
          }
          const grid = document.createElement("div");
          grid.className = "tg-gift-grid-3col";
          for (const g of sourceList) {
            const tile = document.createElement("div");
            tile.className = "tg-gift-tile-3col";
            const visual = nftSvg(g.slug || g.kind, g.model_name, 62, {
              serialNumber: g.serial_number,
              isUpgraded: !!g.is_upgraded,
              kind: g.kind || "gift_nft",
              thumbUrl: g.thumb_url || "",
            }) || iosEmoji(g.emoji);
            tile.innerHTML = `
              ${g.sale_price ? `<div class="tg-gift-ribbon">МАРКЕТ</div>` : ""}
              <div class="tg-gift-tile-art">${visual}</div>
              <div class="tg-gift-tile-title">#${String(g.serial_number).padStart(4, "0")} · ${escapeHtml(g.title)}</div>
              <div class="tg-gift-star-pill">${g.sale_price ? `★ ${g.sale_price}` : escapeHtml(g.rarity || "NFT")}</div>
            `;
            tile.onclick = () => openNftDetailModal(g.id);
            grid.appendChild(tile);
          }
          profContent.appendChild(grid);
        };

        segRow.querySelectorAll(".tg-seg-pill").forEach((b) => {
          b.onclick = () => {
            curSeg = b.dataset.pseg;
            segRow.querySelectorAll(".tg-seg-pill").forEach((x) => x.classList.toggle("active", x === b));
            renderProfileTabBody();
          };
        });
        subRow.querySelectorAll(".tg-sub-pill").forEach((b) => {
          b.onclick = () => {
            curSub = b.dataset.psub;
            subRow.querySelectorAll(".tg-sub-pill").forEach((x) => x.classList.toggle("active", x === b));
            renderProfileTabBody();
          };
        });
        renderProfileTabBody();
      } catch (err) {
        body.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
      }
  }

  async function openUserProfileModal(userId) {
    openModal("Профиль", async (body) => {
      await renderUserProfileInto(body, userId, { inModal: true });
    }, { iosProfile: true });
  }

  // ---------- NFT Detail Card, Transfer & P2P Resale ----------

  async function openNftDetailModal(itemId) {
    openModal("Коллекционный NFT", async (body) => {
      body.innerHTML = `<div style="text-align:center;padding:24px;color:var(--text-sec);">Загрузка NFT...</div>`;
      try {
        const res = await apiFetch(`/api/economy/nft/${itemId}`);
        const item = res.item;
        const owner = res.owner;
        const isMine = owner.id === state.user.id;

        body.innerHTML = "";
        const hero = document.createElement("div");
        hero.className = "nft-detail-hero";
        hero.style.background = item.backdrop_color;
        const pSym = iosEmoji(item.pattern_emoji || "✦");
        const wm = Array.from({ length: 16 }, () => `<span>${pSym}</span>`).join("");
        const heroVisual = nftSvg(item.slug || item.kind, item.model_name, 118, {
          serialNumber: item.serial_number,
          isUpgraded: !!item.is_upgraded,
          kind: item.kind || "gift_nft",
          thumbUrl: item.thumb_url || "",
        }) || iosEmoji(item.emoji);
        hero.innerHTML = `
          <div class="nft-watermark">${wm}</div>
          <div class="msg-gift-emoji">${heroVisual}</div>
          <div class="msg-gift-title" style="font-size:19px;">${escapeHtml(item.title)}</div>
          <div class="msg-gift-badges" style="margin-top:8px;">
            <span class="gift-pill">Коллекционный #${String(item.serial_number).padStart(4, "0")}</span>
            <span class="gift-pill">${escapeHtml(item.rarity)}</span>
            ${item.sale_price ? `<span class="gift-pill">На продаже: ⭐ ${item.sale_price}</span>` : ""}
          </div>
          ${item.gift_message ? `<div class="msg-gift-note">«${escapeHtml(item.gift_message)}»</div>` : ""}
        `;
        body.appendChild(hero);

        const table = document.createElement("div");
        table.className = "nft-traits-table";
        table.innerHTML = `
          <div class="nft-trait-row">
            <span class="nft-trait-key">Владелец</span>
            <span class="nft-trait-val" id="nft-owner-link" style="color:var(--accent);cursor:pointer;">${escapeHtml(owner.display_name)} (@${escapeHtml(owner.username)})</span>
          </div>
          ${item.sender_name ? `<div class="nft-trait-row"><span class="nft-trait-key">От кого</span><span class="nft-trait-val">${escapeHtml(item.sender_name)}</span></div>` : ""}
          <div class="nft-trait-row">
            <span class="nft-trait-key">Модель</span>
            <span class="nft-trait-val">${escapeHtml(item.model_name)} <span class="nft-rarity-pct">${escapeHtml(item.model_rarity)}</span></span>
          </div>
          ${item.floor_rub ? `<div class="nft-trait-row"><span class="nft-trait-key">Рынок Floor (RUB)</span><span class="nft-trait-val" style="color:#16a34a;">от ${Number(item.floor_rub).toLocaleString("ru-RU")} ₽</span></div>` : ""}
          ${item.floor_ton ? `<div class="nft-trait-row"><span class="nft-trait-key">Floor (TON)</span><span class="nft-trait-val">${Number(item.floor_ton).toLocaleString("ru-RU")} TON</span></div>` : ""}
          ${item.floor_stars ? `<div class="nft-trait-row"><span class="nft-trait-key">Рынок (⭐)</span><span class="nft-trait-val">~${Number(item.floor_stars).toLocaleString("ru-RU")} ⭐</span></div>` : ""}
          ${item.supply ? `<div class="nft-trait-row"><span class="nft-trait-key">Тираж коллекции</span><span class="nft-trait-val">${Number(item.supply).toLocaleString("ru-RU")} шт.</span></div>` : ""}
          <div class="nft-trait-row">
            <span class="nft-trait-key">Фон</span>
            <span class="nft-trait-val">${escapeHtml(item.backdrop_name)} <span class="nft-rarity-pct">${escapeHtml(item.backdrop_rarity)}</span></span>
          </div>
          <div class="nft-trait-row">
            <span class="nft-trait-key">Узор</span>
            <span class="nft-trait-val">${escapeHtml(item.pattern_emoji)} ${escapeHtml(item.pattern_name)} <span class="nft-rarity-pct">${escapeHtml(item.pattern_rarity)}</span></span>
          </div>
          <div class="nft-trait-row">
            <span class="nft-trait-key">Передано раз</span>
            <span class="nft-trait-val">${item.transfer_count || 0}</span>
          </div>
        `;
        body.appendChild(table);
        table.querySelector("#nft-owner-link").onclick = () => openUserProfileModal(owner.id);

        if (isMine) {
          const actions = document.createElement("div");
          actions.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;";

          const trBtn = document.createElement("button");
          trBtn.type = "button";
          trBtn.className = "btn-primary";
          trBtn.textContent = "🎁 Передать NFT";
          trBtn.onclick = () => openTransferNftModal(item);
          actions.appendChild(trBtn);

          if (item.kind === "gift_nft" && !item.is_upgraded) {
            const upBtn = document.createElement("button");
            upBtn.type = "button";
            upBtn.className = "btn-secondary";
            upBtn.textContent = "✨ Улучшить (25 ⭐)";
            upBtn.onclick = async () => {
              try {
                const upRes = await apiFetch(`/api/economy/nft/${item.id}/upgrade`, { method: "POST" });
                state.user = upRes.user;
                renderDrawerProfile();
                spawnReactionBurst("✨");
                showToast("Подарок улучшен в коллекционный NFT!");
                openNftDetailModal(item.id);
              } catch (err) {
                showToast(err.message);
              }
            };
            actions.appendChild(upBtn);
          } else if (item.kind === "gift_nft") {
            const wearBtn = document.createElement("button");
            wearBtn.type = "button";
            wearBtn.className = "btn-secondary";
            wearBtn.textContent = state.user.emoji_status === item.emoji ? "✅ Надет в статус" : "👑 Надеть статус";
            wearBtn.onclick = async () => {
              const wRes = await apiFetch(`/api/economy/nft/${item.id}/wear`, { method: "POST" });
              state.user = wRes.user;
              renderDrawerProfile();
              showToast(`Эмодзи-статус ${item.emoji} установлен!`);
              openNftDetailModal(item.id);
            };
            actions.appendChild(wearBtn);
          } else {
            const eqBtn = document.createElement("button");
            eqBtn.type = "button";
            eqBtn.className = "btn-secondary";
            eqBtn.textContent = "⚡ Активировать";
            eqBtn.onclick = async () => {
              try {
                const eqRes = await apiFetch("/api/economy/equip", { method: "POST", body: JSON.stringify({ item_id: item.id }) });
                state.user = eqRes.user;
                renderDrawerProfile();
                showToast(`Активировано: ${item.title}`);
                openNftDetailModal(item.id);
              } catch (err) {
                showToast(err.message);
              }
            };
            actions.appendChild(eqBtn);
          }

          if (item.kind === "gift_nft") {
            const pinBtn = document.createElement("button");
            pinBtn.type = "button";
            pinBtn.className = "btn-secondary";
            pinBtn.textContent = item.pinned_on_profile ? "👁️ Скрыть с профиля" : "📌 На витрину профиля";
            pinBtn.onclick = async () => {
              await apiFetch("/api/economy/equip", { method: "POST", body: JSON.stringify({ item_id: item.id }) });
              openNftDetailModal(item.id);
            };
            actions.appendChild(pinBtn);
          }

          const sellBtn = document.createElement("button");
          sellBtn.type = "button";
          sellBtn.className = "btn-secondary";
          sellBtn.textContent = item.sale_price ? `🏷️ Снять (⭐${item.sale_price})` : "🏷️ Продать на Маркете";
          sellBtn.onclick = async () => {
            if (item.sale_price) {
              await apiFetch(`/api/economy/nft/${item.id}/sell`, { method: "POST", body: JSON.stringify({ price: null }) });
              showToast("Снято с продажи");
              openNftDetailModal(item.id);
            } else {
              const raw = window.prompt("Цена продажи в Звёздах (от 10 до 100000):", String(Math.max(50, item.stars_price || 150)));
              if (!raw) return;
              const price = parseInt(raw, 10);
              if (!price || price < 10) { showToast("Укажите цену от 10 ⭐"); return; }
              try {
                await apiFetch(`/api/economy/nft/${item.id}/sell`, { method: "POST", body: JSON.stringify({ price }) });
                showToast(`Выставлено на Маркет за ${price} ⭐!`);
                openNftDetailModal(item.id);
              } catch (err) {
                showToast(err.message);
              }
            }
          };
          actions.appendChild(sellBtn);

          if (item.kind === "gift_nft") {
            const convBtn = document.createElement("button");
            convBtn.type = "button";
            convBtn.className = "btn-danger";
            convBtn.style.gridColumn = "1 / -1";
            const refund = Math.max(10, Math.floor((item.stars_price || 50) * 0.85));
            convBtn.textContent = `⭐ Обменять обратно на ${refund} ⭐`;
            convBtn.onclick = async () => {
              const cRes = await apiFetch(`/api/economy/nft/${item.id}/convert`, { method: "POST" });
              state.user = cRes.user;
              renderDrawerProfile();
              closeModal();
              spawnReactionBurst("⭐");
              showToast(`Получено +${cRes.refund} ⭐`);
            };
            actions.appendChild(convBtn);
          }

          body.appendChild(actions);
        } else if (item.sale_price) {
          const buyBtn = document.createElement("button");
          buyBtn.type = "button";
          buyBtn.className = "btn-primary";
          buyBtn.textContent = `🛒 Купить этот NFT за ${item.sale_price} ⭐`;
          buyBtn.onclick = async () => {
            try {
              const bRes = await apiFetch(`/api/economy/nft/${item.id}/buy`, { method: "POST" });
              state.user = bRes.user;
              renderDrawerProfile();
              spawnReactionBurst(item.emoji);
              showToast(`NFT ${item.title} #${item.serial_number} теперь ваш!`);
              openNftDetailModal(item.id);
            } catch (err) {
              showToast(err.message);
            }
          };
          body.appendChild(buyBtn);
        }
      } catch (err) {
        body.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  function openTransferNftModal(item) {
    openModal(`Передать: ${item.emoji} ${item.title}`, async (body) => {
      const noteInp = document.createElement("input");
      noteInp.type = "text";
      noteInp.placeholder = "Комментарий к передаче (необязательно)...";
      noteInp.style.cssText = "padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-secondary);";
      body.appendChild(noteInp);

      const searchInp = document.createElement("input");
      searchInp.type = "search";
      searchInp.placeholder = "Поиск получателя по @username или имени...";
      searchInp.style.cssText = "padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-secondary);";
      body.appendChild(searchInp);

      const listWrap = document.createElement("div");
      listWrap.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      body.appendChild(listWrap);

      async function loadCandidates(q = "") {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        listWrap.innerHTML = "";
        const users = (res.users || []).filter((u) => u.id !== state.user.id);
        if (!users.length) {
          listWrap.innerHTML = `<div class="hint">Другие пользователи не найдены.</div>`;
          return;
        }
        for (const u of users) {
          const row = document.createElement("div");
          row.className = "member-row";
          const av = document.createElement("div");
          av.className = "avatar avatar-sm";
          renderAvatar(av, { title: u.display_name, avatarUrl: u.avatar_url, accentColor: u.name_color || u.accent_color, isOnline: u.is_online });
          const info = document.createElement("div");
          info.className = "member-row-info";
          info.innerHTML = `<div class="member-row-name">${escapeHtml(u.display_name)}${renderBadgesHtml(u)}</div>
            <div class="member-row-sub">@${escapeHtml(u.username)}</div>`;
          const sendBtn = document.createElement("span");
          sendBtn.className = "role-chip";
          sendBtn.textContent = "Передать";
          row.append(av, info, sendBtn);
          row.onclick = async () => {
            try {
              const tRes = await apiFetch(`/api/economy/nft/${item.id}/transfer`, {
                method: "POST",
                body: JSON.stringify({ target_user_id: u.id, message: noteInp.value.trim() }),
              });
              state.user = tRes.user;
              renderDrawerProfile();
              closeModal();
              spawnReactionBurst(item.emoji);
              await refreshChats();
              await openChat(tRes.chat_id);
              showToast(`NFT ${item.title} передан пользователю ${u.display_name}!`);
            } catch (err) {
              showToast(err.message);
            }
          };
          listWrap.appendChild(row);
        }
      }

      searchInp.oninput = () => loadCandidates(searchInp.value.trim());
      await loadCandidates("");
    });
  }

  // ---------- QR Code, Send NFT Gift Flow (00:25-00:33) & Stars Modals ----------

  function openQrProfileModal(u) {
    openModal(`QR-код · @${u.username}`, (body) => {
      const card = document.createElement("div");
      card.className = "tg-stars-starfield";
      const av = document.createElement("div");
      av.className = "avatar avatar-xl";
      renderAvatar(av, { title: u.display_name, avatarUrl: u.avatar_url, accentColor: u.name_color || u.accent_color, isOnline: true });
      const qrBox = document.createElement("div");
      qrBox.style.cssText = "background:#fff;padding:14px;border-radius:18px;display:inline-flex;flex-direction:column;align-items:center;gap:6px;";
      const qrCells = Array.from({ length: 49 }, (_, idx) => {
        const hash = ((u.username.charCodeAt(idx % u.username.length) * (idx + 7)) % 5) !== 0;
        const corner = (idx < 3 || idx > 45 || idx % 7 === 0);
        return `<rect x="${(idx % 7) * 18 + 6}" y="${Math.floor(idx / 7) * 18 + 6}" width="14" height="14" rx="3" fill="${(hash || corner) ? "#0a84ff" : "transparent"}"/>`;
      }).join("");
      qrBox.innerHTML = `<svg width="136" height="136" viewBox="0 0 136 136">${qrCells}</svg><div style="color:#0a84ff;font-weight:800;font-size:14px;">@${escapeHtml(u.username)}</div>`;
      card.append(av, qrBox);
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn-primary";
      copyBtn.textContent = "Скопировать ссылку на профиль";
      copyBtn.onclick = async () => {
        await navigator.clipboard.writeText(`${location.origin}/?u=${u.username}`).catch(() => {});
        showToast(`Ссылка @${u.username} скопирована`);
      };
      body.append(card, copyBtn);
    });
  }

  async function openPickGiftRecipientModal(forStars = false) {
    openModal(forStars ? "Подарить звёзды друзьям" : "Отправить подарок", async (body) => {
      const sInp = document.createElement("input");
      sInp.type = "search";
      sInp.placeholder = "🔍 Поиск контакта или @юзернейма...";
      sInp.style.cssText = "padding:10px 14px;border-radius:12px;border:1px solid var(--border);background:var(--bg-secondary);color:var(--text);";
      body.appendChild(sInp);

      const listWrap = document.createElement("div");
      listWrap.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      body.appendChild(listWrap);

      async function loadUsers(q = "") {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        listWrap.innerHTML = "";
        const selfLbl = document.createElement("div");
        selfLbl.className = "tg-ios-group-title";
        selfLbl.textContent = "ЭТО ВЫ";
        listWrap.appendChild(selfLbl);

        const makeRow = (u, subTxt) => {
          const r = document.createElement("div");
          r.className = "chat-item";
          const av = document.createElement("div");
          av.className = "avatar";
          renderAvatar(av, { title: u.display_name, avatarUrl: u.avatar_url, accentColor: u.name_color || u.accent_color, isOnline: u.is_online });
          const main = document.createElement("div");
          main.className = "chat-item-main";
          main.innerHTML = `<div class="chat-item-title">${escapeHtml(u.display_name)}</div><div class="chat-item-preview">${escapeHtml(subTxt)}</div>`;
          r.append(av, main);
          r.onclick = () => forStars ? openSendStarsModal(u) : openSendGiftModal(u);
          return r;
        };

        if (state.user) listWrap.appendChild(makeRow(state.user, forStars ? "пополнить свой баланс" : "купить подарок себе"));
        const cLbl = document.createElement("div");
        cLbl.className = "tg-ios-group-title";
        cLbl.textContent = "ЧАСТЫЕ КОНТАКТЫ";
        listWrap.appendChild(cLbl);

        for (const u of (res.users || []).filter((x) => !state.user || x.id !== state.user.id)) {
          listWrap.appendChild(makeRow(u, `@${u.username} · ${u.is_online ? "в сети" : formatLastSeen(u.last_seen_at)}`));
        }
      }
      sInp.oninput = () => loadUsers(sInp.value.trim());
      await loadUsers("");
    });
  }

  async function openGiftBuyConfirmSheet(g, targetUser, cat, noteDefault = "", upgradeDefault = true) {
    const isSelf = state.user && targetUser.id === state.user.id;
    openModal(isSelf ? `Купить: ${g.title}` : `Подарить → ${targetUser.display_name}`, (body) => {
      const hero = document.createElement("div");
      hero.className = "tg-stars-starfield";
      const visual = nftSvg(g.id, "Classic Plush", 104, { kind: "gift_nft", thumbUrl: g.thumb || "" }) || iosEmoji(g.emoji);
      const floorLine = g.floor_rub
        ? `Рынок: от ${Number(g.floor_rub).toLocaleString("ru-RU")} ₽ · ${g.floor_ton || "?"} TON · ~${Number(g.floor_stars || 0).toLocaleString("ru-RU")} ★`
        : `Рынок: ~${Number(g.floor_stars || g.price).toLocaleString("ru-RU")} ★`;
      hero.innerHTML = `
        <div>${visual}</div>
        <div style="font-size:20px;font-weight:800;">${escapeHtml(g.title)}</div>
        <div style="font-size:12.5px;color:#fbbf24;font-weight:700;">${floorLine}</div>
        ${g.supply ? `<div style="font-size:12px;color:rgba(255,255,255,0.72);">Тираж коллекции: ${Number(g.supply).toLocaleString("ru-RU")} шт.</div>` : ""}
      `;
      body.appendChild(hero);

      const upgLabel = document.createElement("label");
      upgLabel.style.cssText = "display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;padding:4px 2px;";
      const upgCb = document.createElement("input");
      upgCb.type = "checkbox";
      upgCb.checked = upgradeDefault;
      upgLabel.append(upgCb, `Улучшить в коллекционный NFT (+${cat.upgrade_price} ⭐)`);
      body.appendChild(upgLabel);

      const noteInp = document.createElement("input");
      noteInp.type = "text";
      noteInp.value = noteDefault;
      noteInp.placeholder = "Подпись к подарку (необязательно)...";
      noteInp.style.cssText = "padding:10px 12px;border-radius:12px;border:1px solid var(--border);background:var(--bg-secondary);color:var(--text);";
      body.appendChild(noteInp);

      const buyBtn = document.createElement("button");
      buyBtn.type = "button";
      buyBtn.className = "btn-primary";
      const refreshCost = () => {
        const total = Number(g.price) + (upgCb.checked ? Number(cat.upgrade_price) : 0);
        buyBtn.textContent = `${isSelf ? "Купить подарок" : `Отправить для ${targetUser.display_name}`} за ${total} ⭐`;
      };
      upgCb.onchange = refreshCost;
      refreshCost();

      buyBtn.onclick = async () => {
        try {
          const res = await apiFetch("/api/economy/send-gift", {
            method: "POST",
            body: JSON.stringify({
              target_user_id: targetUser.id,
              template_id: g.id,
              message: noteInp.value.trim(),
              upgrade_to_nft: upgCb.checked,
            }),
          });
          state.user = res.user;
          renderDrawerProfile();
          spawnReactionBurst(g.emoji);
          showToast(`${isSelf ? "Куплен" : "Отправлен"} подарок ${g.emoji} ${g.title} #${res.nft.serial_number}!`);
          if (isSelf) openNftDetailModal(res.nft.id);
          else { closeModal(); await refreshChats(); await openChat(res.chat_id); }
        } catch (err) {
          showToast(err.message);
        }
      };
      body.appendChild(buyBtn);
    });
  }

  async function openSendGiftModal(targetUser) {
    openModal(`Купить подарок`, async (body) => {
      try {
        const cat = await apiFetch("/api/economy/catalog");
        const hero = document.createElement("div");
        hero.className = "tg-stars-starfield";
        const av = document.createElement("div");
        av.className = "avatar avatar-lg";
        renderAvatar(av, { title: targetUser.display_name, avatarUrl: targetUser.avatar_url, accentColor: targetUser.name_color || targetUser.accent_color, isOnline: targetUser.is_online });
        hero.innerHTML = `<div style="position:absolute;top:12px;right:14px;" class="tg-gift-star-pill">Баланс ⭐ ${Number(cat.stars_balance).toLocaleString("ru-RU")}</div>`;
        hero.prepend(av);
        const hTitle = document.createElement("div");
        hTitle.style.cssText = "font-size:18px;font-weight:800;";
        hTitle.textContent = `Купить подарок → ${targetUser.display_name}`;
        hero.appendChild(hTitle);
        body.appendChild(hero);

        const segRow = document.createElement("div");
        segRow.className = "tg-profile-seg-pills";
        segRow.style.padding = "2px 0";
        segRow.innerHTML = `
          <button type="button" class="tg-seg-pill active" data-sg="all">Все (${(cat.gifts || []).length})</button>
          <button type="button" class="tg-seg-pill" data-sg="collectibles">Коллекционные</button>
          <button type="button" class="tg-seg-pill" data-sg="mythic">Мифические</button>
          <button type="button" class="tg-seg-pill" data-sg="legendary">Легендарные</button>
        `;
        body.appendChild(segRow);

        const searchInp = document.createElement("input");
        searchInp.type = "search";
        searchInp.placeholder = `Поиск по ${(cat.gifts || []).length} коллекциям (₽ / TON / ★)...`;
        searchInp.style.cssText = "padding:9px 12px;border-radius:12px;border:1px solid var(--border);background:var(--bg-secondary);color:var(--text);";
        body.appendChild(searchInp);

        const grid = document.createElement("div");
        grid.className = "tg-gift-grid-3col";
        body.appendChild(grid);

        let curFilter = "all";
        function renderSendGrid() {
          grid.innerHTML = "";
          const q = searchInp.value.trim().toLowerCase();
          const filtered = (cat.gifts || []).filter((g) => {
            if (curFilter === "collectibles" && !g.floor_stars) return false;
            if (curFilter === "mythic" && g.category !== "mythic") return false;
            if (curFilter === "legendary" && g.category !== "legendary") return false;
            return !q || g.title.toLowerCase().includes(q) || g.id.toLowerCase().includes(q);
          });
          for (const g of filtered) {
            const tile = document.createElement("div");
            tile.className = "tg-gift-tile-3col";
            const visual = nftSvg(g.id, "Classic Plush", 60, { kind: "gift_nft", thumbUrl: g.thumb || "" }) || iosEmoji(g.emoji);
            const floorBadge = Number(g.floor_stars || g.price || 0).toLocaleString("ru-RU");
            tile.innerHTML = `
              <div class="tg-gift-ribbon">МАРКЕТ</div>
              <div class="tg-gift-tile-art">${visual}</div>
              <div class="tg-gift-tile-title">${escapeHtml(g.title)}</div>
              <div class="tg-gift-star-pill">★ ${floorBadge}+</div>
            `;
            tile.title = g.floor_rub ? `${g.title}: от ${g.floor_rub.toLocaleString("ru-RU")} ₽ · ${g.floor_ton} TON` : g.title;
            tile.onclick = () => openGiftBuyConfirmSheet(g, targetUser, cat, "", true);
            grid.appendChild(tile);
          }
        }
        segRow.querySelectorAll(".tg-seg-pill").forEach((b) => {
          b.onclick = () => {
            curFilter = b.dataset.sg;
            segRow.querySelectorAll(".tg-seg-pill").forEach((x) => x.classList.toggle("active", x === b));
            renderSendGrid();
          };
        });
        searchInp.oninput = renderSendGrid;
        renderSendGrid();
      } catch (err) {
        body.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
      }
    });
  }

  function openSendStarsModal(targetUser) {
    openModal(`Отправить Звёзды → ${targetUser.display_name}`, (body) => {
      const form = document.createElement("form");
      form.className = "auth-form";
      form.innerHTML = `
        <div class="stars-banner"><div>Ваш баланс: <strong>⭐ ${state.user.stars_balance ?? 0}</strong></div></div>
        <div class="field-group">
          <label>Количество ⭐</label>
          <input id="tr-stars-amt" type="number" min="1" max="10000" value="50" required>
        </div>
        <div class="field-group">
          <label>Комментарий</label>
          <input id="tr-stars-msg" type="text" maxlength="200" placeholder="Держи звёзды!">
        </div>
        <button type="submit" class="btn-primary">Отправить ⭐</button>
      `;
      body.appendChild(form);
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const amount = parseInt(form.querySelector("#tr-stars-amt").value, 10);
          const res = await apiFetch("/api/economy/transfer-stars", {
            method: "POST",
            body: JSON.stringify({ target_user_id: targetUser.id, amount, message: form.querySelector("#tr-stars-msg").value.trim() }),
          });
          state.user = res.user;
          renderDrawerProfile();
          closeModal();
          spawnReactionBurst("⭐");
          await refreshChats();
          await openChat(res.chat_id);
        } catch (err) {
          showToast(err.message);
        }
      };
    });
  }

  // ---------- Full Telegram Marketplace, Catalog, +888, Usernames, Vault & Premium ----------

  async function openShopModal(activeTab = "gifts") {
    openModal("TeleFree Маркет и Звёзды", async (body) => {
      let currentTab = activeTab;
      let giftCategory = "all";
      let giftSearch = "";
      let giftSort = "default";
      let ledgerFilter = "all";
      let marketKind = "";
      let marketRarity = "";
      let marketSort = "newest";

      async function renderShop() {
        body.innerHTML = `<div style="text-align:center;padding:18px;color:var(--text-sec);">Загрузка каталога...</div>`;
        const qs = new URLSearchParams({ sort: marketSort });
        if (marketKind) qs.set("kind", marketKind);
        if (marketRarity) qs.set("rarity", marketRarity);
        const cat = await apiFetch(`/api/economy/catalog?${qs.toString()}`);
        state.user.stars_balance = cat.stars_balance;
        state.user.is_premium = cat.is_premium;
        renderDrawerProfile();
        if (!$("mobile-settings-view").classList.contains("hidden")) renderMobileSettings();

        body.innerHTML = "";
        if (currentTab !== "stars") {
          const banner = document.createElement("div");
          banner.className = "stars-banner";
          banner.innerHTML = `
            <div>
              <div style="font-size:12px;opacity:.9;">Баланс Telegram Stars (виртуально)</div>
              <div style="font-size:21px;font-weight:800;">${iosEmoji("⭐")} ${Number(cat.stars_balance).toLocaleString("ru-RU")}</div>
            </div>
            <button type="button" id="shop-claim-stars" class="btn-secondary" style="color:#111;background:#fff;border:none;">+${cat.daily_bonus} ⭐</button>
          `;
          body.appendChild(banner);
          banner.querySelector("#shop-claim-stars").onclick = async () => {
            const res = await apiFetch("/api/economy/claim-daily", { method: "POST" });
            state.user = res.user;
            spawnReactionBurst("⭐");
            showToast(`Начислено +${res.added} ⭐ бесплатно!`);
            await renderShop();
          };
        }

        const tabs = document.createElement("div");
        tabs.className = "shop-tabs";
        const tabDefs = [
          { id: "stars", label: "⭐ Звёзды" },
          { id: "gifts", label: `🎁 Каталог (${cat.gifts.length})` },
          { id: "market", label: "🛒 Маркет" },
          { id: "numbers", label: "📱 +888" },
          { id: "usernames", label: "@ Ники" },
          { id: "vault", label: `🖼️ Мои (${(cat.owned_items || []).length})` },
          { id: "premium", label: "✦ Премиум" },
        ];
        for (const t of tabDefs) {
          const b = document.createElement("button");
          b.type = "button";
          b.className = `shop-tab${currentTab === t.id ? " active" : ""}`;
          b.textContent = t.label;
          b.onclick = () => { currentTab = t.id; renderShop(); };
          tabs.appendChild(b);
        }
        body.appendChild(tabs);

        const content = document.createElement("div");
        content.style.cssText = "display:flex;flex-direction:column;gap:12px;";
        body.appendChild(content);

        if (currentTab === "stars") {
          const hero = document.createElement("div");
          hero.className = "tg-stars-starfield";
          hero.innerHTML = `
            <div class="tg-stars-big-emblem">${iosEmoji("⭐")}</div>
            <div style="font-size:21px;font-weight:800;">Звёзды Telegram</div>
            <div class="tg-stars-balance-num">⭐ ${Number(cat.stars_balance).toLocaleString("ru-RU")}</div>
            <div style="font-size:13px;color:rgba(255,255,255,0.72);">Ваш баланс</div>
            <div class="tg-stars-cta-row">
              <button type="button" class="tg-stars-blue-btn" id="stars-btn-topup">Пополнить</button>
              <button type="button" class="tg-stars-blue-btn" id="stars-btn-stats">Статистика</button>
            </div>
            <button type="button" class="tg-stars-link-btn" id="stars-btn-gift-friends">🎁 Подарить звёзды друзьям</button>
          `;
          content.appendChild(hero);

          hero.querySelector("#stars-btn-gift-friends").onclick = () => openPickGiftRecipientModal(true);
          hero.querySelector("#stars-btn-stats").onclick = () => {
            openModal("Статистика Звёзд ⭐", (sb) => {
              const card = document.createElement("div");
              card.className = "tg-info-card";
              card.innerHTML = `
                <div class="tg-info-row"><div class="tg-info-val">⭐ ${Number(cat.stars_balance).toLocaleString("ru-RU")}</div><div class="tg-info-lbl">Текущий баланс</div></div>
                <div class="tg-info-row"><div class="tg-info-val" style="color:#30d158;">+${Number(cat.stars_earned_total || 0).toLocaleString("ru-RU")} ⭐</div><div class="tg-info-lbl">Получено всего (пополнения, продажи, реакции)</div></div>
                <div class="tg-info-row"><div class="tg-info-val" style="color:#ff453a;">-${Number(cat.stars_spent_total || 0).toLocaleString("ru-RU")} ⭐</div><div class="tg-info-lbl">Потрачено всего (подарки, NFT, Premium)</div></div>
              `;
              const back = document.createElement("button");
              back.type = "button";
              back.className = "btn-primary";
              back.textContent = "Назад к Звёздам";
              back.onclick = () => openShopModal("stars");
              sb.append(card, back);
            });
          };

          const earnGrp = document.createElement("div");
          earnGrp.className = "tg-ios-group";
          earnGrp.style.margin = "0";
          earnGrp.innerHTML = `
            <button type="button" class="tg-ios-row" id="stars-earn-btn">
              <span class="tg-ios-ico" style="background:linear-gradient(135deg,#0a84ff,#5e5ce6);">🤝</span>
              <span class="tg-ios-row-label">Заработать звёзды<br><span style="font-size:12px;color:var(--text-sec);">Получить ежедневный бонус +${cat.daily_bonus} ⭐</span></span>
              <span class="tg-ios-chevron">›</span>
            </button>
          `;
          earnGrp.querySelector("#stars-earn-btn").onclick = async () => {
            const res = await apiFetch("/api/economy/claim-daily", { method: "POST" });
            state.user = res.user;
            spawnReactionBurst("⭐");
            showToast(`Заработано +${res.added} ⭐ бесплатно!`);
            await renderShop();
          };
          content.appendChild(earnGrp);

          const pkWrap = document.createElement("div");
          pkWrap.id = "tg-star-packs-anchor";
          pkWrap.style.cssText = "display:flex;flex-direction:column;gap:8px;";
          const pkLbl = document.createElement("div");
          pkLbl.className = "tg-ios-group-title";
          pkLbl.style.paddingLeft = "4px";
          pkLbl.textContent = "ПОПОЛНИТЬ БАЛАНС (1:1 БЕСПЛАТНО)";
          pkWrap.appendChild(pkLbl);

          const pkGrid = document.createElement("div");
          pkGrid.className = "tg-star-packs-grid";
          for (const pk of cat.star_packs || []) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "tg-star-pack";
            btn.innerHTML = `
              <div class="tg-star-pack-left">
                <span>${iosEmoji("⭐")}</span>
                <div>
                  <div>${Number(pk.stars).toLocaleString("ru-RU")} ⭐</div>
                  ${pk.badge ? `<div style="font-size:10px;color:#fbbf24;font-weight:700;">${escapeHtml(pk.badge)}</div>` : ""}
                </div>
              </div>
              <div class="tg-star-pack-right">~${Number(pk.ref_rub).toLocaleString("ru-RU")} ₽<br><span style="color:#30d158;">0 ₽ здесь</span></div>
            `;
            btn.onclick = async () => {
              try {
                const res = await apiFetch("/api/economy/buy-stars", {
                  method: "POST",
                  body: JSON.stringify({ amount: pk.stars }),
                });
                state.user = res.user;
                spawnReactionBurst("⭐");
                showToast(`Зачислено +${Number(pk.stars).toLocaleString("ru-RU")} ⭐!`);
                await renderShop();
              } catch (err) {
                showToast(err.message);
              }
            };
            pkGrid.appendChild(btn);
          }
          pkWrap.appendChild(pkGrid);
          content.appendChild(pkWrap);
          hero.querySelector("#stars-btn-topup").onclick = () => pkWrap.scrollIntoView({ behavior: "smooth", block: "start" });

          const subLbl = document.createElement("div");
          subLbl.className = "tg-ios-group-title";
          subLbl.style.paddingLeft = "4px";
          subLbl.textContent = "МОИ ПОДПИСКИ И ОПЕРАЦИИ";
          content.appendChild(subLbl);

          const lTabs = document.createElement("div");
          lTabs.className = "tg-stars-underlined-tabs";
          lTabs.innerHTML = `
            <button type="button" class="tg-stars-utab${ledgerFilter === "all" ? " active" : ""}" data-lf="all">Все операции</button>
            <button type="button" class="tg-stars-utab${ledgerFilter === "in" ? " active" : ""}" data-lf="in">Зачисления</button>
            <button type="button" class="tg-stars-utab${ledgerFilter === "out" ? " active" : ""}" data-lf="out">Списания</button>
          `;
          lTabs.querySelectorAll(".tg-stars-utab").forEach((b) => {
            b.onclick = () => { ledgerFilter = b.dataset.lf; renderLedgerList(); };
          });
          content.appendChild(lTabs);

          const txCard = document.createElement("div");
          txCard.className = "tg-info-card";
          content.appendChild(txCard);

          function renderLedgerList() {
            lTabs.querySelectorAll(".tg-stars-utab").forEach((b) => b.classList.toggle("active", b.dataset.lf === ledgerFilter));
            txCard.innerHTML = "";
            const rows = (cat.transactions || []).filter((t) => {
              if (ledgerFilter === "in") return t.amount > 0;
              if (ledgerFilter === "out") return t.amount < 0;
              return true;
            });
            if (!rows.length) {
              txCard.innerHTML = `<div class="hint" style="padding:12px 0;">Нет транзакций в этой категории.</div>`;
              return;
            }
            for (const tx of rows) {
              const r = document.createElement("div");
              r.className = "tg-tx-row";
              r.innerHTML = `
                <div style="min-width:0;">
                  <div style="font-size:13.5px;font-weight:600;">${escapeHtml(tx.description)}</div>
                  <div style="font-size:11px;color:var(--text-sec);">${escapeHtml(tx.tx_code || `STARS-${tx.id}`)} · ${tx.created_at ? new Date(tx.created_at).toLocaleString("ru-RU") : ""}</div>
                </div>
                <strong style="font-size:14px;white-space:nowrap;color:${tx.amount > 0 ? "#30d158" : "#ff453a"};">${tx.amount > 0 ? `+${tx.amount}` : tx.amount} ⭐</strong>
              `;
              r.onclick = () => {
                openModal("Чек транзакции ⭐", (mb) => {
                  const box = document.createElement("div");
                  box.className = "tg-info-card";
                  box.innerHTML = `
                    <div class="tg-info-row"><div class="tg-info-val">${escapeHtml(tx.tx_code || `STARS-${tx.id}`)}</div><div class="tg-info-lbl">ID транзакции</div></div>
                    <div class="tg-info-row"><div class="tg-info-val" style="color:${tx.amount > 0 ? "#30d158" : "#ff453a"};">${tx.amount > 0 ? `+${tx.amount}` : tx.amount} ⭐</div><div class="tg-info-lbl">Сумма</div></div>
                    <div class="tg-info-row"><div class="tg-info-val">${escapeHtml(tx.description)}</div><div class="tg-info-lbl">Назначение</div></div>
                    <div class="tg-info-row"><div class="tg-info-val">Выполнено · ${tx.created_at ? new Date(tx.created_at).toLocaleString("ru-RU") : "сейчас"}</div><div class="tg-info-lbl">Статус</div></div>
                  `;
                  const backBtn = document.createElement("button");
                  backBtn.type = "button";
                  backBtn.className = "btn-primary";
                  backBtn.textContent = "Назад к Звёздам";
                  backBtn.onclick = () => openShopModal("stars");
                  mb.append(box, backBtn);
                });
              };
              txCard.appendChild(r);
            }
          }
          renderLedgerList();
        } else if (currentTab === "gifts") {
          const filterBar = document.createElement("div");
          filterBar.className = "market-filters";
          const catSel = document.createElement("select");
          catSel.className = "market-select";
          catSel.innerHTML = `
            <option value="all">Все (${cat.gifts.length})</option>
            <option value="mythic">Мифические</option>
            <option value="legendary">Легендарные</option>
            <option value="rare">Редкие</option>
            <option value="classic">Классика</option>
          `;
          catSel.value = giftCategory;
          catSel.onchange = () => { giftCategory = catSel.value; renderGiftGrid(); };

          const sortSel = document.createElement("select");
          sortSel.className = "market-select";
          sortSel.innerHTML = `
            <option value="default">По тиражу</option>
            <option value="floor_desc">Дорогие ↓</option>
            <option value="floor_asc">Дешёвые ↑</option>
            <option value="supply_asc">Редкий тираж</option>
            <option value="title_asc">A-Z</option>
          `;
          sortSel.value = giftSort;
          sortSel.onchange = () => { giftSort = sortSel.value; renderGiftGrid(); };

          const sInp = document.createElement("input");
          sInp.type = "search";
          sInp.className = "market-select";
          sInp.placeholder = "Поиск по 125 NFT...";
          sInp.value = giftSearch;
          sInp.oninput = () => { giftSearch = sInp.value; renderGiftGrid(); };
          filterBar.append(catSel, sortSel, sInp);
          content.appendChild(filterBar);

          const sendFriendBtn = document.createElement("button");
          sendFriendBtn.type = "button";
          sendFriendBtn.className = "btn-secondary";
          sendFriendBtn.style.cssText = "width:100%;font-weight:700;";
          sendFriendBtn.textContent = "🎁 Выбрать получателя (Отправить подарок другу)";
          sendFriendBtn.onclick = () => openPickGiftRecipientModal(false);
          content.appendChild(sendFriendBtn);

          const grid = document.createElement("div");
          grid.className = "tg-gift-grid-3col";
          content.appendChild(grid);

          function renderGiftGrid() {
            grid.innerHTML = "";
            let list = cat.gifts.filter((g) => {
              if (giftCategory !== "all" && g.category !== giftCategory) return false;
              if (giftSearch.trim() && !g.title.toLowerCase().includes(giftSearch.trim().toLowerCase())) return false;
              return true;
            });
            if (giftSort === "floor_desc") list = [...list].sort((a, b) => (b.floor_rub || 0) - (a.floor_rub || 0));
            else if (giftSort === "floor_asc") list = [...list].sort((a, b) => (a.floor_rub || 0) - (b.floor_rub || 0));
            else if (giftSort === "supply_asc") list = [...list].sort((a, b) => (a.supply || 999999) - (b.supply || 999999));
            else if (giftSort === "title_asc") list = [...list].sort((a, b) => a.title.localeCompare(b.title));

            for (const g of list) {
              const tile = document.createElement("div");
              tile.className = "tg-gift-tile-3col";
              const visual = nftSvg(g.id, "Classic Plush", 60, { kind: "gift_nft", thumbUrl: g.thumb || "" }) || iosEmoji(g.emoji);
              const starNum = Number(g.floor_stars || g.price || 0).toLocaleString("ru-RU");
              tile.innerHTML = `
                <div class="tg-gift-ribbon">МАРКЕТ</div>
                <div class="tg-gift-tile-art">${visual}</div>
                <div class="tg-gift-tile-title">${escapeHtml(g.title)}</div>
                <div class="tg-gift-star-pill">★ ${starNum}+</div>
              `;
              tile.title = g.floor_rub ? `${g.title}: от ${g.floor_rub.toLocaleString("ru-RU")} ₽ · ${g.floor_ton} TON` : g.title;
              tile.onclick = () => openGiftBuyConfirmSheet(g, state.user, cat, "Моя коллекция NFT", true);
              grid.appendChild(tile);
            }
          }
          renderGiftGrid();
        } else if (currentTab === "market") {
          const filters = document.createElement("div");
          filters.className = "market-filters";
          filters.innerHTML = `
            <select id="mk-kind" class="market-select">
              <option value="">Все типы</option>
              <option value="gift_nft">NFT Подарки</option>
              <option value="number">Номера +888</option>
              <option value="username">@Юзернеймы</option>
            </select>
            <select id="mk-rarity" class="market-select">
              <option value="">Любая редкость</option>
              <option value="Mythic">Mythic</option>
              <option value="Epic">Epic</option>
              <option value="Rare">Rare</option>
              <option value="Common">Common</option>
            </select>
            <select id="mk-sort" class="market-select">
              <option value="newest">Новые</option>
              <option value="price_asc">Сначала дешёвые</option>
              <option value="price_desc">Сначала дорогие</option>
              <option value="serial_asc">Низкий #номер</option>
            </select>
          `;
          filters.querySelector("#mk-kind").value = marketKind;
          filters.querySelector("#mk-rarity").value = marketRarity;
          filters.querySelector("#mk-sort").value = marketSort;
          filters.querySelector("#mk-kind").onchange = (e) => { marketKind = e.target.value; renderShop(); };
          filters.querySelector("#mk-rarity").onchange = (e) => { marketRarity = e.target.value; renderShop(); };
          filters.querySelector("#mk-sort").onchange = (e) => { marketSort = e.target.value; renderShop(); };
          content.appendChild(filters);

          const listings = cat.market_listings || [];
          if (!listings.length) {
            content.appendChild(Object.assign(document.createElement("div"), {
              className: "hint",
              textContent: "На P2P-маркете пока нет лотов по выбранному фильтру. Откройте любой свой NFT в разделе «Мои» и нажмите «Продать на Маркете»!",
            }));
          } else {
            const grid = document.createElement("div");
            grid.className = "nft-grid";
            for (const item of listings) {
              const card = document.createElement("div");
              card.className = "nft-card";
              card.style.background = item.backdrop_color;
              const visual = nftSvg(item.slug || item.kind, item.model_name, 58, {
                serialNumber: item.serial_number,
                isUpgraded: !!item.is_upgraded,
                kind: item.kind || "gift_nft",
                thumbUrl: item.thumb_url || "",
              }) || iosEmoji(item.emoji);
              card.innerHTML = `
                <div class="nft-card-emoji">${visual}</div>
                <div class="nft-card-title">${escapeHtml(item.title)}</div>
                <div class="nft-card-meta">#${String(item.serial_number).padStart(4, "0")} · ⭐ ${item.sale_price}</div>
                <div class="nft-card-meta">@${escapeHtml(item.owner_username || "")}</div>
              `;
              card.onclick = () => openNftDetailModal(item.id);
              grid.appendChild(card);
            }
            content.appendChild(grid);
          }
        } else if (currentTab === "numbers") {
          const form = document.createElement("form");
          form.className = "auth-form";
          form.innerHTML = `
            <div class="field-group">
              <label>Создать свой номер +888 (${cat.number_price} ⭐)</label>
              <input id="buy-num-digits" type="text" maxlength="8" placeholder="8 цифр (оставьте пустым для случайного)">
            </div>
            <button type="submit" class="btn-primary">Получить номер +888 за ${cat.number_price} ⭐</button>
          `;
          form.onsubmit = async (e) => {
            e.preventDefault();
            try {
              const digits = form.querySelector("#buy-num-digits").value.trim() || null;
              const res = await apiFetch("/api/economy/buy-number", { method: "POST", body: JSON.stringify({ digits, equip: true }) });
              state.user = res.user;
              showToast(`Номер ${res.item.title} подключён!`);
              await renderShop();
            } catch (err) {
              showToast(err.message);
            }
          };
          content.appendChild(form);

          const featLbl = document.createElement("div");
          featLbl.className = "section-label";
          featLbl.style.paddingLeft = "0";
          featLbl.textContent = "Витрина красивых номеров +888";
          content.appendChild(featLbl);
          const featGrid = document.createElement("div");
          featGrid.className = "nft-grid";
          for (const fn of cat.featured_numbers || []) {
            const card = document.createElement("div");
            card.className = "nft-card";
            card.style.background = fn.available
              ? "linear-gradient(135deg,#0ea5e9,#2563eb)"
              : "linear-gradient(135deg,#475569,#1e293b)";
            card.innerHTML = `
              <div class="nft-card-emoji">${nftSvg("number", "Sapphire Ice", 54)}</div>
              <div class="nft-card-title">${escapeHtml(fn.label)}</div>
              <div class="nft-card-meta">${fn.available ? `⭐ ${fn.price}` : "Занят"}</div>
            `;
            if (fn.available) {
              card.onclick = async () => {
                try {
                  const res = await apiFetch("/api/economy/buy-number", {
                    method: "POST",
                    body: JSON.stringify({ digits: fn.digits, equip: true }),
                  });
                  state.user = res.user;
                  showToast(`Номер ${res.item.title} ваш!`);
                  await renderShop();
                } catch (err) {
                  showToast(err.message);
                }
              };
            }
            featGrid.appendChild(card);
          }
          content.appendChild(featGrid);
        } else if (currentTab === "usernames") {
          const form = document.createElement("form");
          form.className = "auth-form";
          form.innerHTML = `
            <div class="field-group">
              <label>Занять любой свободный @username (${cat.username_price} ⭐)</label>
              <input id="buy-nick-inp" type="text" required minlength="3" maxlength="32" placeholder="например: king_ton">
            </div>
            <button type="submit" class="btn-primary">Занять @username за ${cat.username_price} ⭐</button>
          `;
          form.onsubmit = async (e) => {
            e.preventDefault();
            try {
              const username = form.querySelector("#buy-nick-inp").value.trim();
              const res = await apiFetch("/api/economy/buy-username", { method: "POST", body: JSON.stringify({ username, equip: true }) });
              state.user = res.user;
              showToast(`Юзернейм ${res.item.title} активирован!`);
              await renderShop();
            } catch (err) {
              showToast(err.message);
            }
          };
          content.appendChild(form);

          const featLbl = document.createElement("div");
          featLbl.className = "section-label";
          featLbl.style.paddingLeft = "0";
          featLbl.textContent = "Витрина редких @юзернеймов";
          content.appendChild(featLbl);
          const featGrid = document.createElement("div");
          featGrid.className = "nft-grid";
          for (const fu of cat.featured_usernames || []) {
            const card = document.createElement("div");
            card.className = "nft-card";
            card.style.background = fu.available
              ? "linear-gradient(135deg,#8b5cf6,#ec4899)"
              : "linear-gradient(135deg,#475569,#1e293b)";
            card.innerHTML = `
              <div class="nft-card-emoji">${nftSvg("username", "Holo Crystal", 52)}</div>
              <div class="nft-card-title">@${escapeHtml(fu.handle)}</div>
              <div class="nft-card-meta">${fu.available ? `⭐ ${fu.price}` : "Занят"}</div>
            `;
            if (fu.available) {
              card.onclick = async () => {
                try {
                  const res = await apiFetch("/api/economy/buy-username", {
                    method: "POST",
                    body: JSON.stringify({ username: fu.handle, equip: true }),
                  });
                  state.user = res.user;
                  showToast(`Юзернейм ${res.item.title} ваш!`);
                  await renderShop();
                } catch (err) {
                  showToast(err.message);
                }
              };
            }
            featGrid.appendChild(card);
          }
          content.appendChild(featGrid);
        } else if (currentTab === "vault") {
          const owned = cat.owned_items || [];
          if (!owned.length) {
            content.innerHTML = `<div class="hint">Ваша коллекция пока пуста. Купите подарок, +888 номер или @юзернейм в других вкладках!</div>`;
          } else {
            const grid = document.createElement("div");
            grid.className = "nft-grid";
            for (const item of owned) {
              const card = document.createElement("div");
              card.className = "nft-card";
              card.style.background = item.backdrop_color;
              const visual = nftSvg(item.slug || item.kind, item.model_name, 58, {
                serialNumber: item.serial_number,
                isUpgraded: !!item.is_upgraded,
                kind: item.kind || "gift_nft",
                thumbUrl: item.thumb_url || "",
              }) || iosEmoji(item.emoji);
              card.innerHTML = `
                <div class="nft-card-emoji">${visual}</div>
                <div class="nft-card-title">${escapeHtml(item.title)}</div>
                <div class="nft-card-meta">#${String(item.serial_number).padStart(4, "0")} · ${escapeHtml(item.rarity)}${item.sale_price ? ` · ⭐${item.sale_price}` : ""}</div>
              `;
              card.onclick = () => openNftDetailModal(item.id);
              grid.appendChild(card);
            }
            content.appendChild(grid);
          }
        } else if (currentTab === "premium") {
          const box = document.createElement("div");
          box.style.cssText = "display:flex;flex-direction:column;gap:12px;";
          box.innerHTML = `
            <div style="padding:12px;border-radius:12px;background:var(--accent-soft);font-size:13.5px;">
              <strong>TeleFree Premium ✦</strong> (${cat.is_premium ? "Активен" : `${cat.premium_price} ⭐`}):
              даёт значок ✦, анимированный эмодзи-статус рядом с именем и цветной профиль.
            </div>
          `;
          if (!cat.is_premium) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn-primary";
            btn.textContent = `Активировать Премиум за ${cat.premium_price} ⭐`;
            btn.onclick = async () => {
              try {
                const res = await apiFetch("/api/economy/premium", { method: "POST", body: JSON.stringify({}) });
                state.user = res.user;
                spawnReactionBurst("✦");
                showToast("TeleFree Premium активирован!");
                await renderShop();
              } catch (err) {
                showToast(err.message);
              }
            };
            box.appendChild(btn);
          }

          const statusLbl = document.createElement("div");
          statusLbl.className = "section-label";
          statusLbl.style.paddingLeft = "0";
          statusLbl.textContent = "Выбрать Премиум Эмодзи-статус";
          box.appendChild(statusLbl);

          const eRow = document.createElement("div");
          eRow.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;";
          for (const pe of cat.premium_emojis || []) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "btn-secondary";
            b.style.fontSize = "22px";
            b.innerHTML = renderPremiumEmojiHtml(pe.emoji);
            if (state.user.emoji_status === pe.emoji) b.style.borderColor = "var(--accent)";
            b.onclick = async () => {
              try {
                const res = await apiFetch("/api/economy/premium", { method: "POST", body: JSON.stringify({ emoji_status: pe.emoji }) });
                state.user = res.user;
                showToast(`Эмодзи-статус установлен: ${pe.emoji}`);
                await renderShop();
              } catch (err) {
                showToast(err.message);
              }
            };
            eRow.appendChild(b);
          }
          box.appendChild(eRow);

          const cLbl = document.createElement("div");
          cLbl.className = "section-label";
          cLbl.style.paddingLeft = "0";
          cLbl.textContent = "Цвет имени и баннера профиля";
          box.appendChild(cLbl);

          const cDots = document.createElement("div");
          cDots.className = "color-dots";
          for (const col of cat.profile_colors || []) {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.className = `color-dot${state.user.name_color === col ? " selected" : ""}`;
            dot.style.background = col;
            dot.onclick = async () => {
              try {
                const res = await apiFetch("/api/economy/premium", { method: "POST", body: JSON.stringify({ name_color: col }) });
                state.user = res.user;
                showToast("Цвет профиля обновлён!");
                await renderShop();
              } catch (err) {
                showToast(err.message);
              }
            };
            cDots.appendChild(dot);
          }
          box.appendChild(cDots);

          if ((cat.transactions || []).length) {
            const txLbl = document.createElement("div");
            txLbl.className = "section-label";
            txLbl.style.paddingLeft = "0";
            txLbl.textContent = "История Звёзд ⭐";
            box.appendChild(txLbl);
            const txBox = document.createElement("div");
            txBox.className = "tg-info-card";
            for (const tx of cat.transactions.slice(0, 8)) {
              const r = document.createElement("div");
              r.className = "tg-info-row";
              r.style.cssText = "display:flex;justify-content:space-between;gap:8px;align-items:center;";
              r.innerHTML = `<span style="font-size:12.5px;">${escapeHtml(tx.description)}</span>
                <strong style="font-size:13px;color:${tx.amount > 0 ? "#16a34a" : "var(--text)"};">${tx.amount > 0 ? `+${tx.amount}` : tx.amount} ⭐</strong>`;
              txBox.appendChild(r);
            }
            box.appendChild(txBox);
          }
          content.appendChild(box);
        }
      }

      await renderShop();
    });
  }

  // ---------- Appearance, Themes (Telegram-iOS) & Settings Sub-Screens ----------

  function makeIosSwitchRow(label, checked, onChange, sub = "") {
    const row = document.createElement("div");
    row.className = "tg-ios-row";
    row.style.cursor = "default";
    row.innerHTML = `
      <span class="tg-ios-row-label">${escapeHtml(label)}${sub ? `<br><span style="font-size:12px;color:var(--text-sec);font-weight:400;">${escapeHtml(sub)}</span>` : ""}</span>
      <label class="tg-ios-switch"><input type="checkbox"${checked ? " checked" : ""}><span class="tg-ios-switch-slider"></span></label>
    `;
    row.querySelector("input").onchange = (e) => onChange(e.target.checked);
    return row;
  }

  function recordCallHistory(entry) {
    try {
      const list = JSON.parse(localStorage.getItem("telefree_call_history") || "[]");
      list.unshift({ ...entry, at: new Date().toISOString() });
      localStorage.setItem("telefree_call_history", JSON.stringify(list.slice(0, 40)));
    } catch {}
  }

  function openCallsHistoryModal() {
    openModal("Недавние звонки", (body) => {
      let filter = "all";
      const seg = document.createElement("div");
      seg.className = "tg-news-seg";
      seg.style.margin = "0";
      seg.innerHTML = `
        <button type="button" class="active" data-cf="all">Все</button>
        <button type="button" data-cf="missed">Пропущенные</button>
      `;
      body.appendChild(seg);
      const wrap = document.createElement("div");
      wrap.className = "tg-ios-group";
      wrap.style.margin = "0";
      body.appendChild(wrap);

      const renderCalls = () => {
        wrap.innerHTML = "";
        let list = [];
        try { list = JSON.parse(localStorage.getItem("telefree_call_history") || "[]"); } catch {}
        if (filter === "missed") list = list.filter((c) => c.status === "missed");
        if (!list.length) {
          wrap.innerHTML = `<div class="hint" style="padding:18px;text-align:center;">${filter === "missed" ? "Пропущенных звонков нет." : "История звонков пуста. Позвоните контакту из чата!"}</div>`;
          return;
        }
        for (const c of list) {
          const r = document.createElement("button");
          r.type = "button";
          r.className = "tg-ios-row";
          const stTxt = c.status === "missed" ? "Пропущенный" : c.direction === "out" ? "Исходящий" : "Входящий";
          r.innerHTML = `
            <span class="tg-ios-ico" style="background:${c.status === "missed" ? "#ff3b30" : "#30d158"};">${tgIcon("calls", 17)}</span>
            <span class="tg-ios-row-label" style="${c.status === "missed" ? "color:#ff453a;" : ""}">${escapeHtml(c.peerName || "Абонент")}<br><span style="font-size:12px;color:var(--text-sec);">${c.video ? "Видеозвонок" : "Аудио"} · ${stTxt}</span></span>
            <span class="tg-ios-row-val">${c.at ? formatTime(c.at) : ""}</span>
          `;
          r.onclick = async () => { closeModal(); if (c.chatId) { await openChat(c.chatId); startCall(!!c.video); } };
          wrap.appendChild(r);
        }
      };
      seg.querySelectorAll("button").forEach((b) => {
        b.onclick = () => {
          filter = b.dataset.cf;
          seg.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
          renderCalls();
        };
      });
      renderCalls();
    });
  }

  function openProxyInspectorModal() {
    openModal("Прокси и соединение", async (body) => {
      const card = document.createElement("div");
      card.className = "tg-info-card";
      const t0 = performance.now();
      let pingStr = "...";
      try {
        await apiFetch("/api/health");
        pingStr = `${Math.max(1, Math.round(performance.now() - t0))} мс`;
      } catch { pingStr = "Ошибка"; }
      const wsState = state.ws && state.ws.readyState === WebSocket.OPEN ? "Подключён (Real-time)" : "Переподключение";
      card.innerHTML = `
        <div class="tg-info-row"><div class="tg-info-val">${location.protocol === "https:" ? "HTTPS / TLS 1.3 (Туннель)" : "Локальная сеть / HTTP"}</div><div class="tg-info-lbl">Протокол</div></div>
        <div class="tg-info-row"><div class="tg-info-val">${wsState}</div><div class="tg-info-lbl">WebSocket</div></div>
        <div class="tg-info-row"><div class="tg-info-val" style="color:#30d158;">${pingStr}</div><div class="tg-info-lbl">Задержка сервера</div></div>
        <div class="tg-info-row"><div class="tg-info-val">${escapeHtml(location.origin)}</div><div class="tg-info-lbl">Текущий узел</div></div>
      `;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn-primary";
      btn.textContent = "Проверить соединение ещё раз";
      btn.onclick = () => openProxyInspectorModal();
      body.append(card, btn);
    });
  }

  function openDevicesModal() {
    openModal("Устройства и сеансы", (body) => {
      const ua = navigator.userAgent;
      const dev = /iPhone|iPad/.test(ua) ? "TeleFree iOS Safari" : /Android/.test(ua) ? "TeleFree Android Web" : "TeleFree Desktop Web";
      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      grp.style.margin = "0";
      grp.innerHTML = `
        <div class="tg-ios-row" style="cursor:default;">
          <span class="tg-ios-ico" style="background:#30d158;">${tgIcon("devices", 18)}</span>
          <span class="tg-ios-row-label">${escapeHtml(dev)}<br><span style="font-size:12px;color:#30d158;">В сети · Текущее устройство (${escapeHtml(location.host)})</span></span>
        </div>
      `;
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = "Поддерживается одновременный вход с ПК и iPhone/Android по ссылке HTTPS-туннеля (Tuna / Cloudflare / Dev Tunnels).";
      const guideBtn = document.createElement("button");
      guideBtn.type = "button";
      guideBtn.className = "btn-secondary";
      guideBtn.textContent = "Инструкция установки на iPhone / Android";
      guideBtn.onclick = openInstallGuideModal;
      body.append(grp, hint, guideBtn);
    });
  }

  function openFoldersSettingsModal() {
    openModal("Папки с чатами", (body) => {
      const prefs = getPrefs();
      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      grp.style.margin = "0";
      for (const f of prefs.folders || []) {
        const row = makeIosSwitchRow(f.name, f.enabled, (val) => {
          if (f.locked) { showToast("Вкладка «Все чаты» всегда включена"); openFoldersSettingsModal(); return; }
          f.enabled = val;
          savePrefs({ folders: prefs.folders });
          showToast(`${f.name}: ${val ? "показана" : "скрыта"}`);
        }, f.locked ? "Основная папка" : "Отображать в верхней панели");
        grp.appendChild(row);
      }
      body.appendChild(grp);
    });
  }

  function openNotificationsSettingsModal() {
    openModal("Уведомления и звуки", (body) => {
      const p = getPrefs();
      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      grp.style.margin = "0";
      grp.append(
        makeIosSwitchRow("Личные чаты", p.notifPrivate, (v) => savePrefs({ notifPrivate: v }), "Показывать уведомления от собеседников"),
        makeIosSwitchRow("Группы", p.notifGroups, (v) => savePrefs({ notifGroups: v }), "Уведомления в групповых чатах"),
        makeIosSwitchRow("Каналы", p.notifChannels, (v) => savePrefs({ notifChannels: v }), "Новые публикации в каналах"),
        makeIosSwitchRow("Звук в приложении", p.notifSound, (v) => savePrefs({ notifSound: v }), "Звуковые сигналы входящих сообщений"),
        makeIosSwitchRow("Вибрация (Haptic)", p.notifVibrate, (v) => savePrefs({ notifVibrate: v }), "Тактильный отклик при свайпе и реакциях"),
      );
      body.appendChild(grp);
    });
  }

  function showPasscodeLockScreen(requiredPin, onUnlock) {
    const ov = document.createElement("div");
    ov.className = "tg-lock-overlay";
    let entered = "";
    ov.innerHTML = `
      <div style="font-size:34px;">${tgIcon("lock", 34)}</div>
      <div style="font-size:19px;font-weight:700;">Введите код-пароль TeleFree</div>
      <div class="tg-pin-dots">${[0, 1, 2, 3].map(() => `<span class="tg-pin-dot"></span>`).join("")}</div>
      <div id="pin-err" style="font-size:13px;color:#ff453a;min-height:18px;"></div>
      <div class="tg-pin-pad">
        ${["1","2","3","4","5","6","7","8","9","","0","⌫"].map((k) => k ? `<button type="button" class="tg-pin-key" data-k="${k}">${k}</button>` : `<div></div>`).join("")}
      </div>
    `;
    const dots = ov.querySelectorAll(".tg-pin-dot");
    const errEl = ov.querySelector("#pin-err");
    ov.querySelectorAll(".tg-pin-key").forEach((btn) => {
      btn.onclick = () => {
        const k = btn.dataset.k;
        if (k === "⌫") entered = entered.slice(0, -1);
        else if (entered.length < 4) entered += k;
        dots.forEach((d, idx) => d.classList.toggle("filled", idx < entered.length));
        errEl.textContent = "";
        if (entered.length === 4) {
          if (entered === requiredPin) {
            ov.remove();
            if (onUnlock) onUnlock();
          } else {
            entered = "";
            dots.forEach((d) => d.classList.remove("filled"));
            errEl.textContent = "Неверный код-пароль";
            if (navigator.vibrate) try { navigator.vibrate([40, 30, 40]); } catch {}
          }
        }
      };
    });
    document.body.appendChild(ov);
  }

  function openPrivacySettingsModal() {
    openModal("Конфиденциальность", (body) => {
      const p = getPrefs();
      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      grp.style.margin = "0";
      const opts = ["Все", "Контакты", "Никто"];
      const addCycleRow = (label, key) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tg-ios-row";
        btn.innerHTML = `<span class="tg-ios-row-label">${escapeHtml(label)}</span><span class="tg-ios-row-val">${escapeHtml(p[key])}</span><span class="tg-ios-chevron">›</span>`;
        btn.onclick = () => {
          const nxt = opts[(opts.indexOf(p[key]) + 1) % opts.length];
          savePrefs({ [key]: nxt });
          openPrivacySettingsModal();
        };
        grp.appendChild(btn);
      };
      addCycleRow("Номер телефона", "privacyPhone");
      addCycleRow("Время захода", "privacyLastSeen");
      addCycleRow("Кто может звонить", "privacyCalls");

      const pinRow = document.createElement("button");
      pinRow.type = "button";
      pinRow.className = "tg-ios-row";
      pinRow.innerHTML = `<span class="tg-ios-row-label">Код-пароль (блокировка экрана)</span><span class="tg-ios-row-val">${p.passcode ? "Вкл (4 цифры)" : "Выкл"}</span><span class="tg-ios-chevron">›</span>`;
      pinRow.onclick = () => {
        if (p.passcode) {
          savePrefs({ passcode: "" });
          showToast("Код-пароль отключён");
          openPrivacySettingsModal();
        } else {
          const pin = prompt("Введите новый 4-значный код-пароль (например, 1234):");
          if (pin && /^\d{4}$/.test(pin.trim())) {
            savePrefs({ passcode: pin.trim() });
            showToast("Код-пароль установлен!");
            openPrivacySettingsModal();
          } else if (pin !== null) {
            showToast("Нужно ровно 4 цифры");
          }
        }
      };
      grp.appendChild(pinRow);
      body.appendChild(grp);
      if (p.passcode) {
        const lockNow = document.createElement("button");
        lockNow.type = "button";
        lockNow.className = "btn-secondary";
        lockNow.textContent = "🔒 Заблокировать TeleFree сейчас";
        lockNow.onclick = () => { closeModal(); showPasscodeLockScreen(p.passcode); };
        body.appendChild(lockNow);
      }
    });
  }

  function openStorageSettingsModal() {
    openModal("Данные и память", async (body) => {
      let cacheKeys = [];
      try { if ("caches" in window) cacheKeys = await caches.keys(); } catch {}
      let lsBytes = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        lsBytes += (k.length + (localStorage.getItem(k) || "").length) * 2;
      }
      const card = document.createElement("div");
      card.className = "tg-info-card";
      card.innerHTML = `
        <div class="tg-info-row"><div class="tg-info-val">${cacheKeys.length ? escapeHtml(cacheKeys.join(", ")) : "Не кэшировано"}</div><div class="tg-info-lbl">Service Worker кэш (PWA оболочка)</div></div>
        <div class="tg-info-row"><div class="tg-info-val">${(lsBytes / 1024).toFixed(1)} КБ</div><div class="tg-info-lbl">Локальные настройки и история</div></div>
        <div class="tg-info-row"><div class="tg-info-val">Автоматическая (WebP + GZip)</div><div class="tg-info-lbl">Сжатие медиа и статики</div></div>
      `;
      const clr = document.createElement("button");
      clr.type = "button";
      clr.className = "btn-primary";
      clr.textContent = "Очистить кэш PWA";
      clr.onclick = async () => {
        try {
          if ("caches" in window) {
            const ks = await caches.keys();
            await Promise.all(ks.map((k) => caches.delete(k)));
          }
          showToast("Кэш очищен! При следующем обновлении загрузятся свежие файлы.");
          openStorageSettingsModal();
        } catch { showToast("Не удалось очистить кэш"); }
      };
      body.append(card, clr);
    });
  }

  function openLanguageModal() {
    openModal("Язык / Language", (body) => {
      const p = getPrefs();
      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      grp.style.margin = "0";
      for (const [name, sub] of [["Русский", "Russian (Полный интерфейс)"], ["English", "Английский (в разработке)"]]) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tg-ios-row";
        btn.innerHTML = `<span class="tg-ios-row-label">${escapeHtml(name)}<br><span style="font-size:12px;color:var(--text-sec);">${escapeHtml(sub)}</span></span><span class="tg-ios-row-val">${p.language === name ? "✓" : ""}</span>`;
        btn.onclick = () => {
          savePrefs({ language: name });
          showToast(`Язык: ${name}`);
          openLanguageModal();
        };
        grp.appendChild(btn);
      }
      body.appendChild(grp);
    });
  }

  function openAppearanceModal() {
    openModal("Оформление (Telegram iOS)", (body) => {
      const prefs = getPrefs();
      const themeWrap = document.createElement("div");
      themeWrap.innerHTML = `<div class="section-label" style="padding-left:0;">Тема из Telegram-iOS</div>`;
      const tBtns = document.createElement("div");
      tBtns.style.cssText = "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;";
      const themeOpts = [
        ["light", "☀️ Светлая"],
        ["night-blue", "🌌 Синяя"],
        ["dark", "🖤 OLED"],
      ];
      for (const [id, lbl] of themeOpts) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = state.theme === id ? "btn-primary" : "btn-secondary";
        b.style.cssText = "padding:9px 6px;font-size:13px;";
        b.textContent = lbl;
        b.onclick = () => { applyTheme(id); openAppearanceModal(); };
        tBtns.appendChild(b);
      }
      themeWrap.appendChild(tBtns);
      body.appendChild(themeWrap);

      const szCard = document.createElement("div");
      szCard.className = "tg-info-card";
      szCard.innerHTML = `
        <div class="tg-info-row">
          <div style="display:flex;justify-content:space-between;font-size:13.5px;font-weight:600;"><span>Размер текста</span><span id="ap-fs-val">${prefs.fontSize} px</span></div>
          <input id="ap-fs" type="range" min="13" max="19" step="1" value="${prefs.fontSize}" style="width:100%;accent-color:var(--accent);margin-top:6px;">
        </div>
        <div class="tg-info-row">
          <div style="display:flex;justify-content:space-between;font-size:13.5px;font-weight:600;"><span>Углы сообщений</span><span id="ap-br-val">${prefs.bubbleRadius} px</span></div>
          <input id="ap-br" type="range" min="8" max="20" step="1" value="${prefs.bubbleRadius}" style="width:100%;accent-color:var(--accent);margin-top:6px;">
        </div>
      `;
      szCard.querySelector("#ap-fs").oninput = (e) => {
        szCard.querySelector("#ap-fs-val").textContent = `${e.target.value} px`;
        savePrefs({ fontSize: parseInt(e.target.value, 10) });
      };
      szCard.querySelector("#ap-br").oninput = (e) => {
        szCard.querySelector("#ap-br-val").textContent = `${e.target.value} px`;
        savePrefs({ bubbleRadius: parseInt(e.target.value, 10) });
      };
      body.appendChild(szCard);

      const wpWrap = document.createElement("div");
      wpWrap.innerHTML = `<div class="section-label" style="padding-left:0;">Фон чатов</div>`;
      const wpList = document.createElement("div");
      wpList.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      for (const wp of WALLPAPERS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn-secondary";
        b.style.textAlign = "left";
        b.textContent = `${state.wallpaper === wp.id ? "✅ " : ""}${wp.name}`;
        b.onclick = () => {
          applyWallpaper(wp.id);
          openAppearanceModal();
        };
        wpList.appendChild(b);
      }
      wpWrap.appendChild(wpList);
      body.appendChild(wpWrap);

      const animWrap = document.createElement("div");
      animWrap.innerHTML = `<div class="section-label" style="padding-left:0;">Анимации интерфейса и эмодзи</div>`;
      const animBtn = document.createElement("button");
      animBtn.type = "button";
      animBtn.className = "btn-primary";
      animBtn.style.width = "100%";
      animBtn.textContent = state.animations === "on" ? "✨ Анимации: Включены (нажмите, чтобы выключить)" : "Анимации: Выключены (нажмите, чтобы включить)";
      animBtn.onclick = () => {
        applyAnimations(state.animations === "on" ? "off" : "on");
        openAppearanceModal();
      };
      animWrap.appendChild(animBtn);
      body.appendChild(animWrap);
    });
  }

  // ---------- Edit Profile, Create Group/Channel, Chat Info, Forward, Guide ----------

  function openProfileModal() {
    openModal("Изменить профиль", (body) => {
      const form = document.createElement("form");
      form.className = "auth-form";
      form.innerHTML = `
        <div style="display:flex;align-items:center;gap:14px;">
          <div id="prof-av" class="avatar avatar-lg"></div>
          <div>
            <input id="prof-av-file" type="file" accept="image/*" class="hidden">
            <button type="button" id="prof-av-btn" class="btn-secondary">Загрузить фото</button>
          </div>
        </div>
        <div class="field-group">
          <label>Имя</label>
          <input id="prof-name" type="text" required maxlength="80" value="${escapeHtml(state.user.display_name)}">
        </div>
        <div class="field-group">
          <label>Юзернейм</label>
          <input id="prof-user" type="text" required maxlength="32" value="${escapeHtml(state.user.username)}">
        </div>
        <div class="field-group">
          <label>Номер (виртуальный / отображаемый)</label>
          <input id="prof-phone" type="text" maxlength="32" placeholder="Например: +7 900 000 0000" value="${escapeHtml(state.user.phone_number || "")}">
          <small class="hint">Для номеров +888 используйте Маркет NFT.</small>
        </div>
        <div class="field-group">
          <label>О себе</label>
          <textarea id="prof-bio" rows="2" maxlength="300">${escapeHtml(state.user.bio || "")}</textarea>
        </div>
        <div class="field-group">
          <label>Адрес сервера (для смены хоста)</label>
          <input id="prof-server" type="url" placeholder="https://your-host.trycloudflare.com" value="${escapeHtml(state.serverUrl)}">
        </div>
        <button type="submit" class="btn-primary">Сохранить</button>
      `;
      body.appendChild(form);

      let newAvatarId = undefined;
      const avEl = form.querySelector("#prof-av");
      renderAvatar(avEl, {
        title: state.user.display_name,
        avatarUrl: state.user.avatar_url,
        accentColor: state.user.name_color || state.user.accent_color,
      });

      form.querySelector("#prof-av-btn").onclick = () => form.querySelector("#prof-av-file").click();
      form.querySelector("#prof-av-file").onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const uploaded = await uploadFile(f);
          newAvatarId = uploaded.media_id;
          renderAvatar(avEl, { title: state.user.display_name, avatarUrl: uploaded.url });
          showToast("Фото загружено, нажмите «Сохранить»");
        } catch (err) {
          showToast(err.message);
        }
      };

      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          const serverInput = form.querySelector("#prof-server").value.trim().replace(/\/+$/, "");
          if (serverInput !== state.serverUrl) {
            state.serverUrl = serverInput;
            if (serverInput) localStorage.setItem("telefree_server_url", serverInput);
            else localStorage.removeItem("telefree_server_url");
          }
          const payload = {
            display_name: form.querySelector("#prof-name").value.trim(),
            username: form.querySelector("#prof-user").value.trim(),
            phone_number: form.querySelector("#prof-phone").value.trim(),
            bio: form.querySelector("#prof-bio").value.trim(),
          };
          if (newAvatarId !== undefined) payload.avatar_media_id = newAvatarId;
          const res = await apiFetch("/api/users/me", { method: "PATCH", body: JSON.stringify(payload) });
          state.user = res.user;
          renderDrawerProfile();
          closeModal();
          showToast("Профиль обновлён");
        } catch (err) {
          showToast(err.message);
        }
      };
    });
  }

  function openCreateCommunityModal(kind) {
    const isChannel = kind === "channel";
    openModal(isChannel ? "Создать канал" : "Создать группу", async (body) => {
      const form = document.createElement("form");
      form.className = "auth-form";
      form.innerHTML = `
        <div class="field-group">
          <label>Название</label>
          <input id="new-chat-title" type="text" required maxlength="120" placeholder="${isChannel ? "Мой канал" : "Друзья"}">
        </div>
        <div class="field-group">
          <label>Публичная ссылка (@username, необязательно)</label>
          <input id="new-chat-handle" type="text" maxlength="32" placeholder="my_chat_link">
        </div>
        <div class="field-group">
          <label>Описание</label>
          <textarea id="new-chat-desc" rows="2" maxlength="500" placeholder="О чём этот ${isChannel ? "канал" : "чат"}"></textarea>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:14px;">
          <input id="new-chat-public" type="checkbox" ${isChannel ? "checked" : ""}>
          <span>Публичный (виден в глобальном поиске)</span>
        </label>
        <div id="pick-members-wrap"></div>
        <button type="submit" class="btn-primary">${isChannel ? "Создать канал" : "Создать группу"}</button>
      `;
      body.appendChild(form);

      const selectedIds = new Set();
      if (!isChannel) {
        try {
          const res = await apiFetch("/api/search?q=");
          const pickWrap = form.querySelector("#pick-members-wrap");
          if (res.users && res.users.length) {
            pickWrap.innerHTML = `<div class="section-label" style="padding-left:0;">Добавить участников</div>`;
            for (const u of res.users.slice(0, 15)) {
              const lbl = document.createElement("label");
              lbl.className = "member-row";
              const cb = document.createElement("input");
              cb.type = "checkbox";
              cb.onchange = () => (cb.checked ? selectedIds.add(u.id) : selectedIds.delete(u.id));
              lbl.append(cb);
              const txt = document.createElement("span");
              txt.textContent = `${u.display_name} (@${u.username})`;
              lbl.append(txt);
              pickWrap.appendChild(lbl);
            }
          }
        } catch {}
      }

      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const endpoint = isChannel ? "/api/chats/channel" : "/api/chats/group";
          const res = await apiFetch(endpoint, {
            method: "POST",
            body: JSON.stringify({
              title: form.querySelector("#new-chat-title").value.trim(),
              username: form.querySelector("#new-chat-handle").value.trim() || null,
              description: form.querySelector("#new-chat-desc").value.trim(),
              is_public: form.querySelector("#new-chat-public").checked,
              member_ids: Array.from(selectedIds),
            }),
          });
          closeModal();
          await refreshChats();
          await openChat(res.chat.id);
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  async function openRightSharedMediaSection(chat) {
    const body = $("right-info-body");
    if (!body || !chat) return;
    const msgs = state.messagesByChat.get(chat.id) || [];
    const media = msgs.filter((m) => m.type === "image" || m.type === "video");
    const vnotes = msgs.filter((m) => m.type === "video_note");
    const files = msgs.filter((m) => m.type === "file");

    const sec = document.createElement("div");
    sec.style.cssText = "display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--border);padding-top:10px;";
    sec.innerHTML = `
      <div class="td-right-tabs">
        <button type="button" class="td-right-tab active" data-rt="media">Медиа (${media.length})</button>
        <button type="button" class="td-right-tab" data-rt="vnotes">Кружки (${vnotes.length})</button>
        <button type="button" class="td-right-tab" data-rt="files">Файлы (${files.length})</button>
        <button type="button" class="td-right-tab" data-rt="voice">Аудио</button>
      </div>
      <div id="td-right-tab-content"></div>
    `;
    const box = sec.querySelector("#td-right-tab-content");
    const renderTab = (tab) => {
      box.innerHTML = "";
      if (tab === "media") {
        if (!media.length) { box.innerHTML = `<div class="hint" style="padding:10px 0;">Нет фото и видео в этом чате.</div>`; return; }
        const grid = document.createElement("div");
        grid.className = "td-media-grid-3";
        for (const m of [...media].reverse()) {
          const th = document.createElement("div");
          th.className = "td-media-thumb";
          if (m.type === "image") {
            th.innerHTML = `<img src="${escapeHtml(resolveMediaUrl(m.media_url))}" loading="lazy" alt="">`;
            th.onclick = () => openLightbox(resolveMediaUrl(m.media_url));
          } else {
            th.innerHTML = `<video src="${escapeHtml(resolveMediaUrl(m.media_url))}#t=0.001" preload="metadata" muted></video>`;
            th.onclick = () => { closeRightInfoPane(); scrollToMessage(m.id); };
          }
          grid.appendChild(th);
        }
        box.appendChild(grid);
      } else if (tab === "vnotes") {
        if (!vnotes.length) { box.innerHTML = `<div class="hint" style="padding:10px 0;">Нет кружков в этом чате.</div>`; return; }
        const grid = document.createElement("div");
        grid.className = "td-media-grid-3";
        for (const m of [...vnotes].reverse()) {
          const th = document.createElement("div");
          th.className = "td-media-thumb";
          th.style.borderRadius = "50%";
          th.innerHTML = `<video src="${escapeHtml(resolveMediaUrl(m.media_url))}#t=0.001" preload="metadata" muted></video>`;
          th.onclick = () => scrollToMessage(m.id);
          grid.appendChild(th);
        }
        box.appendChild(grid);
      } else if (tab === "files") {
        if (!files.length) { box.innerHTML = `<div class="hint" style="padding:10px 0;">Нет отправленных файлов.</div>`; return; }
        for (const f of [...files].reverse()) {
          const a = document.createElement("a");
          a.className = "msg-file-card";
          a.href = resolveMediaUrl(f.media_url);
          a.download = f.media_name || "file";
          a.target = "_blank";
          a.innerHTML = `<div class="msg-file-icon" style="width:32px;height:32px;font-size:14px;">📄</div>
            <div class="msg-file-meta"><div class="msg-file-name">${escapeHtml(f.media_name || "Файл")}</div><div class="msg-file-size">${formatBytes(f.media_size)}</div></div>`;
          box.appendChild(a);
        }
      } else {
        const voices = msgs.filter((m) => m.type === "voice");
        if (!voices.length) { box.innerHTML = `<div class="hint" style="padding:10px 0;">Нет голосовых сообщений.</div>`; return; }
        for (const v of [...voices].reverse()) {
          const r = document.createElement("div");
          r.className = "tg-tx-row";
          r.innerHTML = `<span>🎤 Голосовое (${formatDuration(v.media_duration)})</span><span style="font-size:12px;color:var(--text-sec);">${formatTime(v.created_at)}</span>`;
          r.onclick = () => scrollToMessage(v.id);
          box.appendChild(r);
        }
      }
    };
    sec.querySelectorAll(".td-right-tab").forEach((b) => {
      b.onclick = () => {
        sec.querySelectorAll(".td-right-tab").forEach((x) => x.classList.toggle("active", x === b));
        renderTab(b.dataset.rt);
      };
    });
    renderTab("media");
    body.appendChild(sec);
  }

  function openContactsDirectoryModal() {
    openModal("Контакты", async (body) => {
      const inp = document.createElement("input");
      inp.type = "search";
      inp.placeholder = "🔍 Поиск людей и каналов...";
      inp.style.cssText = "padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg-secondary);color:var(--text);";
      const list = document.createElement("div");
      list.style.cssText = "display:flex;flex-direction:column;gap:4px;";
      body.append(inp, list);
      const load = async (q = "") => {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        list.innerHTML = "";
        for (const u of res.users || []) {
          const r = document.createElement("div");
          r.className = "chat-item";
          const av = document.createElement("div");
          av.className = "avatar";
          renderAvatar(av, { title: u.display_name, avatarUrl: u.avatar_url, accentColor: u.name_color || u.accent_color, isOnline: u.is_online });
          const main = document.createElement("div");
          main.className = "chat-item-main";
          main.innerHTML = `<div class="chat-item-title">${escapeHtml(u.display_name)}${renderBadgesHtml(u)}</div><div class="chat-item-preview">@${escapeHtml(u.username)} · ${u.is_online ? "в сети" : formatLastSeen(u.last_seen_at)}</div>`;
          r.append(av, main);
          r.onclick = () => { closeModal(); startDirectWithUser(u.id); };
          list.appendChild(r);
        }
      };
      inp.oninput = () => load(inp.value.trim());
      await load("");
    });
  }

  function openDesktopSettingsModal() {
    if (!state.user) return;
    openModal("Настройки Telegram Desktop", (body) => {
      const prefs = getPrefs();
      const iconHtml = (n, s = 17) => (typeof tgIcon === "function" ? tgIcon(n, s) : "");

      const card = document.createElement("div");
      card.className = "tg-info-card";
      card.style.cssText = "display:flex;flex-direction:row;align-items:center;gap:14px;padding:14px;";
      const av = document.createElement("div");
      av.className = "avatar avatar-lg";
      renderAvatar(av, { title: state.user.display_name, avatarUrl: state.user.avatar_url, accentColor: state.user.name_color || state.user.accent_color, isOnline: true });
      const info = document.createElement("div");
      info.style.cssText = "flex:1;min-width:0;";
      info.innerHTML = `
        <div style="font-size:17px;font-weight:700;">${escapeHtml(state.user.display_name)}${renderBadgesHtml(state.user)}</div>
        <div style="font-size:13px;color:var(--text-sec);">${state.user.phone_number ? escapeHtml(state.user.phone_number) + " · " : ""}@${escapeHtml(state.user.username)}</div>
      `;
      const edBtn = document.createElement("button");
      edBtn.type = "button";
      edBtn.className = "btn-secondary";
      edBtn.textContent = "Изм.";
      edBtn.onclick = openProfileModal;
      card.append(av, info, edBtn);
      body.appendChild(card);

      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      grp.style.margin = "0";
      const themeLabel = state.theme === "dark" ? "Ночная" : state.theme === "night-blue" ? "Синяя" : "Светлая";
      const rows = [
        { ico: "profile", color: "#5e5ce6", label: "Мой профиль (Profile v2)", fn: () => openUserProfileModal(state.user.id) },
        { ico: "notifications", color: "#ff3b30", label: "Уведомления и звуки", fn: openNotificationsSettingsModal },
        { ico: "privacy", color: "#8e8e93", label: "Конфиденциальность и безопасность", val: prefs.passcode ? "Код" : "", fn: openPrivacySettingsModal },
        { ico: "appearance", color: "#0a84ff", label: "Настройки чатов и темы (tdesktop)", val: themeLabel, fn: openAppearanceModal },
        { ico: "folders", color: "#5ac8fa", label: "Папки с чатами", fn: openFoldersSettingsModal },
        { ico: "calls", color: "#30d158", label: "Недавние звонки", fn: openCallsHistoryModal },
        { ico: "storage", color: "#34c759", label: "Продвинутые настройки / Кэш", val: "WebP", fn: openStorageSettingsModal },
        { ico: "proxy", color: "#32ade6", label: "Настройки соединения и прокси", fn: openProxyInspectorModal },
        { ico: "stars", color: "#ff9f0a", label: "Звёзды и Маркет 125 NFT", val: `${Number(state.user.stars_balance ?? 0).toLocaleString("ru-RU")} ⭐`, fn: () => openShopModal("stars") },
        { ico: "language", color: "#af52de", label: "Язык", val: prefs.language || "Русский", fn: openLanguageModal },
        { ico: "devices", color: "#ff9f0a", label: "Окно Windows / Устройства", fn: openDevicesModal },
      ];
      for (const r of rows) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tg-ios-row";
        b.innerHTML = `<span class="tg-ios-ico" style="background:${r.color};">${iconHtml(r.ico, 17)}</span><span class="tg-ios-row-label">${escapeHtml(r.label)}</span>${r.val ? `<span class="tg-ios-row-val">${escapeHtml(r.val)}</span>` : ""}<span class="tg-ios-chevron">›</span>`;
        b.onclick = r.fn;
        grp.appendChild(b);
      }
      body.appendChild(grp);
    });
  }

  async function openChatInfoModal() {
    const chat = getActiveChat();
    if (!chat) return;
    const isDesktop = window.innerWidth > 768;

    if (chat.type === "direct" && chat.other_user) {
      if (isDesktop) {
        openRightInfoPane("Профиль", async (body) => {
          await renderUserProfileInto(body, chat.other_user.id);
          await openRightSharedMediaSection(chat);
        });
      } else {
        await openUserProfileModal(chat.other_user.id);
      }
      return;
    }
    if (chat.type === "saved") {
      if (isDesktop) {
        openRightInfoPane("Профиль", async (body) => {
          await renderUserProfileInto(body, state.user.id);
          await openRightSharedMediaSection(chat);
        });
      } else {
        await openUserProfileModal(state.user.id);
      }
      return;
    }

    const renderGroupOrChannel = async (body) => {
      const head = document.createElement("div");
      head.style.cssText = "display:flex;align-items:center;gap:12px;";
      const av = document.createElement("div");
      av.className = "avatar avatar-lg";
      renderAvatar(av, { title: chat.title, avatarUrl: chat.avatar_url, accentColor: chat.accent_color, type: chat.type });
      const meta = document.createElement("div");
      meta.innerHTML = `<div style="font-size:17px;font-weight:700;">${escapeHtml(chat.title)}</div>
        <div style="font-size:13px;color:var(--text-sec);">${chat.username ? "@" + escapeHtml(chat.username) : chat.type}</div>`;
      head.append(av, meta);
      body.appendChild(head);

      if (chat.description) {
        const desc = document.createElement("div");
        desc.style.cssText = "font-size:14px;color:var(--text-sec);";
        desc.textContent = chat.description;
        body.appendChild(desc);
      }

      const actions = document.createElement("div");
      actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;";
      const pinBtn = document.createElement("button");
      pinBtn.type = "button";
      pinBtn.className = "btn-secondary";
      pinBtn.textContent = chat.pinned ? "Открепить чат" : "📌 Закрепить чат";
      pinBtn.onclick = async () => {
        await apiFetch(`/api/chats/${chat.id}/settings`, { method: "PATCH", body: JSON.stringify({ pinned: !chat.pinned }) });
        await refreshChats();
        closeModal();
        closeRightInfoPane();
      };
      const muteBtn = document.createElement("button");
      muteBtn.type = "button";
      muteBtn.className = "btn-secondary";
      muteBtn.textContent = chat.muted ? "🔔 Вкл. звук" : "🔕 Без звука";
      muteBtn.onclick = async () => {
        await apiFetch(`/api/chats/${chat.id}/settings`, { method: "PATCH", body: JSON.stringify({ muted: !chat.muted }) });
        await refreshChats();
        closeModal();
        closeRightInfoPane();
      };
      const leaveBtn = document.createElement("button");
      leaveBtn.type = "button";
      leaveBtn.className = "btn-danger";
      leaveBtn.textContent = "Покинуть";
      leaveBtn.onclick = async () => {
        await apiFetch(`/api/chats/${chat.id}/leave`, { method: "POST" });
        closeModal();
        closeRightInfoPane();
        closeActiveChat();
        await refreshChats();
      };
      actions.append(pinBtn, muteBtn, leaveBtn);
      body.appendChild(actions);

      const membersWrap = document.createElement("div");
      membersWrap.innerHTML = `<div class="section-label" style="padding-left:0;">Участники (${chat.member_count})</div>`;
      body.appendChild(membersWrap);
      try {
        const mRes = await apiFetch(`/api/chats/${chat.id}/members`);
        for (const m of mRes.members || []) {
          const row = document.createElement("div");
          row.className = "member-row";
          row.onclick = () => openUserProfileModal(m.id);
          const mav = document.createElement("div");
          mav.className = "avatar avatar-sm";
          renderAvatar(mav, { title: m.display_name, avatarUrl: m.avatar_url, accentColor: m.name_color || m.accent_color, isOnline: m.is_online });
          const minfo = document.createElement("div");
          minfo.className = "member-row-info";
          minfo.innerHTML = `<div class="member-row-name">${escapeHtml(m.display_name)}${renderBadgesHtml(m)}</div>
            <div class="member-row-sub">@${escapeHtml(m.username)}</div>`;
          const role = document.createElement("span");
          role.className = "role-chip";
          role.textContent = m.role;
          row.append(mav, minfo, role);
          membersWrap.appendChild(row);
        }
      } catch {}
    };

    if (isDesktop) {
      openRightInfoPane("Информация", async (body) => {
        await renderGroupOrChannel(body);
        await openRightSharedMediaSection(chat);
      });
    } else {
      openModal("Информация", renderGroupOrChannel);
    }
  }

  function openForwardModal(msg) {
    openModal("Переслать сообщение", (body) => {
      for (const c of state.chats) {
        const row = document.createElement("div");
        row.className = "chat-item";
        row.onclick = async () => {
          try {
            await apiFetch(`/api/chats/${c.id}/messages`, {
              method: "POST",
              body: JSON.stringify({ forward_from_message_id: msg.id }),
            });
            closeModal();
            await openChat(c.id);
            showToast(`Переслано в «${c.title}»`);
          } catch (err) {
            showToast(err.message);
          }
        };
        const av = document.createElement("div");
        av.className = "avatar avatar-sm";
        renderAvatar(av, { title: c.title, avatarUrl: c.avatar_url, accentColor: c.accent_color, type: c.type });
        const title = document.createElement("div");
        title.className = "chat-item-title";
        title.textContent = c.title;
        row.append(av, title);
        body.appendChild(row);
      }
    });
  }

  function openInstallGuideModal() {
    openModal("Установка на телефон (0 ₽)", (body) => {
      body.innerHTML = `
        <div style="font-size:14px;line-height:1.5;">
          <p><strong>1. На iPhone (без App Store и без сброса через 7 дней):</strong><br>
          Откройте HTTPS-ссылку вашего сервера (например, от <code>start_public_tunnel.bat</code>) в <b>Safari</b> → <b>«Поделиться»</b> → <b>«На экран „Домой“»</b>.</p>
          <p><strong>2. На Android (PWA или APK):</strong><br>
          Откройте сайт в <b>Chrome</b> → <b>«Установить приложение»</b>, либо скачайте <code>.apk</code> из GitHub Actions.</p>
          <p><strong>3. Нативный .ipa для iPhone с Windows:</strong><br>
          Скачайте <code>TeleFree-iOS-unsigned.ipa</code> из GitHub Actions и установите через <b>Sideloadly</b> или <b>AltStore</b>.</p>
        </div>
      `;
    });
  }

  function openLightbox(src) {
    $("lightbox-img").src = src;
    $("lightbox").classList.remove("hidden");
  }

  // ---------- WebRTC Audio / Video Calls ----------

  async function startCall(video) {
    const chat = getActiveChat();
    if (!chat || chat.type !== "direct" || !chat.other_user) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast("Звонки доступны по HTTPS или на localhost.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video });
      const pc = createPeerConnection(chat.id, chat.other_user.id);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      state.call = { chatId: chat.id, peer: chat.other_user, video, direction: "out", status: "outgoing", pc, localStream: stream, pendingIce: [], muted: false, camOff: !video };
      showCallOverlay(chat.other_user, "Вызов...", false, video, stream);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      state.ws.send(JSON.stringify({ type: "call:offer", chat_id: chat.id, target_user_id: chat.other_user.id, video, sdp: offer }));
    } catch {
      showToast("Нет доступа к микрофону или камере.");
    }
  }

  function createPeerConnection(chatId, targetUserId) {
    const pc = new RTCPeerConnection({ iceServers: state.config.ice_servers || [] });
    pc.onicecandidate = (e) => {
      if (e.candidate && state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: "call:ice", chat_id: chatId, target_user_id: targetUserId, candidate: e.candidate }));
      }
    };
    pc.ontrack = (e) => {
      const rv = $("remote-video");
      rv.srcObject = e.streams[0];
      if (state.call && state.call.video) rv.classList.remove("hidden");
      $("call-status").textContent = "Соединено";
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") $("call-status").textContent = "Разговор идёт";
      else if (["failed", "disconnected", "closed"].includes(pc.connectionState)) endCall(false);
    };
    return pc;
  }

  function showCallOverlay(peer, statusText, incoming, video, localStream) {
    renderAvatar($("call-avatar"), { title: peer.display_name, avatarUrl: peer.avatar_url, accentColor: peer.accent_color });
    $("call-peer-name").textContent = peer.display_name;
    $("call-status").textContent = statusText;
    $("btn-call-accept").classList.toggle("hidden", !incoming);
    $("btn-call-mute").classList.toggle("hidden", incoming);
    $("btn-call-cam").classList.toggle("hidden", incoming || !video);

    const lv = $("local-video");
    if (localStream && video) { lv.srcObject = localStream; lv.classList.remove("hidden"); }
    else lv.classList.add("hidden");
    $("remote-video").classList.add("hidden");
    $("call-overlay").classList.remove("hidden");
  }

  async function handleCallSignal(ev) {
    if (ev.type === "call:offer") {
      if (state.call) {
        state.ws.send(JSON.stringify({ type: "call:reject", chat_id: ev.chat_id, target_user_id: ev.from_user_id }));
        return;
      }
      const peer = ev.from_user || { id: ev.from_user_id, display_name: "Абонент" };
      state.call = { chatId: ev.chat_id, peer, video: Boolean(ev.video), direction: "in", status: "missed", incomingOffer: ev.sdp, pendingIce: [], pc: null, localStream: null, muted: false, camOff: !ev.video };
      showCallOverlay(peer, ev.video ? "Входящий видеозвонок..." : "Входящий аудиозвонок...", true, ev.video, null);
      return;
    }

    if (!state.call || ev.from_user_id !== state.call.peer.id) return;
    if (ev.type === "call:answer" && state.call.pc) {
      state.call.status = "answered";
      await state.call.pc.setRemoteDescription(new RTCSessionDescription(ev.sdp));
      for (const c of state.call.pendingIce) await state.call.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      state.call.pendingIce = [];
    } else if (ev.type === "call:ice" && ev.candidate) {
      if (state.call.pc && state.call.pc.remoteDescription) await state.call.pc.addIceCandidate(new RTCIceCandidate(ev.candidate)).catch(() => {});
      else state.call.pendingIce.push(ev.candidate);
    } else if (ev.type === "call:hangup" || ev.type === "call:reject") {
      showToast(ev.type === "call:reject" ? "Звонок отклонён" : "Звонок завершён");
      endCall(false);
    }
  }

  async function acceptIncomingCall() {
    if (!state.call || !state.call.incomingOffer) return;
    const call = state.call;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: call.video });
      const pc = createPeerConnection(call.chatId, call.peer.id);
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      call.pc = pc;
      call.localStream = stream;

      await pc.setRemoteDescription(new RTCSessionDescription(call.incomingOffer));
      for (const c of call.pendingIce) await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      call.pendingIce = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      state.ws.send(JSON.stringify({ type: "call:answer", chat_id: call.chatId, target_user_id: call.peer.id, sdp: answer }));
      call.status = "answered";
      showCallOverlay(call.peer, "Соединение...", false, call.video, stream);
    } catch {
      showToast("Не удалось подключить микрофон/камеру.");
      endCall(true);
    }
  }

  function endCall(notifyPeer = true) {
    if (!state.call) return;
    const call = state.call;
    state.call = null;
    recordCallHistory({
      chatId: call.chatId,
      peerName: call.peer ? call.peer.display_name : "Абонент",
      video: !!call.video,
      direction: call.direction || "out",
      status: call.status || "outgoing",
    });
    if (notifyPeer && state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({
        type: call.incomingOffer && !call.pc ? "call:reject" : "call:hangup",
        chat_id: call.chatId,
        target_user_id: call.peer.id,
      }));
    }
    if (call.localStream) call.localStream.getTracks().forEach((t) => t.stop());
    if (call.pc) call.pc.close();
    $("remote-video").srcObject = null;
    $("local-video").srcObject = null;
    $("call-overlay").classList.add("hidden");
  }

  // ---------- Event Wiring & Boot ----------

  function setActiveFolder(folder) {
    state.activeFolder = folder;
    document.querySelectorAll(".folder-tab, .rail-folder[data-folder]").forEach((b) => {
      b.classList.toggle("active", b.dataset.folder === folder);
    });
    renderChatList();
  }

  async function switchMobileTab(tabName) {
    document.querySelectorAll(".mob-tab").forEach((b) => b.classList.toggle("active", b.dataset.mtab === tabName));
    if (tabName === "market") {
      openShopModal("gifts");
      return;
    }
    const isChats = tabName === "chats";
    const isContacts = tabName === "contacts";
    const isNews = tabName === "news";
    const isSettings = tabName === "settings";

    const titleEl = $("mobile-ios-title-text");
    if (titleEl) {
      titleEl.textContent = isContacts ? "Контакты" : isNews ? "Новости" : isSettings ? "Настройки" : "Чаты";
    }

    $("sidebar").classList.toggle("hide-mobile-header", isSettings);
    $("folder-tabs").classList.toggle("hidden", !isChats);
    $("stories-strip").classList.toggle("hidden", !isChats);
    $("chat-list").classList.toggle("hidden", !isChats);
    $("mobile-contacts-view").classList.toggle("hidden", !isContacts);
    $("mobile-news-view").classList.toggle("hidden", !isNews);
    $("mobile-settings-view").classList.toggle("hidden", !isSettings);

    if (isContacts) await renderMobileContacts();
    if (isNews) await renderMobileNews();
    if (isSettings) renderMobileSettings();
  }

  let activeNewsSeg = "foryou";
  let activeNewsTopic = "Все";

  async function renderMobileNews() {
    const box = $("mobile-news-view");
    box.innerHTML = "";

    const seg = document.createElement("div");
    seg.className = "tg-news-seg";
    seg.innerHTML = `
      <button type="button" class="${activeNewsSeg === "foryou" ? "active" : ""}" data-ns="foryou">Для Вас</button>
      <button type="button" class="${activeNewsSeg === "added" ? "active" : ""}" data-ns="added">Добавлены</button>
    `;
    seg.querySelectorAll("button").forEach((b) => {
      b.onclick = () => { activeNewsSeg = b.dataset.ns; renderMobileNews(); };
    });
    box.appendChild(seg);

    const promo = document.createElement("div");
    promo.className = "tg-news-card";
    promo.style.background = "linear-gradient(135deg, rgba(10,132,255,0.22), rgba(94,92,230,0.22))";
    promo.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;">
        <strong>💎 Маркет 125 NFT & Звёзды Telegram</strong>
        <span style="color:#0a84ff;font-weight:700;">Открыть ›</span>
      </div>
      <div style="font-size:12.5px;color:var(--text-sec);">Реальные цены floor в ₽ / TON / ★ на все 125 коллекций подарков и покупка без реальной оплаты.</div>
    `;
    promo.onclick = () => openShopModal("gifts");
    box.appendChild(promo);

    const lbl = document.createElement("div");
    lbl.className = "tg-ios-group-title";
    lbl.textContent = "Чем Вы интересуетесь?";
    box.appendChild(lbl);

    const topics = ["Все", "ИИ", "Крипто", "Биотех", "Игры", "Спорт", "Здоровье", "Психология", "Политика", "Вдохновение"];
    const chips = document.createElement("div");
    chips.className = "tg-topic-chips";
    for (const t of topics) {
      const ch = document.createElement("button");
      ch.type = "button";
      ch.className = `tg-topic-chip${activeNewsTopic === t ? " active" : ""}`;
      ch.textContent = t;
      ch.onclick = () => { activeNewsTopic = t; renderMobileNews(); };
      chips.appendChild(ch);
    }
    box.appendChild(chips);

    try {
      const res = await apiFetch("/api/search?q=");
      const channels = (res.public_chats || []);
      const joinedIds = new Set(state.chats.map((c) => c.id));
      const shown = activeNewsSeg === "added"
        ? state.chats.filter((c) => c.type === "channel" || c.type === "group")
        : channels;

      if (!shown.length) {
        const empty = document.createElement("div");
        empty.className = "hint";
        empty.style.padding = "18px";
        empty.textContent = activeNewsSeg === "added" ? "Вы ещё не добавили каналы в подписки." : "Публичные каналы появятся здесь.";
        box.appendChild(empty);
      }
      for (const c of shown) {
        const card = document.createElement("div");
        card.className = "tg-news-card";
        card.onclick = () => joinedIds.has(c.id) ? openChat(c.id) : joinOrOpenPublicChat(c.id);
        card.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:15px;">📢 ${escapeHtml(c.title)}</strong>
            <span style="font-size:12px;color:#0a84ff;font-weight:700;">${joinedIds.has(c.id) ? "Открыть" : "+ Подписаться"}</span>
          </div>
          <div style="font-size:12.5px;color:var(--text-sec);">${c.username ? "@" + escapeHtml(c.username) : "Канал TeleFree"} · ${escapeHtml(activeNewsTopic)}</div>
        `;
        box.appendChild(card);
      }
    } catch {}
  }

  async function renderMobileContacts() {
    const box = $("mobile-contacts-view");
    box.innerHTML = `<div class="hint" style="padding:16px;text-align:center;">Загрузка контактов...</div>`;
    try {
      const res = await apiFetch("/api/search?q=");
      box.innerHTML = `<div class="section-label">Люди в TeleFree</div>`;
      for (const u of res.users || []) {
        const row = document.createElement("div");
        row.className = "chat-item";
        row.onclick = () => startDirectWithUser(u.id);
        const av = document.createElement("div");
        av.className = "avatar";
        renderAvatar(av, { title: u.display_name, avatarUrl: u.avatar_url, accentColor: u.name_color || u.accent_color, isOnline: u.is_online });
        const main = document.createElement("div");
        main.className = "chat-item-main";
        main.innerHTML = `<div class="chat-item-title">${escapeHtml(u.display_name)}${renderBadgesHtml(u)}</div>
          <div class="chat-item-preview">@${escapeHtml(u.username)} · ${u.is_online ? "в сети" : formatLastSeen(u.last_seen_at)}</div>`;
        row.append(av, main);
        box.appendChild(row);
      }
      if ((res.public_chats || []).length) {
        const lbl = document.createElement("div");
        lbl.className = "section-label";
        lbl.textContent = "Публичные каналы и группы";
        box.appendChild(lbl);
        for (const c of res.public_chats) {
          const row = document.createElement("div");
          row.className = "chat-item";
          row.onclick = () => joinOrOpenPublicChat(c.id);
          const av = document.createElement("div");
          av.className = "avatar";
          renderAvatar(av, { title: c.title, avatarUrl: c.avatar_url, accentColor: c.accent_color });
          const main = document.createElement("div");
          main.className = "chat-item-main";
          main.innerHTML = `<div class="chat-item-title">${escapeHtml(c.title)}</div>
            <div class="chat-item-preview">${c.username ? "@" + escapeHtml(c.username) : c.type}</div>`;
          row.append(av, main);
          box.appendChild(row);
        }
      }
    } catch (err) {
      box.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderMobileSettings() {
    const box = $("mobile-settings-view");
    if (!state.user) return;
    box.innerHTML = "";

    const iconHtml = (name, size = 18) => (typeof tgIcon === "function" ? tgIcon(name, size) : "");
    const prefs = getPrefs();

    const topBar = document.createElement("div");
    topBar.className = "tg-ios-settings-topbar";
    topBar.innerHTML = `
      <button type="button" class="tg-ios-settings-qr-btn" id="mob-settings-qr" title="QR-код">${iconHtml("qr", 18)}</button>
      <div style="display:flex;gap:8px;align-items:center;">
        <button type="button" class="tg-ios-settings-pill-btn" id="mob-settings-search" title="Поиск">${iconHtml("search", 16)}</button>
        <button type="button" class="tg-ios-settings-pill-btn" id="mob-settings-edit">Изм.</button>
      </div>
    `;
    topBar.querySelector("#mob-settings-qr").onclick = () => openQrProfileModal(state.user);
    topBar.querySelector("#mob-settings-search").onclick = () => $("global-search-input").focus();
    topBar.querySelector("#mob-settings-edit").onclick = openProfileModal;
    box.appendChild(topBar);

    const head = document.createElement("div");
    head.className = "tg-ios-settings-head";
    const av = document.createElement("div");
    av.className = "avatar avatar-xl";
    renderAvatar(av, { title: state.user.display_name, avatarUrl: state.user.avatar_url, accentColor: state.user.name_color || state.user.accent_color, isOnline: true });
    av.style.cursor = "pointer";
    av.onclick = () => openUserProfileModal(state.user.id);

    const nm = document.createElement("div");
    nm.className = "tg-ios-settings-name";
    nm.innerHTML = `${escapeHtml(state.user.display_name)}${renderBadgesHtml(state.user)}`;
    const sub = document.createElement("div");
    sub.className = "tg-ios-settings-sub";
    sub.textContent = `${state.user.phone_number ? state.user.phone_number + " · " : ""}@${state.user.username}`;
    head.append(av, nm, sub);
    box.appendChild(head);

    const quickCard = document.createElement("div");
    quickCard.className = "tg-ios-quick-card";
    quickCard.innerHTML = `
      <button type="button" class="tg-ios-quick-row" id="mob-qk-status">${iconHtml("smile", 19)}<span>Сменить эмодзи-статус</span></button>
      <button type="button" class="tg-ios-quick-row" id="mob-qk-color">${iconHtml("appearance", 19)}<span>Изменить цвет профиля</span></button>
      <button type="button" class="tg-ios-quick-row" id="mob-qk-photo">${iconHtml("camera", 19)}<span>Изменить фотографию</span></button>
    `;
    quickCard.querySelector("#mob-qk-status").onclick = openProfileModal;
    quickCard.querySelector("#mob-qk-color").onclick = openProfileModal;
    quickCard.querySelector("#mob-qk-photo").onclick = openProfileModal;
    box.appendChild(quickCard);

    const addGroup = (title, rows) => {
      if (title) {
        const lbl = document.createElement("div");
        lbl.className = "tg-ios-group-title";
        lbl.textContent = title;
        box.appendChild(lbl);
      }
      const grp = document.createElement("div");
      grp.className = "tg-ios-group";
      for (const r of rows) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `tg-ios-row${r.danger ? " danger-center" : ""}`;
        if (r.danger) {
          btn.textContent = r.label;
        } else {
          btn.innerHTML = `
            <span class="tg-ios-ico" style="background:${r.color};">${iconHtml(r.ico, 17)}</span>
            <span class="tg-ios-row-label">${escapeHtml(r.label)}</span>
            ${r.val ? `<span class="tg-ios-row-val">${escapeHtml(r.val)}</span>` : ""}
            <span class="tg-ios-chevron">›</span>
          `;
        }
        btn.onclick = r.fn;
        grp.appendChild(btn);
      }
      box.appendChild(grp);
    };

    const themeLabel = state.theme === "dark" ? "OLED" : state.theme === "night-blue" ? "Ночная" : "Светлая";
    const enabledFolders = (prefs.folders || []).filter((x) => x.enabled).length;

    addGroup("", [
      { ico: "profile", color: "#5e5ce6", label: "Мой профиль", fn: () => openUserProfileModal(state.user.id) },
      { ico: "proxy", color: "#32ade6", label: "Прокси", val: "Встроен", fn: openProxyInspectorModal },
    ]);

    addGroup("", [
      { ico: "saved", color: "#0a84ff", label: "Избранное", fn: () => { const s = state.chats.find((c) => c.type === "saved"); if (s) openChat(s.id); } },
      { ico: "calls", color: "#30d158", label: "Недавние звонки", fn: openCallsHistoryModal },
      { ico: "contacts", color: "#007aff", label: "Контакты", fn: () => switchMobileTab("contacts") },
      { ico: "devices", color: "#ff9f0a", label: "Устройства", val: "1", fn: openDevicesModal },
      { ico: "folders", color: "#5ac8fa", label: "Папки с чатами", val: String(enabledFolders), fn: openFoldersSettingsModal },
    ]);

    addGroup("", [
      { ico: "notifications", color: "#ff3b30", label: "Уведомления и звуки", fn: openNotificationsSettingsModal },
      { ico: "privacy", color: "#8e8e93", label: "Конфиденциальность", val: prefs.passcode ? "Код" : "", fn: openPrivacySettingsModal },
      { ico: "storage", color: "#30d158", label: "Данные и память", val: "WebP", fn: openStorageSettingsModal },
      { ico: "appearance", color: "#0a84ff", label: "Оформление", val: themeLabel, fn: openAppearanceModal },
      { ico: "battery", color: "#ff9f0a", label: "Энергосбережение", val: state.animations === "off" ? "Вкл." : "Выкл.", fn: () => { applyAnimations(state.animations === "on" ? "off" : "on"); renderMobileSettings(); } },
      { ico: "language", color: "#af52de", label: "Язык", val: prefs.language || "Русский", fn: openLanguageModal },
    ]);

    addGroup("", [
      { ico: "premium", color: "#af52de", label: "Telegram Premium", val: state.user.is_premium ? "Активен" : "250 ⭐", fn: () => openShopModal("premium") },
      { ico: "stars", color: "#ff9f0a", label: "Мои звёзды", val: `${Number(state.user.stars_balance ?? 0).toLocaleString("ru-RU")}`, fn: () => openShopModal("stars") },
      { ico: "market", color: "#0ea5e9", label: "Маркет 125 NFT", val: "₽ / TON / ★", fn: () => openShopModal("gifts") },
      { ico: "numbers", color: "#5856d6", label: "Номера +888 и @ники", fn: () => openShopModal("numbers") },
      { ico: "gift", color: "#ff375f", label: "Отправить подарок", fn: () => openPickGiftRecipientModal(false) },
    ]);

    addGroup("", [
      { ico: "faq", color: "#ff9f0a", label: "Вопросы о TeleFree", fn: openInstallGuideModal },
      { ico: "features", color: "#f59e0b", label: "Возможности TeleFree", fn: () => openShopModal("gifts") },
      { ico: "debug", color: "#64748b", label: "Debug Settings (Profile v2)", val: state.profileV2 === "on" ? "Вкл" : "Выкл", fn: openDebugSettingsModal },
    ]);

    addGroup("", [
      { label: "Выйти из аккаунта", danger: true, fn: logout },
    ]);
  }

  function bindEvents() {
    $("tab-login").onclick = () => setAuthMode("login");
    $("tab-register").onclick = () => setAuthMode("register");
    $("auth-form").onsubmit = handleAuthSubmit;

    $("btn-menu").onclick = openDrawer;
    $("rail-btn-menu").onclick = openDrawer;
    $("rail-btn-market").onclick = () => openShopModal("gifts");
    $("rail-btn-stars").onclick = () => openShopModal("stars");
    let settingsTapCount = 0;
    let settingsTapReset = null;
    function handleSettingsDebugTap() {
      settingsTapCount += 1;
      clearTimeout(settingsTapReset);
      settingsTapReset = setTimeout(() => { settingsTapCount = 0; }, 3500);
      if (settingsTapCount >= 10) {
        settingsTapCount = 0;
        openDebugSettingsModal();
      }
    }

    $("rail-btn-settings").onclick = () => {
      openDesktopSettingsModal();
      handleSettingsDebugTap();
    };
    $("rail-avatar").onclick = () => { if (state.user) openUserProfileModal(state.user.id); };
    $("btn-close-right-info").onclick = closeRightInfoPane;

    $("drawer-backdrop").onclick = closeDrawer;
    $("btn-theme-toggle").onclick = () => {
      const next = state.theme === "dark" ? "night-blue" : state.theme === "night-blue" ? "light" : "dark";
      applyTheme(next);
      showToast(next === "dark" ? "Ночная (tdesktop / OLED)" : next === "night-blue" ? "Синяя тема" : "Светлая классика");
    };
    $("drawer-avatar").onclick = () => { closeDrawer(); if (state.user) openUserProfileModal(state.user.id); };
    $("drawer-stars-chip").onclick = () => { closeDrawer(); openShopModal("stars"); };
    $("btn-open-shop").onclick = () => openShopModal("gifts");

    $("menu-my-profile").onclick = () => { closeDrawer(); if (state.user) openUserProfileModal(state.user.id); };
    $("menu-contacts").onclick = () => { closeDrawer(); openContactsDirectoryModal(); };
    $("menu-calls").onclick = () => { closeDrawer(); openCallsHistoryModal(); };
    $("menu-saved").onclick = () => {
      closeDrawer();
      const saved = state.chats.find((c) => c.type === "saved");
      if (saved) openChat(saved.id);
    };
    $("menu-shop-nft").onclick = () => { closeDrawer(); openShopModal("gifts"); };
    $("menu-premium-stars").onclick = () => { closeDrawer(); openShopModal("stars"); };
    $("menu-desktop-settings").onclick = () => { closeDrawer(); openDesktopSettingsModal(); };
    $("menu-appearance").onclick = () => { closeDrawer(); openAppearanceModal(); };
    $("menu-new-group").onclick = () => { closeDrawer(); openCreateCommunityModal("group"); };
    $("menu-new-channel").onclick = () => { closeDrawer(); openCreateCommunityModal("channel"); };
    $("menu-profile").onclick = () => { closeDrawer(); openProfileModal(); };
    $("menu-install-guide").onclick = () => { closeDrawer(); openInstallGuideModal(); };
    $("menu-logout").onclick = logout;

    $("btn-new-chat").onclick = () => openCreateCommunityModal("group");

    document.querySelectorAll(".folder-tab, .rail-folder[data-folder]").forEach((btn) => {
      btn.onclick = () => setActiveFolder(btn.dataset.folder);
    });
    document.querySelectorAll(".mob-tab").forEach((btn) => {
      btn.onclick = () => {
        switchMobileTab(btn.dataset.mtab);
        if (btn.dataset.mtab === "settings") handleSettingsDebugTap();
      };
    });

    $("cctx-pin").onclick = async () => {
      const chat = chatCtxTarget;
      $("chat-ctx-menu").classList.add("hidden");
      $("msg-menu-backdrop").classList.add("hidden");
      if (!chat) return;
      await apiFetch(`/api/chats/${chat.id}/settings`, { method: "PATCH", body: JSON.stringify({ pinned: !chat.pinned }) });
      await refreshChats();
    };
    $("cctx-mute").onclick = async () => {
      const chat = chatCtxTarget;
      $("chat-ctx-menu").classList.add("hidden");
      $("msg-menu-backdrop").classList.add("hidden");
      if (!chat) return;
      await apiFetch(`/api/chats/${chat.id}/settings`, { method: "PATCH", body: JSON.stringify({ muted: !chat.muted }) });
      await refreshChats();
    };
    $("cctx-leave").onclick = async () => {
      const chat = chatCtxTarget;
      $("chat-ctx-menu").classList.add("hidden");
      $("msg-menu-backdrop").classList.add("hidden");
      if (!chat || chat.type === "saved") return;
      await apiFetch(`/api/chats/${chat.id}/leave`, { method: "POST" });
      if (state.activeChatId === chat.id) closeActiveChat();
      await refreshChats();
    };

    $("global-search-input").oninput = (e) => {
      state.searchQuery = e.target.value;
      $("btn-clear-search").classList.toggle("hidden", !state.searchQuery);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runGlobalSearch(state.searchQuery), 220);
    };
    $("btn-clear-search").onclick = clearGlobalSearch;

    $("btn-back-mobile").onclick = closeActiveChat;
    $("chat-header-clickable").onclick = openChatInfoModal;
    $("btn-chat-info").onclick = openChatInfoModal;
    $("chat-header-avatar-mobile").onclick = openChatInfoModal;
    $("btn-send-gift").onclick = () => {
      const chat = getActiveChat();
      if (!chat) return;
      if (chat.type === "direct" && chat.other_user) openSendGiftModal(chat.other_user);
      else if (chat.type === "saved" && state.user) openSendGiftModal(state.user);
    };

    $("btn-chat-search").onclick = () => {
      $("in-chat-search-bar").classList.toggle("hidden");
      if (!$("in-chat-search-bar").classList.contains("hidden")) $("in-chat-search-input").focus();
    };
    $("btn-close-chat-search").onclick = () => {
      $("in-chat-search-bar").classList.add("hidden");
      $("in-chat-search-input").value = "";
      state.inChatSearch = "";
      if (state.activeChatId) loadChatMessages(state.activeChatId);
    };
    $("in-chat-search-input").oninput = (e) => {
      state.inChatSearch = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { if (state.activeChatId) loadChatMessages(state.activeChatId); }, 260);
    };

    $("btn-load-older").onclick = () => {
      const msgs = state.messagesByChat.get(state.activeChatId) || [];
      if (msgs.length) loadChatMessages(state.activeChatId, msgs[0].id);
    };

    $("messages-scroll").onscroll = (e) => {
      const el = e.target;
      $("btn-scroll-bottom").classList.toggle("hidden", el.scrollHeight - el.scrollTop - el.clientHeight < 180);
    };
    $("btn-scroll-bottom").onclick = () => { $("messages-scroll").scrollTop = $("messages-scroll").scrollHeight; };

    $("pinned-banner-click").onclick = () => {
      const chat = getActiveChat();
      if (chat && chat.pinned_message) scrollToMessage(chat.pinned_message.id);
    };
    $("btn-unpin").onclick = async () => {
      if (!state.activeChatId) return;
      await apiFetch(`/api/chats/${state.activeChatId}/pin`, { method: "POST", body: JSON.stringify({ message_id: null }) });
      await refreshChats();
    };

    const msgInput = $("msg-input");
    msgInput.oninput = () => {
      msgInput.style.height = "auto";
      msgInput.style.height = `${Math.min(120, msgInput.scrollHeight)}px`;
      updateComposerButton();
      const now = Date.now();
      if (now - state.lastTypingSentAt > 2300 && msgInput.value.trim()) {
        state.lastTypingSentAt = now;
        sendTypingSignal("typing");
      }
    };
    msgInput.onkeydown = (e) => {
      if (e.key === "ArrowUp" && !msgInput.value.trim() && state.activeChatId && state.user) {
        const msgs = state.messagesByChat.get(state.activeChatId) || [];
        const lastMine = [...msgs].reverse().find((m) => m.sender_id === state.user.id && m.type === "text" && m.content);
        if (lastMine) {
          e.preventDefault();
          setEditContext(lastMine);
          return;
        }
      }
      const isTouch = window.matchMedia("(pointer: coarse)").matches;
      if (e.key === "Enter" && !e.shiftKey && !isTouch) {
        e.preventDefault();
        submitTextMessage();
      }
    };

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        $("global-search-input").focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        if (state.activeChatId && window.innerWidth > 768) {
          e.preventDefault();
          $("in-chat-search-bar").classList.remove("hidden");
          $("in-chat-search-input").focus();
        }
      } else if (e.key === "Escape") {
        if (!$("modal-overlay").classList.contains("hidden")) closeModal();
        else if ($("nav-drawer").classList.contains("open")) closeDrawer();
        else if (!$("emoji-panel").classList.contains("hidden")) closeEmojiPanel();
        else if (!$("right-info-pane").classList.contains("hidden")) closeRightInfoPane();
        else if (!$("in-chat-search-bar").classList.contains("hidden")) $("btn-close-chat-search").click();
        else if (state.activeChatId && window.innerWidth > 768) closeActiveChat();
      }
    });
    msgInput.onpaste = (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const files = [];
      for (const item of items) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) handleFilesSelected(files);
    };

    $("btn-send-or-mic").onclick = () => {
      if (msgInput.value.trim().length > 0 || Boolean(state.editingMsg)) submitTextMessage();
      else toggleVoiceRecording();
    };
    $("btn-cancel-rec").onclick = cancelVoiceRecording;
    $("btn-cancel-context").onclick = () => { cancelComposerContext(); updateComposerButton(); };

    $("btn-attach").onclick = openAttachmentSheet;
    $("btn-video-note").onclick = openVideoNoteRecorder;
    $("file-input").onchange = (e) => { handleFilesSelected(Array.from(e.target.files || [])); e.target.value = ""; };
    $("media-input").onchange = (e) => { handleFilesSelected(Array.from(e.target.files || [])); e.target.value = ""; };
    $("vnote-file-input").onchange = (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (f) { closeVideoNoteRecorder(false); sendUploadedVideoAs(f, "video_note"); }
    };
    $("btn-vn-cancel").onclick = () => closeVideoNoteRecorder(false);
    $("btn-vn-send").onclick = () => closeVideoNoteRecorder(true);
    $("btn-vn-flip").onclick = () => {
      vnFacing = vnFacing === "user" ? "environment" : "user";
      closeVideoNoteRecorder(false);
      setTimeout(() => openVideoNoteRecorder(), 120);
    };
    $("btn-vn-pick").onclick = () => $("vnote-file-input").click();

    $("btn-emoji").onclick = () => $("emoji-panel").classList.toggle("hidden");
    document.querySelectorAll(".emoji-tab").forEach((tab) => {
      tab.onclick = () => {
        document.querySelectorAll(".emoji-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const mode = tab.dataset.epanel;
        $("emoji-grid").classList.toggle("hidden", mode !== "emojis");
        $("premium-emoji-grid").classList.toggle("hidden", mode !== "premium");
        $("sticker-grid").classList.toggle("hidden", mode !== "stickers");
      };
    });

    $("msg-menu-backdrop").onclick = () => {
      closeMessageMenu();
      $("chat-ctx-menu").classList.add("hidden");
    };
    document.querySelectorAll(".quick-reactions button[data-react]").forEach((b) => {
      b.onclick = (ev) => {
        const m = state.contextMsg;
        closeMessageMenu();
        if (m) toggleReaction(m.id, b.dataset.react, ev);
      };
    });
    $("ctx-star-react").onclick = (ev) => {
      const m = state.contextMsg;
      closeMessageMenu();
      if (m) sendStarReaction(m.id, ev);
    };
    $("ctx-reply").onclick = () => { const m = state.contextMsg; closeMessageMenu(); if (m) setReplyContext(m); };
    $("ctx-forward").onclick = () => { const m = state.contextMsg; closeMessageMenu(); if (m) openForwardModal(m); };
    $("ctx-copy").onclick = async () => {
      const m = state.contextMsg;
      closeMessageMenu();
      if (m && m.content) { await navigator.clipboard.writeText(m.content).catch(() => {}); showToast("Скопировано"); }
    };
    $("ctx-pin").onclick = async () => {
      const m = state.contextMsg;
      closeMessageMenu();
      if (m && state.activeChatId) {
        await apiFetch(`/api/chats/${state.activeChatId}/pin`, { method: "POST", body: JSON.stringify({ message_id: m.id }) });
        await refreshChats();
      }
    };
    $("ctx-edit").onclick = () => { const m = state.contextMsg; closeMessageMenu(); if (m) setEditContext(m); };
    $("ctx-delete").onclick = async () => {
      const m = state.contextMsg;
      closeMessageMenu();
      if (m) await apiFetch(`/api/messages/${m.id}`, { method: "DELETE" });
    };

    $("modal-close").onclick = closeModal;
    $("modal-overlay").onclick = (e) => { if (e.target === $("modal-overlay")) closeModal(); };
    $("story-close-btn").onclick = () => { clearTimeout(storyTimer); $("story-viewer").classList.add("hidden"); };
    $("lightbox-close").onclick = () => $("lightbox").classList.add("hidden");
    $("lightbox").onclick = (e) => { if (e.target === $("lightbox")) $("lightbox").classList.add("hidden"); };

    $("btn-call-audio").onclick = () => startCall(false);
    $("btn-call-video").onclick = () => startCall(true);
    $("btn-call-accept").onclick = acceptIncomingCall;
    $("btn-call-end").onclick = () => endCall(true);
    $("btn-call-mute").onclick = () => {
      if (!state.call || !state.call.localStream) return;
      state.call.muted = !state.call.muted;
      state.call.localStream.getAudioTracks().forEach((t) => (t.enabled = !state.call.muted));
      $("btn-call-mute").textContent = state.call.muted ? "Вкл. мик" : "Микрофон";
    };
    $("btn-call-cam").onclick = () => {
      if (!state.call || !state.call.localStream) return;
      state.call.camOff = !state.call.camOff;
      state.call.localStream.getVideoTracks().forEach((t) => (t.enabled = !state.call.camOff));
      $("btn-call-cam").textContent = state.call.camOff ? "Вкл. камеру" : "Камера";
    };
  }

  async function boot() {
    if (window.TeleEmoji && typeof TeleEmoji.observeDocument === "function") {
      TeleEmoji.observeDocument();
    }
    applyTheme(state.theme);
    applyWallpaper(state.wallpaper);
    applyAnimations(state.animations);
    applyPrefsToDom();
    registerServiceWorker();
    initEmojiPanel();
    bindEvents();

    const p = getPrefs();
    if (p.passcode) showPasscodeLockScreen(p.passcode);

    if (state.serverUrl) $("auth-server-url").value = state.serverUrl;
    if (isNativeShell() && !state.serverUrl) $("server-url-details").open = true;
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !window.navigator.standalone) {
      $("ios-install-hint").classList.remove("hidden");
    }

    if (state.token && getServerBase()) {
      try {
        const me = await apiFetch("/api/auth/me");
        state.user = me.user;
        await startAppSession();
        return;
      } catch {
        state.token = "";
        localStorage.removeItem("telefree_token");
      }
    }
    $("auth-screen").classList.remove("hidden");
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
