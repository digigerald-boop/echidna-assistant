// =========================================================
// Echidna Wardrobe & Lazy-Loading Scene Engine
// Manages outfits.json, on-demand WebP sprite loading,
// weather-aware recommendations, and future multi-outfit switching.
// =========================================================
(function (global) {
  'use strict';

  const OUTFITS_URL = '/data/outfits.json';
  const SELECTED_OUTFIT_STORAGE_KEY = 'echidna_selected_outfits_v1';

  const FALLBACK_OUTFITS = [
    {
      id: 'day_teaparty',
      name: '日間茶會・黑洋裝',
      image: '/images/scenes/01_day_teaparty.webp',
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
      image: '/images/scenes/02_day_shock_easteregg.webp',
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
      image: '/images/scenes/03_sunset_teaparty.webp',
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
      image: '/images/scenes/04_night_starrysky.webp',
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
      image: '/images/scenes/05_study_working.webp',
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
  let stageEl = null;
  let ambientBgEl = null;
  let currentOutfit = null;
  let currentWeatherTag = 'clear';
  let loadedLayers = new Map(); // outfitId -> HTMLImageElement
  let loadPromise = null;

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

  function findOutfitById(id) {
    return outfits.find((o) => o.id === id) || null;
  }

  function resolveOutfitForScene(sceneKey, weatherTag = currentWeatherTag) {
    if (sceneKey === 'shock') {
      return (
        findOutfitById(defaultOutfitByTimeSlot.shock) ||
        outfits.find((o) => o.isEasterEgg) ||
        outfits[0]
      );
    }

    // 1. Respect user's explicit wardrobe selection for this timeSlot
    const overrideId = userSlotOverrides[sceneKey];
    if (overrideId) {
      const custom = findOutfitById(overrideId);
      if (custom) return custom;
    }

    // 2. Try weather-matched non-easter-egg outfit for this timeSlot (future multi-outfit support)
    const slotCandidates = outfits.filter((o) => !o.isEasterEgg && o.timeSlot === sceneKey);
    if (slotCandidates.length > 1 && weatherTag) {
      const weatherMatch = slotCandidates.find(
        (o) => Array.isArray(o.weatherTag) && o.weatherTag.includes(weatherTag)
      );
      if (weatherMatch) return weatherMatch;
    }

    // 3. Default outfit for this timeSlot
    const defaultId = defaultOutfitByTimeSlot[sceneKey];
    return findOutfitById(defaultId) || slotCandidates[0] || outfits[0];
  }

  // Lazy-create and load a single <img> layer only when needed
  function ensureSpriteLayer(outfit) {
    if (!stageEl || !outfit) return null;

    let img = loadedLayers.get(outfit.id);
    if (!img) {
      img = document.createElement('img');
      img.id = 'sprite-outfit-' + outfit.id;
      img.className = 'sprite-layer';
      img.alt = outfit.name || '艾姬多娜';
      img.decoding = 'async';
      img.loading = 'eager';
      img.dataset.outfitId = outfit.id;
      img.src = outfit.image;
      stageEl.appendChild(img);
      loadedLayers.set(outfit.id, img);
    } else if (img.getAttribute('src') !== outfit.image) {
      img.src = outfit.image;
    }

    return img;
  }

  function applyVisualOutfit(outfit) {
    if (!outfit) return null;

    const targetLayer = ensureSpriteLayer(outfit);
    currentOutfit = outfit;

    loadedLayers.forEach((el, id) => {
      el.classList.toggle('active', id === outfit.id);
    });

    if (ambientBgEl && outfit.image) {
      ambientBgEl.style.backgroundImage = `url("${outfit.image}")`;
    }

    const themeMeta = document.getElementById('themeColorMeta');
    if (themeMeta && outfit.themeColor) {
      themeMeta.setAttribute('content', outfit.themeColor);
    }

    // Trigger spin visual hook if outfit opts into spinOnClick when re-selected
    if (targetLayer && outfit.spinOnClick) {
      targetLayer.classList.remove('outfit-spin');
      void targetLayer.offsetWidth;
      targetLayer.classList.add('outfit-spin');
    }

    return outfit;
  }

  const EchidnaWardrobe = {
    async init(options = {}) {
      stageEl = options.stageEl || document.getElementById('spriteStage');
      ambientBgEl = options.ambientBgEl || document.getElementById('ambientBg');
      await loadOutfitsConfig();
      return outfits;
    },

    activateScene(sceneKey, weatherTag) {
      if (weatherTag) currentWeatherTag = weatherTag;
      const outfit = resolveOutfitForScene(sceneKey, currentWeatherTag);
      return applyVisualOutfit(outfit);
    },

    selectOutfitById(outfitId, persistForSlot = true) {
      const outfit = findOutfitById(outfitId);
      if (!outfit) return null;
      if (persistForSlot && !outfit.isEasterEgg && outfit.timeSlot) {
        userSlotOverrides[outfit.timeSlot] = outfit.id;
        saveUserSlotOverrides();
      }
      return applyVisualOutfit(outfit);
    },

    triggerSpinIfEnabled() {
      if (!currentOutfit || !currentOutfit.spinOnClick) return false;
      const layer = loadedLayers.get(currentOutfit.id);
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
