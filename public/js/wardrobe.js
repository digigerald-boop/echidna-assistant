// =========================================================
// Echidna Wardrobe & Lazy-Loading Scene Engine
// Manages:
// 1. Default time-slot home backgrounds (outfits.json -> /images/backgrounds/)
// 2. Dressing Room 9-outfit catalog (wardrobe.json -> /images/wardrobe/)
//    with strict on-demand lazy loading, CSS lighting filters, and smooth fades.
// =========================================================
(function (global) {
  'use strict';

  const OUTFITS_URL = '/data/outfits.json';
  const WARDROBE_URL = '/data/wardrobe.json?v=20261230c';
  const SELECTED_OUTFIT_STORAGE_KEY = 'echidna_selected_outfits_v1';
  const ACTIVE_WARDROBE_STORAGE_KEY = 'echidna_active_wardrobe_id_v1';

  const FALLBACK_OUTFITS = [
    {
      id: 'day_teaparty',
      name: '日間茶會・黑洋裝',
      image: '/images/backgrounds/day_teaparty.webp',
      video: '/images/backgrounds/day_teaparty.mp4',
      timeSlot: 'day',
      weatherTag: ['clear', 'partly-cloudy', 'cloudy'],
      isEasterEgg: false,
      spinOnClick: false,
      themeColor: '#3d7ab8',
      statusLabel: '茶會中',
      quote: {
        jp: 'おはよう。今日も新しい知識を集める準備はできているかい？まずは紅茶でもどうぞ。',
        zh: '早安。今天也準備好一起蒐集新的知識了嗎？先喝杯紅茶再開始吧。'
      }
    },
    {
      id: 'day_shock_easteregg',
      name: '茶會驚嚇・噴茶飛書',
      image: '/images/backgrounds/day_shock_easteregg.webp',
      video: '/images/backgrounds/day_teaparty.mp4',
      timeSlot: 'day',
      weatherTag: ['any'],
      isEasterEgg: true,
      spinOnClick: false,
      themeColor: '#3d7ab8',
      statusLabel: '大驚失色！',
      quote: {
        jp: 'きゃっ！？ちょ、ちょっと待ってくれ！急に突くなんて反則だよ、紅茶がこぼれちゃったじゃないか！',
        zh: '呀！？等、等一下啦！突然戳我太犯規了，紅茶都灑出來了不是嗎！'
      }
    },
    {
      id: 'sunset_teaparty',
      name: '黃昏品茶・晚霞洋傘',
      image: '/images/backgrounds/sunset_teaparty.webp?v=20261230b',
      video: '/images/backgrounds/sunset_teaparty.mp4',
      timeSlot: 'sunset',
      weatherTag: ['clear', 'partly-cloudy', 'cloudy'],
      isEasterEgg: false,
      spinOnClick: false,
      themeColor: '#a86452',
      statusLabel: '黃昏品茶',
      quote: {
        jp: '夕焼けが綺麗だね。そろそろ今日の成果を振り返りながら、一息つく時間だよ。',
        zh: '晚霞真美呢。差不多是邊回顧今天的成果、邊喘口氣喝杯茶的時候了。'
      }
    },
    {
      id: 'night_starrysky',
      name: '星空休憩・夜色草原',
      image: '/images/backgrounds/night_starrysky.webp',
      video: '/images/backgrounds/night_starrysky.mp4',
      timeSlot: 'night',
      weatherTag: ['clear', 'cloudy', 'rain'],
      isEasterEgg: false,
      spinOnClick: false,
      themeColor: '#10182e',
      statusLabel: '星空休憩',
      quote: {
        jp: 'こんばんは。満天の星の下で、今夜はどんな知的な話をしようか。',
        zh: '晚安。在這片滿天星斗之下，今晚我們要聊些什麼充滿知性的話題呢？'
      }
    },
    {
      id: 'study_working',
      name: '書房專注・執務模式',
      image: '/images/backgrounds/study_working.webp',
      video: '/images/backgrounds/study_working.mp4',
      timeSlot: 'study',
      weatherTag: ['any', 'rain', 'fog'],
      isEasterEgg: false,
      spinOnClick: false,
      themeColor: '#1c2233',
      statusLabel: '書房專注',
      quote: {
        jp: 'よし、書斎で集中する時間だね。必要な資料は私がすぐに取り出してあげるよ。',
        zh: '好了，該在書房專心工作囉。需要的資料我馬上幫你找出來。'
      }
    }
  ];

  const DEFAULT_SLOT_MAP = {
    day: 'day_teaparty',
    sunset: 'sunset_teaparty',
    night: 'night_starrysky',
    study: 'study_working',
    shock: 'day_shock_easteregg'
  };

  let outfits = FALLBACK_OUTFITS.slice();
  let defaultOutfitByTimeSlot = { ...DEFAULT_SLOT_MAP };
  let userSlotOverrides = loadUserSlotOverrides();
  let wardrobeItems = [];
  let activeWardrobeId = loadSavedWardrobeId();
  let stageEl = null;
  let ambientBgEl = null;
  let currentOutfit = null;
  let currentWeatherTag = 'clear';
  let loadedLayers = new Map(); // layerKey -> HTMLImageElement
  let loadPromise = null;
  let wardrobeLoadPromise = null;

  function loadUserSlotOverrides() {
    try {
      const raw = localStorage.getItem(SELECTED_OUTFIT_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) {
      return {};
    }
  }

  function saveUserSlotOverrides() {
    try {
      localStorage.setItem(SELECTED_OUTFIT_STORAGE_KEY, JSON.stringify(userSlotOverrides));
    } catch (_e) {}
  }

  function loadSavedWardrobeId() {
    try {
      const raw = localStorage.getItem(ACTIVE_WARDROBE_STORAGE_KEY);
      if (!raw) return null;
      const clean = String(raw).trim();
      return /^[a-zA-Z0-9_-]{1,64}$/.test(clean) ? clean : null;
    } catch (_e) {
      return null;
    }
  }

  function saveActiveWardrobeId(id) {
    try {
      if (id) {
        localStorage.setItem(ACTIVE_WARDROBE_STORAGE_KEY, id);
      } else {
        localStorage.removeItem(ACTIVE_WARDROBE_STORAGE_KEY);
      }
    } catch (_e) {}
  }

  async function loadOutfitsConfig() {
    if (loadPromise) return loadPromise;
    loadPromise = fetch(OUTFITS_URL, { cache: 'default' })
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then((data) => {
        if (data && Array.isArray(data.outfits) && data.outfits.length > 0) {
          outfits = data.outfits;
        }
        if (data && data.defaultOutfitByTimeSlot && typeof data.defaultOutfitByTimeSlot === 'object') {
          defaultOutfitByTimeSlot = { ...DEFAULT_SLOT_MAP, ...data.defaultOutfitByTimeSlot };
        }
        return outfits;
      })
      .catch((err) => {
        console.warn('Using fallback outfits config:', err.message);
        return outfits;
      });
    return loadPromise;
  }

  async function loadWardrobeCatalog() {
    if (wardrobeLoadPromise) return wardrobeLoadPromise;
    wardrobeLoadPromise = fetch(WARDROBE_URL, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then((data) => {
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          wardrobeItems = data.items;
        }
        return wardrobeItems;
      })
      .catch((err) => {
        console.warn('Failed to load wardrobe.json:', err.message);
        wardrobeLoadPromise = null;
        return wardrobeItems;
      });
    return wardrobeLoadPromise;
  }

  function findOutfitById(id) {
    return outfits.find((o) => o.id === id) || null;
  }

  function findWardrobeItemById(id) {
    if (!id) return null;
    return wardrobeItems.find((item) => item.id === id) || null;
  }

  function resolveOutfitForScene(sceneKey, weatherTag = currentWeatherTag) {
    if (sceneKey === 'shock') {
      return (
        findOutfitById(defaultOutfitByTimeSlot.shock) ||
        outfits.find((o) => o.isEasterEgg) ||
        outfits[0]
      );
    }

    // 1. Respect user's explicit override for this timeSlot
    const overrideId = userSlotOverrides[sceneKey];
    if (overrideId) {
      const custom = findOutfitById(overrideId);
      if (custom) return custom;
    }

    // 2. Weather-matched candidate if multiple exist
    const slotCandidates = outfits.filter((o) => !o.isEasterEgg && o.timeSlot === sceneKey);
    if (slotCandidates.length > 1 && weatherTag) {
      const weatherMatch = slotCandidates.find(
        (o) => Array.isArray(o.weatherTag) && o.weatherTag.includes(weatherTag)
      );
      if (weatherMatch) return weatherMatch;
    }

    // 3. Default background scene for this timeSlot
    const defaultId = defaultOutfitByTimeSlot[sceneKey];
    return findOutfitById(defaultId) || slotCandidates[0] || outfits[0];
  }

  // Lazy-create and load a single <img> layer only when activated
  function ensureSpriteLayer(item, keyPrefix = 'outfit') {
    if (!stageEl || !item) return { img: null, isNew: false };
    const layerKey = `${keyPrefix}:${item.id}`;
    let img = loadedLayers.get(layerKey);
    let isNew = false;

    if (!img) {
      isNew = true;
      img = document.createElement('img');
      img.id = `sprite-${keyPrefix}-${item.id}`;
      img.className = keyPrefix === 'wardrobe' ? 'sprite-layer is-wardrobe' : 'sprite-layer';
      img.alt = item.name || '艾姬多娜';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.dataset.outfitId = item.id;
      img.src = item.image;
      stageEl.appendChild(img);
      loadedLayers.set(layerKey, img);
    } else if (img.getAttribute('src') !== item.image) {
      img.src = item.image;
    }

    img.classList.toggle('is-transparent-sprite', Boolean(item.transparentSprite));
    img.style.filter = item.transparentSprite ? '' : (item.filter || '');
    return { img, isNew, layerKey };
  }

  function applyVisualItem(item, keyPrefix = 'outfit') {
    if (!item) return null;

    const { img: targetLayer, isNew, layerKey } = ensureSpriteLayer(item, keyPrefix);
    currentOutfit = item;

    const activateClasses = () => {
      loadedLayers.forEach((el, key) => {
        el.classList.toggle('active', key === layerKey);
      });
    };

    if (isNew && targetLayer) {
      // Force initial opacity: 0 frame so newly lazy-loaded wardrobe images fade in smoothly
      void targetLayer.offsetWidth;
      requestAnimationFrame(activateClasses);
    } else {
      activateClasses();
    }

    if (item.image && !item.transparentSprite) {
      if (ambientBgEl) {
        ambientBgEl.style.backgroundImage = `url("${item.image}")`;
      }
      const spriteBlurEl = document.getElementById('spriteBackdropBlur');
      if (spriteBlurEl) {
        spriteBlurEl.style.backgroundImage = `url("${item.image}")`;
      }
    }

    const themeMeta = document.getElementById('themeColorMeta');
    if (themeMeta && item.themeColor) {
      themeMeta.setAttribute('content', item.themeColor);
    }

    if (targetLayer && item.spinOnClick) {
      targetLayer.classList.remove('outfit-spin');
      void targetLayer.offsetWidth;
      targetLayer.classList.add('outfit-spin');
    }

    return item;
  }

  const EchidnaWardrobe = {
    async init(options = {}) {
      stageEl = options.stageEl || document.getElementById('spriteStage');
      ambientBgEl = options.ambientBgEl || document.getElementById('ambientBg');
      await loadOutfitsConfig();
      // Only fetch wardrobe.json at startup if user already has a saved activeWardrobeId;
      // otherwise defer until user opens the Dressing Room so zero wardrobe assets load upfront.
      if (activeWardrobeId) {
        await loadWardrobeCatalog();
        if (!findWardrobeItemById(activeWardrobeId)) {
          activeWardrobeId = null;
          saveActiveWardrobeId(null);
        }
      }
      return outfits;
    },

    async loadWardrobeCatalog() {
      return loadWardrobeCatalog();
    },

    getWardrobeItems() {
      return wardrobeItems.slice();
    },

    getActiveWardrobeId() {
      return activeWardrobeId;
    },

    getActiveWardrobeItem() {
      return findWardrobeItemById(activeWardrobeId);
    },

    async activateWardrobeItem(itemId, options = {}) {
      const { persist = true } = options;
      if (!wardrobeItems.length) {
        await loadWardrobeCatalog();
      }
      const item = findWardrobeItemById(itemId);
      if (!item) return null;
      activeWardrobeId = item.id;
      if (persist) {
        saveActiveWardrobeId(activeWardrobeId);
      }
      return applyVisualItem(item, 'wardrobe');
    },

    clearWardrobeSelection(options = {}) {
      const { persist = true } = options;
      activeWardrobeId = null;
      if (persist) {
        saveActiveWardrobeId(null);
      }
    },

    activateScene(sceneKey, weatherTag) {
      if (weatherTag) currentWeatherTag = weatherTag;
      const outfit = resolveOutfitForScene(sceneKey, currentWeatherTag);
      return applyVisualItem(outfit, 'outfit');
    },

    selectOutfitById(outfitId, persistForSlot = true) {
      const outfit = findOutfitById(outfitId);
      if (!outfit) return null;
      if (persistForSlot && !outfit.isEasterEgg && outfit.timeSlot) {
        userSlotOverrides[outfit.timeSlot] = outfit.id;
        saveUserSlotOverrides();
      }
      return applyVisualItem(outfit, 'outfit');
    },

    triggerSpinIfEnabled() {
      if (!currentOutfit || !currentOutfit.spinOnClick) return false;
      const layer =
        loadedLayers.get(`outfit:${currentOutfit.id}`) ||
        loadedLayers.get(`wardrobe:${currentOutfit.id}`);
      if (!layer) return false;
      layer.classList.remove('outfit-spin');
      void layer.offsetWidth;
      layer.classList.add('outfit-spin');
      return true;
    },

    setWeatherTag(tag) {
      if (typeof tag === 'string' && tag.trim()) {
        currentWeatherTag = tag.trim();
      }
    },

    getOutfits() {
      return outfits.slice();
    },

    getOutfitsByTimeSlot(timeSlot) {
      return outfits.filter((o) => !o.isEasterEgg && o.timeSlot === timeSlot);
    },

    getCurrentOutfit() {
      return currentOutfit;
    },

    getLoadedOutfitIds() {
      return Array.from(loadedLayers.keys());
    }
  };

  global.EchidnaWardrobe = EchidnaWardrobe;
})(window);
