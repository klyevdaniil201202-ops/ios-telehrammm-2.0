(() => {
  "use strict";

  let svgSeq = 0;

  const MODEL_PALETTES = {
    "Gold Foil": { c1: "#fef08a", c2: "#f59e0b", c3: "#92400e", hi: "#ffffff", stroke: "#fde047" },
    "Holo Crystal": { c1: "#67e8f9", c2: "#a855f7", c3: "#ec4899", hi: "#f0f9ff", stroke: "#e879f9" },
    "Cyber Neon": { c1: "#22d3ee", c2: "#ec4899", c3: "#312e81", hi: "#a5f3fc", stroke: "#f472b6" },
    "Onyx Carbon": { c1: "#64748b", c2: "#1e293b", c3: "#090d16", hi: "#cbd5e1", stroke: "#94a3b8" },
    "Sapphire Ice": { c1: "#93c5fd", c2: "#2563eb", c3: "#1e3a8a", hi: "#eff6ff", stroke: "#60a5fa" },
    "Emerald Silk": { c1: "#6ee7b7", c2: "#10b981", c3: "#064e3b", hi: "#ecfdf5", stroke: "#34d399" },
    "Ruby Velvet": { c1: "#fda4af", c2: "#e11d48", c3: "#881337", hi: "#fff1f2", stroke: "#fb7185" },
    "Classic Plush": { c1: "#a7f3d0", c2: "#22c55e", c3: "#14532d", hi: "#ffffff", stroke: "#86efac" },
    "Standard Gift": { c1: "#93c5fd", c2: "#3390ec", c3: "#1d4ed8", hi: "#ffffff", stroke: "#bae6fd" },
  };

  function getPalette(modelName) {
    return MODEL_PALETTES[modelName] || MODEL_PALETTES["Classic Plush"];
  }

  function modelArtwork(slug, p, g1, g2) {
    switch (slug) {
      case "plush_pepe":
        return `
          <ellipse cx="60" cy="76" rx="34" ry="26" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="43" cy="40" r="14" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="77" cy="40" r="14" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <ellipse cx="60" cy="60" rx="30" ry="22" fill="url(#${g1})"/>
          <circle cx="43" cy="40" r="9" fill="#fff"/><circle cx="45" cy="40" r="4.5" fill="#111"/>
          <circle cx="77" cy="40" r="9" fill="#fff"/><circle cx="75" cy="40" r="4.5" fill="#111"/>
          <circle cx="46.5" cy="38" r="1.8" fill="#fff"/><circle cx="76.5" cy="38" r="1.8" fill="#fff"/>
          <ellipse cx="60" cy="79" rx="20" ry="12" fill="url(#${g2})" opacity="0.45"/>
          <path d="M40 62 Q60 72 80 62" fill="none" stroke="${p.c3}" stroke-width="3" stroke-linecap="round"/>
          <path d="M36 90 Q60 99 84 90" fill="none" stroke="${p.hi}" stroke-width="2" stroke-dasharray="4 4"/>`;
      case "durov_cap":
        return `
          <path d="M22 68 C22 36, 96 32, 96 66 L96 74 L22 74 Z" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <path d="M22 68 C48 64, 96 68, 108 80 C84 88, 42 84, 20 75 Z" fill="url(#${g2})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="58" cy="37" r="4" fill="${p.hi}"/>
          <path d="M46 54 L70 45 L64 64 L57 57 Z" fill="${p.hi}" opacity="0.95"/>`;
      case "astral_shard":
        return `
          <polygon points="60,12 88,46 76,104 44,104 32,46" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <polygon points="60,12 88,46 60,58" fill="${p.hi}" opacity="0.38"/>
          <polygon points="60,12 32,46 60,58" fill="${p.c1}" opacity="0.25"/>
          <polygon points="60,58 88,46 76,104" fill="${p.c3}" opacity="0.4"/>
          <circle cx="60" cy="54" r="6" fill="${p.hi}" opacity="0.85"/>`;
      case "ion_gem":
        return `
          <polygon points="36,28 84,28 102,52 60,102 18,52" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <polygon points="36,28 84,28 60,52" fill="${p.hi}" opacity="0.45"/>
          <polygon points="18,52 60,52 60,102" fill="${p.c3}" opacity="0.35"/>
          <line x1="18" y1="52" x2="102" y2="52" stroke="${p.hi}" stroke-width="1.5" opacity="0.7"/>`;
      case "swiss_watch":
        return `
          <rect x="44" y="14" width="32" height="92" rx="8" fill="url(#${g2})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="60" cy="60" r="28" fill="url(#${g1})" stroke="${p.hi}" stroke-width="3"/>
          <circle cx="60" cy="60" r="21" fill="#0f172a"/>
          <line x1="60" y1="60" x2="60" y2="44" stroke="${p.hi}" stroke-width="2.5" stroke-linecap="round"/>
          <line x1="60" y1="60" x2="72" y2="66" stroke="${p.c1}" stroke-width="2" stroke-linecap="round"/>
          <circle cx="60" cy="60" r="3" fill="${p.hi}"/>`;
      case "diamond_ring":
        return `
          <circle cx="60" cy="70" r="28" fill="none" stroke="url(#${g1})" stroke-width="10"/>
          <circle cx="60" cy="70" r="28" fill="none" stroke="${p.hi}" stroke-width="2" opacity="0.6"/>
          <polygon points="44,24 76,24 84,36 60,52 36,36" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>
          <polygon points="44,24 76,24 60,36" fill="${p.hi}" opacity="0.5"/>`;
      case "signet_ring":
        return `
          <ellipse cx="60" cy="64" rx="30" ry="34" fill="none" stroke="url(#${g1})" stroke-width="12"/>
          <rect x="42" y="24" width="36" height="26" rx="8" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <polygon points="60,29 70,37 60,45 50,37" fill="url(#${g2})" stroke="${p.hi}" stroke-width="1.5"/>`;
      case "loot_bag":
        return `
          <path d="M44 26 L76 26 L68 42 L52 42 Z" fill="url(#${g2})" stroke="${p.stroke}" stroke-width="2"/>
          <path d="M50 42 C24 52, 22 98, 60 100 C98 98, 96 52, 70 42 Z" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <rect x="46" y="39" width="28" height="6" rx="3" fill="${p.hi}"/>
          <polygon points="60,56 74,70 60,84 46,70" fill="none" stroke="${p.hi}" stroke-width="3"/>`;
      case "magic_potion":
        return `
          <rect x="51" y="16" width="18" height="12" rx="3" fill="#d97706"/>
          <rect x="48" y="26" width="24" height="14" rx="4" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>
          <circle cx="60" cy="70" r="30" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <path d="M34 72 Q60 62 86 72 A26 26 0 0 1 34 72 Z" fill="${p.hi}" opacity="0.35"/>
          <circle cx="52" cy="64" r="3.5" fill="${p.hi}"/><circle cx="66" cy="76" r="2.5" fill="${p.hi}"/>`;
      case "perfume_bottle":
        return `
          <rect x="48" y="18" width="24" height="14" rx="4" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>
          <rect x="54" y="32" width="12" height="8" fill="${p.hi}"/>
          <rect x="30" y="40" width="60" height="62" rx="14" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <rect x="42" y="54" width="36" height="32" rx="6" fill="${p.hi}" opacity="0.25"/>`;
      case "heart_locket":
        return `
          <path d="M60 98 C22 72 18 36 42 28 C52 25 60 34 60 38 C60 34 68 25 78 28 C102 36 98 72 60 98 Z" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <polygon points="60,48 70,60 60,72 50,60" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>`;
      case "mini_oscar":
        return `
          <circle cx="60" cy="28" r="11" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <path d="M46 42 L74 42 L68 82 L52 82 Z" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <rect x="38" y="82" width="44" height="18" rx="4" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>`;
      case "genie_lamp":
        return `
          <path d="M22 66 C32 50, 74 48, 92 60 C84 78, 44 84, 34 74 Z" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <ellipse cx="56" cy="86" rx="18" ry="6" fill="url(#${g2})"/>
          <path d="M90 54 C96 42, 86 30, 94 20" fill="none" stroke="${p.hi}" stroke-width="3" stroke-linecap="round"/>`;
      case "neko_helmet":
        return `
          <polygon points="28,44 34,18 50,36" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>
          <polygon points="92,44 86,18 70,36" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>
          <circle cx="60" cy="64" r="34" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <rect x="34" y="52" width="52" height="22" rx="11" fill="#0f172a" stroke="${p.stroke}" stroke-width="2"/>
          <path d="M44 63 L52 63 M68 63 L76 63" stroke="${p.hi}" stroke-width="3.5" stroke-linecap="round"/>`;
      case "electric_skull":
        return `
          <path d="M30 56 C30 28, 90 28, 90 56 C90 70, 80 76, 76 86 L44 86 C40 76, 30 70, 30 56 Z" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <circle cx="46" cy="56" r="8" fill="#0f172a"/><circle cx="74" cy="56" r="8" fill="#0f172a"/>
          <path d="M58 26 L52 44 L64 44 L56 62" fill="none" stroke="${p.hi}" stroke-width="3" stroke-linecap="round"/>
          <line x1="52" y1="78" x2="52" y2="88" stroke="${p.c3}" stroke-width="3"/>
          <line x1="60" y1="78" x2="60" y2="88" stroke="${p.c3}" stroke-width="3"/>
          <line x1="68" y1="78" x2="68" y2="88" stroke="${p.c3}" stroke-width="3"/>`;
      case "crystal_ball":
        return `
          <circle cx="60" cy="52" r="32" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <ellipse cx="48" cy="40" rx="10" ry="5" transform="rotate(-30 48 40)" fill="${p.hi}" opacity="0.55"/>
          <path d="M36 82 L84 82 L90 98 L30 98 Z" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>`;
      case "scared_cat":
        return `
          <polygon points="32,44 36,18 52,36" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <polygon points="88,44 84,18 68,36" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="60" cy="64" r="30" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="48" cy="58" r="8" fill="#fff"/><circle cx="48" cy="58" r="3" fill="#111"/>
          <circle cx="72" cy="58" r="8" fill="#fff"/><circle cx="72" cy="58" r="3" fill="#111"/>
          <ellipse cx="60" cy="74" rx="6" ry="8" fill="#111"/>`;
      case "voodoo_doll":
        return `
          <circle cx="60" cy="40" r="20" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <rect x="44" y="60" width="32" height="36" rx="12" fill="url(#${g2})" stroke="${p.stroke}" stroke-width="2"/>
          <path d="M47 36 L55 44 M55 36 L47 44 M65 36 L73 44 M73 36 L65 44" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>
          <line x1="74" y1="66" x2="92" y2="52" stroke="${p.hi}" stroke-width="2.5"/><circle cx="92" cy="52" r="4" fill="#ef4444"/>`;
      case "top_hat":
        return `
          <rect x="34" y="22" width="52" height="54" rx="6" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <rect x="34" y="62" width="52" height="12" fill="url(#${g2})"/>
          <ellipse cx="60" cy="78" rx="44" ry="11" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>`;
      case "evil_eye":
        return `
          <circle cx="60" cy="60" r="36" fill="#1d4ed8" stroke="${p.hi}" stroke-width="3"/>
          <circle cx="60" cy="60" r="24" fill="#ffffff"/>
          <circle cx="60" cy="60" r="15" fill="url(#${g1})"/>
          <circle cx="60" cy="60" r="7" fill="#090d16"/>
          <circle cx="55" cy="55" r="3" fill="#fff"/>`;
      case "snow_globe":
        return `
          <circle cx="60" cy="52" r="32" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <polygon points="60,32 76,62 44,62" fill="url(#${g2})"/>
          <circle cx="46" cy="42" r="2.5" fill="#fff"/><circle cx="72" cy="46" r="2" fill="#fff"/><circle cx="60" cy="70" r="2" fill="#fff"/>
          <rect x="34" y="80" width="52" height="18" rx="6" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>`;
      case "spiced_wine":
        return `
          <path d="M36 26 L84 26 C84 56, 72 64, 60 64 C48 64, 36 56, 36 26 Z" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <line x1="60" y1="64" x2="60" y2="94" stroke="${p.hi}" stroke-width="4"/>
          <ellipse cx="60" cy="96" rx="20" ry="6" fill="url(#${g2})"/>`;
      case "precious_peach":
        return `
          <path d="M60 32 C38 22, 22 44, 28 68 C34 88, 52 96, 60 98 C68 96, 86 88, 92 68 C98 44, 82 22, 60 32 Z" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <path d="M60 32 C68 18, 84 18, 86 28 C76 34, 66 34, 60 32 Z" fill="#22c55e"/>`;
      case "delicious_cake":
        return `
          <rect x="26" y="54" width="68" height="40" rx="8" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <path d="M26 58 Q36 70 46 58 T66 58 T94 58 L94 50 L26 50 Z" fill="${p.hi}" opacity="0.88"/>
          <rect x="57" y="28" width="6" height="22" fill="url(#${g2})"/>
          <path d="M60 14 C65 20, 65 26, 60 28 C55 26, 55 20, 60 14 Z" fill="#facc15"/>`;
      case "toy_bear":
        return `
          <circle cx="38" cy="36" r="12" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="82" cy="36" r="12" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <circle cx="60" cy="54" r="24" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <ellipse cx="60" cy="84" rx="22" ry="18" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <ellipse cx="60" cy="60" rx="10" ry="8" fill="${p.hi}" opacity="0.8"/>
          <circle cx="51" cy="49" r="3" fill="#111"/><circle cx="69" cy="49" r="3" fill="#111"/>
          <circle cx="60" cy="57" r="3.5" fill="#111"/>`;
      case "eternal_rose":
        return `
          <line x1="60" y1="60" x2="60" y2="100" stroke="#16a34a" stroke-width="5" stroke-linecap="round"/>
          <path d="M60 80 Q78 72 80 84 Q66 90 60 80 Z" fill="#22c55e"/>
          <circle cx="60" cy="44" r="24" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <path d="M46 42 Q60 28 74 42 Q64 56 50 48" fill="none" stroke="${p.hi}" stroke-width="2.5" stroke-linecap="round"/>`;
      case "sakura_flower":
        return `
          <g fill="url(#${g1})" stroke="${p.hi}" stroke-width="1.8">
            <ellipse cx="60" cy="30" rx="13" ry="20"/>
            <ellipse cx="60" cy="30" rx="13" ry="20" transform="rotate(72 60 60)"/>
            <ellipse cx="60" cy="30" rx="13" ry="20" transform="rotate(144 60 60)"/>
            <ellipse cx="60" cy="30" rx="13" ry="20" transform="rotate(216 60 60)"/>
            <ellipse cx="60" cy="30" rx="13" ry="20" transform="rotate(288 60 60)"/>
          </g>
          <circle cx="60" cy="60" r="10" fill="#fde047"/>`;
      case "mad_pumpkin":
        return `
          <rect x="55" y="20" width="10" height="16" rx="3" fill="#16a34a"/>
          <ellipse cx="60" cy="64" rx="36" ry="30" fill="url(#${g1})" stroke="${p.stroke}" stroke-width="2"/>
          <polygon points="40,52 52,58 42,64" fill="#fde047"/>
          <polygon points="80,52 68,58 78,64" fill="#fde047"/>
          <path d="M40 74 Q60 88 80 74 L72 80 L60 76 L48 80 Z" fill="#fde047"/>`;
      case "number":
        return `
          <rect x="18" y="30" width="84" height="60" rx="12" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <rect x="28" y="42" width="22" height="16" rx="4" fill="#fde047" opacity="0.9"/>
          <text x="60" y="76" text-anchor="middle" fill="#fff" font-size="19" font-weight="800" font-family="monospace">+888</text>`;
      case "username":
        return `
          <circle cx="60" cy="60" r="36" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2.5"/>
          <text x="60" y="73" text-anchor="middle" fill="#fff" font-size="44" font-weight="800">@</text>`;
      default:
        return `
          <rect x="26" y="44" width="68" height="52" rx="10" fill="url(#${g1})" stroke="${p.hi}" stroke-width="2"/>
          <rect x="22" y="32" width="76" height="16" rx="6" fill="url(#${g2})" stroke="${p.hi}" stroke-width="2"/>
          <rect x="55" y="32" width="10" height="64" fill="${p.hi}" opacity="0.85"/>`;
    }
  }

  window.__nftImgFallback = function (img) {
    if (!img) return;
    const step = img.dataset.fbStep || "0";
    const thumb = img.dataset.thumb || "";
    if (step === "0" && thumb && img.src !== thumb) {
      img.dataset.fbStep = "1";
      img.src = thumb;
      return;
    }
    const slug = img.dataset.slug || "";
    const model = img.dataset.model || "Classic Plush";
    const size = parseInt(img.dataset.size || "64", 10);
    const wrap = document.createElement("span");
    wrap.innerHTML = renderNftModelSvg(slug, model, size, { useRealImage: false });
    if (img.parentNode && wrap.firstElementChild) {
      img.parentNode.replaceChild(wrap.firstElementChild, img);
    }
  };

  function renderNftModelSvg(slug, modelName = "Classic Plush", size = 84, opts = {}) {
    const { useRealImage = true, serialNumber = 0, isUpgraded = false, kind = "gift_nft", thumbUrl = "" } = opts || {};
    if (useRealImage && kind !== "number" && kind !== "username" && slug && slug !== "number" && slug !== "username") {
      const thumb = thumbUrl || `https://fragment.com/file/gifts/${encodeURIComponent(slug)}/thumb.webp`;
      const primary = isUpgraded && serialNumber > 0
        ? `https://nft.fragment.com/gift/${encodeURIComponent(slug)}-${serialNumber}.medium.jpg`
        : thumb;
      const safeModel = String(modelName || "Classic Plush").replace(/"/g, "&quot;");
      const safeSlug = String(slug).replace(/"/g, "&quot;");
      return `<img class="nft-real-img${isUpgraded && serialNumber > 0 ? " nft-upgraded-art" : ""}" width="${size}" height="${size}" src="${primary}" data-thumb="${thumb}" data-slug="${safeSlug}" data-model="${safeModel}" data-size="${size}" alt="${safeSlug}" loading="lazy" decoding="async" draggable="false" onerror="window.__nftImgFallback(this)">`;
    }

    const id = ++svgSeq;
    const g1 = `nftg1_${id}`;
    const g2 = `nftg2_${id}`;
    const p = getPalette(modelName);
    const key = slug === "number" || slug === "username" ? slug : slug;
    return `
      <svg class="nft-model-svg" width="${size}" height="${size}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="${g1}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${p.c1}"/>
            <stop offset="55%" stop-color="${p.c2}"/>
            <stop offset="100%" stop-color="${p.c3}"/>
          </linearGradient>
          <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${p.hi}"/>
            <stop offset="100%" stop-color="${p.c2}"/>
          </linearGradient>
        </defs>
        ${modelArtwork(key, p, g1, g2)}
      </svg>`;
  }

  window.TeleNftModels = { renderNftModelSvg, getPalette };
})();
