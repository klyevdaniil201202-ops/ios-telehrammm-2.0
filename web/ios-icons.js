(() => {
  "use strict";

  const ICONS = {
    profile: '<circle cx="12" cy="8" r="3.6" fill="currentColor"/><path d="M5 19.5c0-3.5 3.1-5.5 7-5.5s7 2 7 5.5v1H5v-1z" fill="currentColor"/>',
    proxy: '<path d="M12 2.5L4.5 5.8v5.7c0 5 3.2 9.2 7.5 10.5 4.3-1.3 7.5-5.5 7.5-10.5V5.8L12 2.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 12l2.1 2.1L15.5 9.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    saved: '<path d="M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v15.6l-7-4.4-7 4.4V5a1.5 1.5 0 0 1 1.5-1.5z" fill="currentColor"/>',
    calls: '<path d="M6.6 10.8a15.2 15.2 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.58 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.4 11.4 0 0 0 .58 3.6 1 1 0 0 1-.25 1l-2.23 2.2z" fill="currentColor"/>',
    contacts: '<circle cx="9.5" cy="8" r="3.2" fill="currentColor"/><path d="M3.5 19c0-3 2.6-4.8 6-4.8s6 1.8 6 4.8v.8h-12V19z" fill="currentColor"/><circle cx="17" cy="9.5" r="2.4" fill="currentColor" opacity="0.78"/><path d="M16.5 14.6c2.4.4 4 1.8 4 4.4v.8h-3.6" fill="currentColor" opacity="0.78"/>',
    devices: '<rect x="3" y="4.5" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M1.5 19.5h21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    folders: '<path d="M3 6.5A2 2 0 0 1 5 4.5h4.2l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11z" fill="currentColor"/>',
    notifications: '<path d="M12 3a6 6 0 0 0-6 6v4.3l-1.6 2.2a.8.8 0 0 0 .65 1.25h13.9a.8.8 0 0 0 .65-1.25L18 13.3V9a6 6 0 0 0-6-6z" fill="currentColor"/><path d="M9.6 18.3a2.6 2.6 0 0 0 4.8 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    privacy: '<rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
    storage: '<ellipse cx="12" cy="6.5" rx="7.5" ry="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 6.5v11c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-11" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" fill="none" stroke="currentColor" stroke-width="2"/>',
    appearance: '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9.2" cy="9.5" r="1.4" fill="currentColor"/><circle cx="14.5" cy="9.2" r="1.4" fill="currentColor"/><circle cx="8.6" cy="14" r="1.4" fill="currentColor"/><circle cx="14.6" cy="14.2" r="1.8" fill="currentColor"/>',
    battery: '<rect x="2.5" y="7" width="16.5" height="10" rx="2.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M21 10v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M11.6 9.2L9.2 12.2h2.4l-1.2 2.8 3.2-3.4h-2.3z" fill="currentColor"/>',
    language: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.9"/><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 9.2h17M3.5 14.8h17" stroke="currentColor" stroke-width="1.7"/>',
    premium: '<path d="M12 2.5l2.55 6.6L21.5 11.5l-6.95 2.4L12 21.5l-2.55-7.6L2.5 11.5l6.95-2.4L12 2.5z" fill="currentColor"/>',
    stars: '<path d="M12 2.6l2.85 5.95 6.55.92-4.76 4.6 1.15 6.52L12 17.46l-5.79 3.13 1.15-6.52-4.76-4.6 6.55-.92L12 2.6z" fill="currentColor"/>',
    market: '<path d="M6.5 4h11L21 9.5 12 20 3 9.5 6.5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M3 9.5h18M12 20L8.8 9.5 10.2 4M12 20l3.2-10.5L13.8 4" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    numbers: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="17.8" r="1" fill="currentColor"/>',
    gift: '<rect x="3.5" y="8" width="17" height="3.8" rx="1" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5 11.8V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7.2M12 8v12.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 8a2.2 2.2 0 1 1 0-4.4C10.4 3.6 12 8 12 8s1.6-4.4 3.5-4.4a2.2 2.2 0 1 1 0 4.4" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    faq: '<path d="M4 5.5a2.5 2.5 0 0 1 2.5-2.5h11A2.5 2.5 0 0 1 20 5.5v9a2.5 2.5 0 0 1-2.5 2.5H9.5L5 20.5V17A2.5 2.5 0 0 1 4 14.5v-9z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.2 8.4a2 2 0 1 1 2.7 1.85c-.6.25-.9.7-.9 1.35v.4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="14.2" r="1" fill="currentColor"/>',
    features: '<path d="M9 17.5h6M10 20h4M12 3.2a5.8 5.8 0 0 0-3.5 10.4c.7.56 1 1.15 1.1 1.9h4.8c.1-.75.4-1.34 1.1-1.9A5.8 5.8 0 0 0 12 3.2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
    debug: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.3 5.3a1.4 1.4 0 1 0 2 2l5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2-2 2.3-2.3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    qr: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14 14h2.5v2.5H14zm3.5 0H20v2.5h-2.5zm0 3.5H20V20h-2.5zm-3.5 0h2.5V20H14z" fill="currentColor"/>',
    search: '<circle cx="11" cy="11" r="6.8" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
    smile: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9.2" cy="10" r="1.2" fill="currentColor"/><circle cx="14.8" cy="10" r="1.2" fill="currentColor"/><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
    camera: '<path d="M4.5 7.5h3l1.5-2h6l1.5 2h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13.5" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/>',
    reply: '<path d="M9 8L4 12.5 9 17v-3h5.5c3.2 0 5.5 1.8 6.5 4.5-.5-4.5-3-7.5-7.5-7.5H9V8z" fill="currentColor"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    trash: '<path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M7 6.5l.8 12.2a1.5 1.5 0 0 0 1.5 1.3h5.4a1.5 1.5 0 0 0 1.5-1.3L17 6.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  };

  window.tgIcon = function tgIcon(name, size = 18, extraClass = "") {
    const d = ICONS[name] || ICONS.features;
    const cls = extraClass ? `tg-svg-ico ${extraClass}` : "tg-svg-ico";
    return `<span class="${cls}"><svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${d}</svg></span>`;
  };
})();
