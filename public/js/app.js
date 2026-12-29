// =========================================================
// Echidna Assistant — Main Application Controller
// =========================================================
(function () {
  'use strict';

  // =========================================================
  // 1. State & Storage Helpers
  // =========================================================
  const STORAGE_KEY = 'echidna_assistant_state_v1';
  const CHAT_HISTORY_KEY = 'echidna_chat_history_v1';
  const DAILY_ORDER_KEY = 'echidna_daily_dialogue_order_v1';
  const AI_CONFIG_KEY = 'echidna_gemini_config_v1';
  const WEATHER_OUTFIT_CACHE_KEY = 'echidna_weather_outfit_greeting_v1';
  const WEATHER_GREETING_SEEN_KEY = 'echidna_weather_greeting_seen_date_v1';
  const LIVE2D_PREF_KEY = 'echidna_live2d_enabled_v1';
  const VOICE_MUTED_KEY = 'echidna_voice_muted_v1';
  const SCENE_MODE_KEY = 'echidna_scene_mode_v1';
  const VALID_SCENE_MODES = new Set(['day', 'sunset', 'night', 'study']);
  const GREETINGS_URL = '/data/greetings.json';

  function loadSceneModePreference() {
    try {
      const raw = localStorage.getItem(SCENE_MODE_KEY);
      if (raw && VALID_SCENE_MODES.has(raw)) return raw;
    } catch (_e) {}
    return 'day';
  }

  function saveSceneModePreference(mode) {
    if (!VALID_SCENE_MODES.has(mode)) return;
    try {
      localStorage.setItem(SCENE_MODE_KEY, mode);
    } catch (_e) {}
  }

  function loadVoiceMutedPreference() {
    try {
      const raw = localStorage.getItem(VOICE_MUTED_KEY);
      if (raw === null) return true; // Default voice OFF (muted)
      return raw !== '0' && raw !== 'false';
    } catch (_e) {
      return true;
    }
  }

  function saveVoiceMutedPreference(muted) {
    try {
      localStorage.setItem(VOICE_MUTED_KEY, muted ? '1' : '0');
    } catch (_e) {}
  }

  function loadLive2DPreference() {
    try {
      const raw = localStorage.getItem(LIVE2D_PREF_KEY);
      if (raw === null) return true; // Default ON
      return raw !== '0' && raw !== 'false';
    } catch (_e) {
      return true;
    }
  }

  function saveLive2DPreference(enabled) {
    try {
      localStorage.setItem(LIVE2D_PREF_KEY, enabled ? '1' : '0');
    } catch (_e) {}
  }

  const DEFAULT_DATA = {
    needs: [],
    topics: [],
    threads: [],
    xTrends: [],
    kanban: [
      { id: 'k1', title: '整理本週靈感選題清單', col: 'todo' },
      { id: 'k2', title: '優化互動儀表板語音與 BGM', col: 'doing' },
      { id: 'k3', title: '收集艾姬多娜參考素材並生成五張差分', col: 'done' },
      { id: 'k4', title: '確認本週行事曆與重點任務', col: 'todo' }
    ]
  };

  const FALLBACK_DIALOGUES = {
    day: [{ jp: 'おはよう。今日も新しい知識を集める準備はできているかい？まずは紅茶でもどうぞ。', zh: '早安。今天也準備好一起蒐集新的知識了嗎？先喝杯紅茶再開始吧。' }],
    sunset: [{ jp: '夕焼けが綺麗だね。そろそろ今日の成果を振り返りながら、一息つく時間だよ。', zh: '晚霞真美呢。差不多是邊回顧今天的成果、邊喘口氣喝杯茶的時候了。' }],
    night: [{ jp: 'こんばんは。満天の星の下で、今夜はどんな知的な話をしようか。', zh: '晚安。在這片滿天星斗之下，今晚我們要聊些什麼充滿知性的話題呢？' }],
    study: [{ jp: 'よし、書斎で集中する時間だね。必要な資料は私がすぐに取り出してあげるよ。', zh: '好了，該在書房專心工作囉。需要的資料我馬上幫你找出來。' }],
    shock: [{ jp: 'きゃっ！？ちょ、ちょっと待ってくれ！急に突くなんて反則だよ、紅茶がこぼれちゃったじゃないか！', zh: '呀！？等、等一下啦！突然戳我太犯規了，紅茶都灑出來了不是嗎！' }]
  };

  const STATUS_LABELS = {
    day: '茶會中',
    sunset: '黃昏品茶',
    night: '星空休憩',
    study: '書房專注',
    shock: '大驚失色！'
  };

  const FALLBACK_MODELS = [
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-helium',
    'gemini-4-hydrogen'
  ];

  const TTS_FALLBACK_MODELS = [
    'gemini-3.8-flash-lite-tts',
    'gemini-3.8-flash-tts',
    'gemini-2.5-flash-preview-tts'
  ];

  const TTS_VOICES = [
    { id: 'Leda', label: 'Leda（甜美溫柔少女・推薦）' },
    { id: 'Vindemiatrix', label: 'Vindemiatrix（輕柔治癒・耳語感）' },
    { id: 'Aoede', label: 'Aoede（優雅知性・魔女氣質）' },
    { id: 'Zephyr', label: 'Zephyr（清亮可愛・活潑元氣）' },
    { id: 'Sulafat', label: 'Sulafat（溫暖柔和・親切姊姊）' },
    { id: 'Despina', label: 'Despina（柔順自然・清晰好聽）' }
  ];

  const TTS_STYLES = [
    {
      id: 'gentle_cute',
      label: '溫柔可愛（預設）',
      prompt: 'Speak in a gentle, cute, warm young Japanese anime female voice with soft affection and natural conversational phrasing.'
    },
    {
      id: 'soft_healing',
      label: '輕柔治癒',
      prompt: 'Speak very softly, tenderly, and soothingly in Japanese, like a caring companion chatting over warm afternoon tea.'
    },
    {
      id: 'elegant_witch',
      label: '優雅魔女',
      prompt: 'Speak in a graceful, gentle, slightly mysterious yet affectionate young Japanese female voice with soft intellectual charm.'
    },
    {
      id: 'playful_cheerful',
      label: '活潑俏皮',
      prompt: 'Speak in a bright, cute, cheerful, and lightly playful young Japanese female voice.'
    }
  ];

  const DEFAULT_AI_CONFIG = {
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    autoSpeak: false,
    shareContext: true,
    ttsEngine: 'gemini',
    ttsVoice: 'Leda',
    ttsStyle: 'gentle_cute'
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_DATA));
      const parsed = JSON.parse(raw);
      return {
        needs: Array.isArray(parsed.needs) ? parsed.needs : [],
        topics: Array.isArray(parsed.topics) ? parsed.topics : [],
        threads: Array.isArray(parsed.threads) ? parsed.threads : [],
        xTrends: Array.isArray(parsed.xTrends) ? parsed.xTrends : [],
        kanban: Array.isArray(parsed.kanban) ? parsed.kanban : DEFAULT_DATA.kanban
      };
    } catch (_e) {
      return JSON.parse(JSON.stringify(DEFAULT_DATA));
    }
  }

  function loadChatHistory() {
    try {
      const raw = localStorage.getItem(CHAT_HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((m) => m && (m.role === 'user' || m.role === 'model'))
        .slice(-20)
        .map((m) => ({
          role: m.role,
          raw: String(m.raw || ''),
          display: String(m.display || '')
        }));
    } catch (_e) {
      return [];
    }
  }

  function loadAiConfig() {
    try {
      const raw = localStorage.getItem(AI_CONFIG_KEY);
      if (!raw) return { ...DEFAULT_AI_CONFIG };
      const parsed = JSON.parse(raw);
      const validVoice = TTS_VOICES.some((v) => v.id === parsed.ttsVoice)
        ? parsed.ttsVoice
        : DEFAULT_AI_CONFIG.ttsVoice;
      const validStyle = TTS_STYLES.some((s) => s.id === parsed.ttsStyle)
        ? parsed.ttsStyle
        : DEFAULT_AI_CONFIG.ttsStyle;
      return {
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
        model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_AI_CONFIG.model,
        autoSpeak: parsed.autoSpeak !== false,
        shareContext: parsed.shareContext !== false,
        ttsEngine: parsed.ttsEngine === 'browser' ? 'browser' : 'gemini',
        ttsVoice: validVoice,
        ttsStyle: validStyle
      };
    } catch (_e) {
      return { ...DEFAULT_AI_CONFIG };
    }
  }

  function saveState(options = {}) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
    } catch (_e) {}
    if (!options.skipCloud) {
      syncStateToCloud(Boolean(options.immediate));
    }
  }

  function saveChatHistory(options = {}) {
    try {
      localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(chatHistory.slice(-20)));
    } catch (_e) {}
    if (!options.skipCloud) {
      syncStateToCloud(Boolean(options.immediate));
    }
  }

  function saveAiConfig(options = {}) {
    try {
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(aiConfig));
    } catch (_e) {}
    updateAiKeyBadge();
    if (!options.skipCloud) {
      syncStateToCloud(Boolean(options.immediate));
    }
  }

  let appData = loadState();
  let aiConfig = loadAiConfig();
  let chatHistory = loadChatHistory();
  let dialogues = FALLBACK_DIALOGUES;
  let deferredInstallPrompt = null;
  let sceneMode = loadSceneModePreference(); // 'day' | 'sunset' | 'night' | 'study'
  let activePanel = null;
  let isShocked = false;
  let shockTimer = null;
  let isAiBusy = false;
  let currentUser = null;
  let serverGeminiEnabled = false;
  let syncState = { status: 'local', detail: '本機模式', at: Date.now() };
  let authPopupFallbackUrl = '';

  // Daily first-open weather outfit greeting state
  let isFirstOpenToday = false;
  let isShowingWeatherGreeting = false;
  let hasUserSwitchedDialogue = false;
  let latestWeather = null;
  let weatherGeminiInFlight = false;

  // Live2D interactive foreground state
  let live2dPreferred = loadLive2DPreference();
  let live2dActive = false;
  let live2dSupported = true;
  let live2dInitializing = false;

  const LIVE2D_SMILE_QUOTES = [
    {
      jp: 'ふふっ、そんなに私の顔が気になるのかい？……まあ、君にならいくら見つめられても悪くない気分だよ。',
      zh: '呵呵，就這麼在意我的臉嗎？……嘛，如果是你的話，不管看多久我都覺得心情還不錯喔。'
    },
    {
      jp: 'くすぐったいじゃないか、もう。そんなに構ってほしいなら、極上の紅茶をもう一杯淹れてあげようか？',
      zh: '很癢耶，真是的。這麼想找我撒嬌的話，要不要再幫你泡一杯最棒的紅茶呢？'
    },
    {
      jp: 'おや、ずいぶんご機嫌だね。君が笑っていると、私も不思議と知識欲が満たされる気がするよ。',
      zh: '哎呀，你心情挺不錯的嘛。看到你笑著，我也莫名覺得求知慾被滿足了呢。'
    }
  ];
  let live2dSmileCursor = 0;

  let live2dBackdropVideoWired = false;

  function wireLive2DBackdropVideoLifecycle() {
    if (live2dBackdropVideoWired) return;
    const video = document.getElementById('live2dBackdropVideo');
    const backdrop = document.getElementById('live2dBackdrop');
    if (!video || !backdrop) return;
    live2dBackdropVideoWired = true;

    const markReady = () => {
      if (video.dataset.videoSrc) {
        backdrop.classList.add('has-video');
      }
    };
    video.addEventListener('loadeddata', markReady);
    video.addEventListener('playing', markReady);
    video.addEventListener('error', () => {
      backdrop.classList.remove('has-video');
    });

    document.addEventListener('visibilitychange', () => {
      syncLive2DBackdropVideoState();
    });
    window.addEventListener('pageshow', () => {
      syncLive2DBackdropVideoState();
    });
    window.addEventListener('pagehide', () => {
      try {
        video.pause();
      } catch (_e) {}
    });
    // Retry muted autoplay after first touch/pointer gesture (e.g., iOS Low Power Mode)
    const resumeOnGesture = () => {
      if ((live2dActive || isTransparentWardrobeActive()) && !document.hidden && video.dataset.videoSrc && video.paused) {
        video.muted = true;
        video.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', resumeOnGesture, { passive: true });
  }

  function syncLive2DBackdropVideoState() {
    const video = document.getElementById('live2dBackdropVideo');
    const backdrop = document.getElementById('live2dBackdrop');
    if (!video) return;
    const desiredSrc = video.dataset.desiredVideoSrc || '';
    const shouldPlay = Boolean((live2dActive || isTransparentWardrobeActive()) && !document.hidden && desiredSrc);
    if (shouldPlay) {
      if (video.dataset.videoSrc !== desiredSrc) {
        if (backdrop) backdrop.classList.remove('has-video');
        video.dataset.videoSrc = desiredSrc;
        video.muted = true;
        video.defaultMuted = true;
        video.loop = true;
        video.playsInline = true;
        video.src = desiredSrc;
        video.load();
      } else if (video.readyState >= 2 && backdrop) {
        backdrop.classList.add('has-video');
      }
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      if (video.paused) {
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {});
        }
      }
    } else if (!video.paused) {
      try {
        video.pause();
      } catch (_e) {}
    }
  }

  function updateLive2DToggleUI() {
    const stage = document.getElementById('stage');
    if (stage) {
      stage.classList.toggle('live2d-active', Boolean(live2dActive));
    }
    const btn = document.getElementById('live2dToggleBtn');
    if (btn) {
      const isOn = Boolean(live2dActive);
      btn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
      btn.classList.toggle('is-on', isOn);
      btn.classList.toggle('is-off', !isOn);
      btn.title = !live2dSupported
        ? '此裝置不支援 WebGL2（已自動維持靜態情境立繪）'
        : isOn
        ? '目前：Live2D 互動模式（點擊切換回靜態立繪）'
        : '目前：靜態情境立繪（點擊開啟 Live2D 互動模式）';
    }
    syncLive2DBackdropVideoState();
  }

  function syncLive2DBackdrop(sceneKey, activeOutfit) {
    wireLive2DBackdropVideoLifecycle();
    const backdrop = document.getElementById('live2dBackdrop');
    if (backdrop) {
      backdrop.setAttribute('data-mood', sceneKey || 'day');
    }
    const art = document.getElementById('live2dBackdropArt');
    if (art && activeOutfit && activeOutfit.image) {
      art.style.backgroundImage = `url('${activeOutfit.image}')`;
    }
    const video = document.getElementById('live2dBackdropVideo');
    if (video) {
      if (activeOutfit && activeOutfit.image) {
        video.setAttribute('poster', activeOutfit.image);
      }
      const nextVideo = activeOutfit && activeOutfit.video ? activeOutfit.video : '';
      if (nextVideo) {
        video.dataset.desiredVideoSrc = nextVideo;
        syncLive2DBackdropVideoState();
      } else {
        if (backdrop) backdrop.classList.remove('has-video');
        delete video.dataset.desiredVideoSrc;
        delete video.dataset.videoSrc;
        try {
          video.pause();
        } catch (_e) {}
      }
    }
    if (window.EchidnaLive2D && window.EchidnaLive2D.isReady()) {
      window.EchidnaLive2D.setSceneMood(sceneKey || 'day');
    }
  }

  async function ensureLive2DControllerLoaded() {
    if (window.EchidnaLive2D) return window.EchidnaLive2D;
    try {
      await import('/js/live2d-controller.js?v=20261224m');
    } catch (err) {
      console.warn('Dynamic Live2D controller import failed:', err);
    }
    return window.EchidnaLive2D || null;
  }

  function isLive2DSupportedOutfit(outfitId) {
    if (!outfitId || outfitId === 'default') return true;
    if (window.EchidnaLive2D && typeof window.EchidnaLive2D.hasOutfit === 'function') {
      return window.EchidnaLive2D.hasOutfit(outfitId);
    }
    return (
      outfitId === 'gothic_maid'
      || outfitId === 'sakura_school'
      || outfitId === 'beach_bikini_black'
      || outfitId === 'beach_bikini_white'
      || outfitId === 'sunset_yacht'
      || outfitId === 'sporty_home'
      || outfitId === 'onsen_yukata'
      || outfitId === 'night_slipdress'
      || outfitId === 'vampire_gothic'
    );
  }

  async function enableLive2DMode({ silent = false, outfitId = null } = {}) {
    const l2d = await ensureLive2DControllerLoaded();
    if (!l2d) {
      live2dActive = false;
      updateLive2DToggleUI();
      if (!silent) showToast('Live2D 模組尚未載入完成，請點擊上方手機圖示「更新並重新載入」');
      return false;
    }
    if (!l2d.isSupported(true)) {
      live2dSupported = false;
      live2dActive = false;
      updateLive2DToggleUI();
      if (!silent) showToast('此瀏覽器未啟用 WebGL2，已維持靜態立繪（建議使用 Safari 開啟）');
      return false;
    }
    live2dSupported = true;
    const targetOutfit = outfitId || (activeWardrobeId && isLive2DSupportedOutfit(activeWardrobeId) ? activeWardrobeId : 'default');

    if (l2d.isReady()) {
      if (typeof l2d.switchOutfit === 'function' && l2d.getCurrentOutfit() !== targetOutfit) {
        await l2d.switchOutfit(targetOutfit);
      }
      live2dActive = true;
      l2d.setEnabled(true);
      l2d.setSceneMood(getEffectiveScene());
      updateLive2DToggleUI();
      if (!silent) showToast('已切換為 Live2D 互動模式');
      return true;
    }

    if (live2dInitializing) {
      if (typeof l2d.switchOutfit === 'function') {
        l2d.switchOutfit(targetOutfit).catch(() => {});
      }
      return false;
    }
    live2dInitializing = true;
    try {
      const canvas = document.getElementById('live2dCanvas');
      const stageEl = document.getElementById('stage');
      l2d.setEnabled(true);
      const ok = await l2d.init({
        canvas,
        stageEl,
        initialOutfitId: targetOutfit,
        onReady: () => {
          l2d.setSceneMood(getEffectiveScene());
          syncLive2DActionDockUI();
        },
        onStateChange: (state) => {
          syncLive2DActionDockUI(state);
        },
        onFallback: (reason) => {
          if (reason === 'WEBGL2_UNSUPPORTED') {
            live2dSupported = false;
          }
          live2dActive = false;
          setLive2DActionDockOpen(false);
          updateLive2DToggleUI();
        }
      });
      if (ok && live2dPreferred) {
        if (typeof l2d.switchOutfit === 'function' && l2d.getCurrentOutfit() !== targetOutfit) {
          await l2d.switchOutfit(targetOutfit);
        }
        live2dActive = true;
        l2d.setEnabled(true);
        l2d.setSceneMood(getEffectiveScene());
        updateLive2DToggleUI();
        syncLive2DActionDockUI();
        if (!silent) showToast('已開啟 Live2D 互動模式');
        return true;
      }
      live2dActive = false;
      l2d.setEnabled(false);
      updateLive2DToggleUI();
      if (!silent && !ok) {
        const reason = typeof l2d.getLastError === 'function' ? l2d.getLastError() : '';
        showToast(
          reason === 'WEBGL2_UNSUPPORTED'
            ? '此瀏覽器未啟用 WebGL2，已維持靜態立繪'
            : 'Live2D 暫時無法初始化，請再點一次重試或於手機圖示重新整理'
        );
      }
      return false;
    } finally {
      live2dInitializing = false;
    }
  }

  let live2dActionDockOpen = false;

  function setLive2DActionDockOpen(open) {
    live2dActionDockOpen = Boolean(open);
    const dock = document.getElementById('live2dActionDock');
    const toggleBtn = document.getElementById('live2dActionToggleBtn');
    const menu = document.getElementById('live2dActionMenu');
    if (dock) dock.classList.toggle('is-open', live2dActionDockOpen);
    if (toggleBtn) {
      toggleBtn.classList.toggle('is-open', live2dActionDockOpen);
      toggleBtn.setAttribute('aria-expanded', live2dActionDockOpen ? 'true' : 'false');
    }
    if (menu) menu.setAttribute('aria-hidden', live2dActionDockOpen ? 'false' : 'true');
  }

  function syncLive2DActionDockUI(stateOverride = null) {
    const l2d = window.EchidnaLive2D;
    const stats = stateOverride || (l2d && l2d.isReady() ? l2d.getDebugStats() : null);
    const demoOn = Boolean(stats ? stats.demoMode : (l2d && typeof l2d.isDemoMode === 'function' && l2d.isDemoMode()));
    const currentExpr = stats && stats.expression ? stats.expression : 'neutral';

    const demoDot = document.getElementById('live2dDemoDot');
    if (demoDot) demoDot.classList.toggle('hidden', !demoOn);
    const demoTag = document.getElementById('live2dDemoTag');
    if (demoTag) demoTag.textContent = demoOn ? '開' : '關';

    const menu = document.getElementById('live2dActionMenu');
    if (menu) {
      menu.querySelectorAll('[data-l2d-action]').forEach((btn) => {
        const action = btn.getAttribute('data-l2d-action');
        if (action === 'demo') {
          btn.classList.toggle('is-active', demoOn);
        } else {
          btn.classList.toggle('is-active', currentExpr === action);
        }
      });
    }
  }

  function disableLive2DMode({ silent = false } = {}) {
    live2dActive = false;
    setLive2DActionDockOpen(false);
    if (window.EchidnaLive2D) {
      window.EchidnaLive2D.setEnabled(false);
    }
    updateLive2DToggleUI();
    if (!silent) showToast('已切換為靜態情境立繪');
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  // =========================================================
  // 2. Greetings (greetings.json) & Scene Management
  // =========================================================
  function getTodayDateKey() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function createShuffledIndices(len) {
    const arr = Array.from({ length: len }, (_, i) => i);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function loadOrCreateDailyOrders() {
    const today = getTodayDateKey();
    try {
      const raw = localStorage.getItem(DAILY_ORDER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.date === today && parsed.orders && parsed.cursors) {
          return parsed;
        }
      }
    } catch (_e) {}

    const orders = {};
    const cursors = {};
    Object.keys(dialogues).forEach((scene) => {
      orders[scene] = createShuffledIndices(dialogues[scene].length);
      cursors[scene] = 0;
    });
    const fresh = { date: today, orders, cursors };
    try {
      localStorage.setItem(DAILY_ORDER_KEY, JSON.stringify(fresh));
    } catch (_e) {}
    return fresh;
  }

  let dailyDeck = loadOrCreateDailyOrders();

  function ensureDailyDeckFresh() {
    const today = getTodayDateKey();
    if (dailyDeck.date !== today) {
      dailyDeck = loadOrCreateDailyOrders();
    }
  }

  function saveDailyDeck() {
    try {
      localStorage.setItem(DAILY_ORDER_KEY, JSON.stringify(dailyDeck));
    } catch (_e) {}
  }

  async function loadGreetingsData() {
    try {
      const res = await fetch(GREETINGS_URL, { cache: 'default' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (data && typeof data === 'object' && Array.isArray(data.day) && data.day.length > 0) {
        dialogues = data;
        // Reconcile deck lengths with full 150-greeting dataset
        Object.keys(dialogues).forEach((scene) => {
          if (!dailyDeck.orders[scene] || dailyDeck.orders[scene].length !== dialogues[scene].length) {
            dailyDeck.orders[scene] = createShuffledIndices(dialogues[scene].length);
            dailyDeck.cursors[scene] = 0;
          }
        });
        saveDailyDeck();
        if (!(isFirstOpenToday && !hasUserSwitchedDialogue) && !activeWardrobeId) {
          renderCurrentDialogue(false);
        }
      }
    } catch (err) {
      console.warn('Using fallback greetings:', err.message);
    }
  }

  function getAutoTimeScene() {
    const h = new Date().getHours();
    if (h >= 6 && h < 17) return 'day';
    if (h >= 17 && h < 20) return 'sunset';
    return 'night';
  }

  // Dressing Room (Wardrobe Modal) state
  let activeWardrobeId = null;
  let wardrobeModalOpen = false;
  let wardrobeGridRendered = false;

  function isTransparentWardrobeActive() {
    if (!activeWardrobeId || isShocked || activePanel || live2dActive) return false;
    const item = window.EchidnaWardrobe ? window.EchidnaWardrobe.getActiveWardrobeItem() : null;
    return Boolean(item && item.transparentSprite);
  }

  function updateTransparentWardrobeStageClass() {
    const stage = document.getElementById('stage');
    if (stage) {
      stage.classList.toggle('transparent-wardrobe-active', isTransparentWardrobeActive());
    }
  }

  function updateWardrobeIndicatorUI() {
    const dot = document.getElementById('wardrobeActiveDot');
    if (dot) dot.classList.toggle('hidden', !activeWardrobeId);

    const openBtn = document.getElementById('wardrobeOpenBtn');
    if (openBtn) {
      openBtn.classList.toggle('is-active', Boolean(activeWardrobeId));
    }

    const grid = document.getElementById('wardrobeGrid');
    if (grid) {
      grid.querySelectorAll('.wardrobe-item').forEach((card) => {
        const cid = card.getAttribute('data-wardrobe-id');
        const selected = Boolean(activeWardrobeId && cid === activeWardrobeId);
        card.classList.toggle('is-selected', selected);
        card.setAttribute('aria-selected', selected ? 'true' : 'false');
        const badge = card.querySelector('.wardrobe-item-badge');
        if (badge) badge.classList.toggle('hidden', !selected);
      });
    }

    const restoreBtn = document.getElementById('wardrobeRestoreAutoBtn');
    if (restoreBtn) {
      const isDefault = !activeWardrobeId;
      restoreBtn.classList.toggle('is-auto-active', isDefault);
      const span = restoreBtn.querySelector('span');
      if (span) {
        span.textContent = isDefault ? '目前為預設造型' : '恢復預設造型';
      }
    }
  }

  function renderWardrobeGrid(items) {
    const grid = document.getElementById('wardrobeGrid');
    if (!grid || !Array.isArray(items) || items.length === 0) return;

    grid.innerHTML = items
      .map((item) => {
        const selected = Boolean(activeWardrobeId && item.id === activeWardrobeId);
        const topTag = item.live2dSkin
          ? '<span class="wardrobe-item-tag is-live2d">Live2D 動態</span>'
          : item.transparentSprite
          ? '<span class="wardrobe-item-tag is-transparent">透明立繪</span>'
          : item.weekendBadge
          ? '<span class="wardrobe-item-tag">週末彩蛋</span>'
          : '';
        return `
          <button
            type="button"
            class="wardrobe-item ${selected ? 'is-selected' : ''} ${item.transparentSprite ? 'is-transparent-card' : ''}"
            data-wardrobe-id="${escapeHtml(item.id)}"
            role="option"
            aria-selected="${selected ? 'true' : 'false'}"
            title="${escapeHtml(item.name)} — ${escapeHtml(item.subtitle || '')}"
          >
            <img
              src="${escapeHtml(item.image)}"
              alt="${escapeHtml(item.name)}"
              loading="lazy"
              decoding="async"
              class="wardrobe-item-img"
            />
            ${topTag}
            <span class="wardrobe-item-badge ${selected ? '' : 'hidden'}">使用中</span>
            <div class="wardrobe-item-caption">
              <div class="wardrobe-item-name">${escapeHtml(item.name)}</div>
              <div class="wardrobe-item-sub">${escapeHtml(item.subtitle || '')}</div>
            </div>
          </button>
        `;
      })
      .join('');

    wardrobeGridRendered = true;
    updateWardrobeIndicatorUI();
  }

  async function openWardrobeModal() {
    if (activePanel) closeDrawer();
    setLive2DActionDockOpen(false);
    const modal = document.getElementById('wardrobeModal');
    if (!modal) return;

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    wardrobeModalOpen = true;
    refreshIcons(modal);

    if (window.EchidnaWardrobe) {
      const items = await window.EchidnaWardrobe.loadWardrobeCatalog();
      if (!wardrobeGridRendered || !document.getElementById('wardrobeGrid')?.children.length) {
        renderWardrobeGrid(items);
      } else {
        updateWardrobeIndicatorUI();
      }
    }
  }

  function closeWardrobeModal() {
    const modal = document.getElementById('wardrobeModal');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    wardrobeModalOpen = false;
  }

  async function applyWardrobeOutfit(
    itemId,
    { persist = true, speak = true, syncCloud = true, updateQuote = true, silent = false } = {}
  ) {
    if (!window.EchidnaWardrobe || !itemId) return null;
    const item = await window.EchidnaWardrobe.activateWardrobeItem(itemId, { persist });
    if (!item) return null;

    activeWardrobeId = item.id;
    isShocked = false;
    cancelShockRecovery();

    const useLive2DSkin = Boolean(live2dSupported && isLive2DSupportedOutfit(item.id));
    const useTransparentSceneBackdrop = Boolean(!useLive2DSkin && item.transparentSprite);
    let switchedLive2D = false;

    if (useLive2DSkin) {
      // Keep the current time-slot animated MP4 backdrop alive behind the Live2D skin
      const sceneTarget = getEffectiveScene();
      const sceneOutfits = window.EchidnaWardrobe.getOutfits();
      const sceneOutfit =
        sceneOutfits.find((o) => !o.isEasterEgg && o.timeSlot === sceneTarget) || sceneOutfits[0];
      syncLive2DBackdrop(sceneTarget, sceneOutfit);

      live2dPreferred = true;
      saveLive2DPreference(true);
      switchedLive2D = await enableLive2DMode({ silent: true, outfitId: item.id });
      if (switchedLive2D && window.EchidnaLive2D && window.EchidnaLive2D.isReady()) {
        window.EchidnaLive2D.triggerExpression('smile', 2600, 0.48);
      }
    } else if (live2dActive) {
      // Smoothly switch to static/transparent exhibition mode for non-rigged outfits
      disableLive2DMode({ silent: true });
    }

    if (useTransparentSceneBackdrop) {
      // Overlay the transparent RGBA cutout sprite directly on top of the live MP4 time-slot backdrop
      const sceneTarget = getEffectiveScene();
      const sceneOutfits = window.EchidnaWardrobe.getOutfits();
      const sceneOutfit =
        sceneOutfits.find((o) => !o.isEasterEgg && o.timeSlot === sceneTarget) || sceneOutfits[0];
      syncLive2DBackdrop(sceneTarget, sceneOutfit);
    }

    updateTransparentWardrobeStageClass();
    syncLive2DBackdropVideoState();

    const statusTag = document.getElementById('statusTag');
    if (statusTag) {
      statusTag.textContent = item.statusLabel || item.name || '更衣室';
      statusTag.className = 'text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-400/25 text-emerald-100 font-semibold';
    }

    if (switchedLive2D || useTransparentSceneBackdrop) {
      document.querySelectorAll('.scene-pill').forEach((btn) => {
        const m = btn.getAttribute('data-scene-mode');
        if (m === sceneMode) {
          btn.classList.add('bg-white', 'text-slate-900', 'shadow-sm');
          btn.classList.remove('text-white/85', 'hover:bg-white/15');
        } else {
          btn.classList.remove('bg-white', 'text-slate-900', 'shadow-sm');
          btn.classList.add('text-white/85', 'hover:bg-white/15');
        }
      });
    } else {
      document.querySelectorAll('.scene-pill').forEach((btn) => {
        btn.classList.remove('bg-white', 'text-slate-900', 'shadow-sm');
        btn.classList.add('text-white/85', 'hover:bg-white/15');
      });
    }

    if (updateQuote && item.quote) {
      hasUserSwitchedDialogue = true;
      isShowingWeatherGreeting = false;
      const jpEl = document.getElementById('jpLine');
      const zhEl = document.getElementById('zhLine');
      const counterEl = document.getElementById('lineCounter');
      if (jpEl) jpEl.textContent = item.quote.jp || '';
      if (zhEl) zhEl.textContent = item.quote.zh || '';
      if (counterEl) counterEl.textContent = switchedLive2D ? 'Live2D' : '更衣室';
      if (speak && aiConfig.autoSpeak && !isMuted) {
        playCurrentVoice(item.quote.jp);
      } else {
        stopVoicePlayback(true);
      }
    }

    updateWardrobeIndicatorUI();
    if (syncCloud) {
      syncStateToCloud(true);
    }
    if (!silent) {
      showToast(switchedLive2D ? `已換裝（Live2D）：${item.name}` : `已換裝：${item.name}`);
    }
    return item;
  }

  async function restoreAutoHomeMode({ persist = true, syncCloud = true, refreshDialogue = true, silent = false } = {}) {
    activeWardrobeId = null;
    if (window.EchidnaWardrobe) {
      window.EchidnaWardrobe.clearWardrobeSelection({ persist });
    }
    if (!VALID_SCENE_MODES.has(sceneMode)) {
      sceneMode = 'day';
    }
    isShocked = false;
    cancelShockRecovery();
    updateTransparentWardrobeStageClass();
    updateSceneVisuals(refreshDialogue);
    updateWardrobeIndicatorUI();

    if (live2dSupported && window.EchidnaLive2D && window.EchidnaLive2D.isSupported()) {
      live2dPreferred = true;
      saveLive2DPreference(true);
      await enableLive2DMode({ silent: true, outfitId: 'default' });
    }
    if (syncCloud) {
      syncStateToCloud(true);
    }
    if (!silent) {
      showToast('已恢復預設造型');
    }
  }

  function getEffectiveScene() {
    if (isShocked) return 'shock';
    if (activePanel) return 'study';
    return VALID_SCENE_MODES.has(sceneMode) ? sceneMode : 'day';
  }

  function updateSceneVisuals(forceDialogueRefresh = false) {
    // Keep selected Wardrobe outfit displayed unless shock easter egg or work drawer is open
    if (activeWardrobeId && !isShocked && !activePanel && window.EchidnaWardrobe) {
      const currentItem = window.EchidnaWardrobe.getActiveWardrobeItem();
      if (currentItem) {
        if ((live2dActive && isLive2DSupportedOutfit(activeWardrobeId)) || currentItem.transparentSprite) {
          // Live2D skin or transparent RGBA sprite is active: keep outfit foreground & switch animated MP4 backdrop!
          if (currentItem.transparentSprite && !live2dActive) {
            window.EchidnaWardrobe.activateWardrobeItem(activeWardrobeId, { persist: false });
          }
          const target = getEffectiveScene();
          const sceneOutfits = window.EchidnaWardrobe.getOutfits();
          const sceneOutfit =
            sceneOutfits.find((o) => !o.isEasterEgg && o.timeSlot === target) || sceneOutfits[0];
          syncLive2DBackdrop(target, sceneOutfit);
          updateTransparentWardrobeStageClass();
          syncLive2DBackdropVideoState();
          document.querySelectorAll('.scene-pill').forEach((btn) => {
            const m = btn.getAttribute('data-scene-mode');
            if (m === sceneMode) {
              btn.classList.add('bg-white', 'text-slate-900', 'shadow-sm');
              btn.classList.remove('text-white/85', 'hover:bg-white/15');
            } else {
              btn.classList.remove('bg-white', 'text-slate-900', 'shadow-sm');
              btn.classList.add('text-white/85', 'hover:bg-white/15');
            }
          });
        } else {
          window.EchidnaWardrobe.activateWardrobeItem(activeWardrobeId, { persist: false });
          updateTransparentWardrobeStageClass();
          syncLive2DBackdropVideoState();
        }
        const statusTag = document.getElementById('statusTag');
        if (statusTag) {
          statusTag.textContent = currentItem.statusLabel || currentItem.name || '更衣室';
          statusTag.className = 'text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-400/25 text-emerald-100 font-semibold';
        }
        updateWardrobeIndicatorUI();
        if (forceDialogueRefresh) {
          renderCurrentDialogue(false);
        }
        return;
      }
    }

    updateTransparentWardrobeStageClass();

    const target = getEffectiveScene();
    const activeOutfit = window.EchidnaWardrobe
      ? window.EchidnaWardrobe.activateScene(target)
      : null;

    syncLive2DBackdrop(target, activeOutfit);
    syncLive2DBackdropVideoState();

    const statusTag = document.getElementById('statusTag');
    if (statusTag) {
      statusTag.textContent = (activeOutfit && activeOutfit.statusLabel) || STATUS_LABELS[target] || '待機中';
      statusTag.className =
        target === 'shock'
          ? 'text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500/35 text-rose-100 font-semibold'
          : target === 'study'
          ? 'text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400/25 text-amber-100 font-medium'
          : 'text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 font-medium';
    }

    document.querySelectorAll('.scene-pill').forEach((btn) => {
      const m = btn.getAttribute('data-scene-mode');
      if (m === sceneMode) {
        btn.classList.add('bg-white', 'text-slate-900', 'shadow-sm');
        btn.classList.remove('text-white/85', 'hover:bg-white/15');
      } else {
        btn.classList.remove('bg-white', 'text-slate-900', 'shadow-sm');
        btn.classList.add('text-white/85', 'hover:bg-white/15');
      }
    });

    if (forceDialogueRefresh) {
      renderCurrentDialogue(false);
    }
  }

  function renderCurrentDialogue(advance = false) {
    ensureDailyDeckFresh();
    isShowingWeatherGreeting = false;
    const scene = getEffectiveScene();
    const pool = dialogues[scene] || dialogues.day || FALLBACK_DIALOGUES.day;
    if (!dailyDeck.orders[scene] || dailyDeck.orders[scene].length !== pool.length) {
      dailyDeck.orders[scene] = createShuffledIndices(pool.length);
      dailyDeck.cursors[scene] = 0;
    }
    if (advance) {
      dailyDeck.cursors[scene] = (dailyDeck.cursors[scene] + 1) % pool.length;
      saveDailyDeck();
    }
    const cursor = dailyDeck.cursors[scene] % pool.length;
    const idx = dailyDeck.orders[scene][cursor];
    const item = pool[idx];
    document.getElementById('jpLine').textContent = item.jp;
    document.getElementById('zhLine').textContent = item.zh;
    const counterEl = document.getElementById('lineCounter');
    if (counterEl) {
      counterEl.textContent = `${String(cursor + 1).padStart(2, '0')}/${pool.length}`;
    }
    stopVoicePlayback(true);
  }

  // =========================================================
  // 3. Shock Easter Egg & Outfit Click Interaction
  // =========================================================
  let shockMinTimer = null;
  let shockMaxTimer = null;
  let shockAfterVoiceTimer = null;
  let shockRecoveryState = null;

  function cancelShockRecovery() {
    if (shockTimer) {
      clearTimeout(shockTimer);
      shockTimer = null;
    }
    if (shockMinTimer) {
      clearTimeout(shockMinTimer);
      shockMinTimer = null;
    }
    if (shockMaxTimer) {
      clearTimeout(shockMaxTimer);
      shockMaxTimer = null;
    }
    if (shockAfterVoiceTimer) {
      clearTimeout(shockAfterVoiceTimer);
      shockAfterVoiceTimer = null;
    }
    shockRecoveryState = null;
  }

  function finishShockRecoveryNow() {
    const state = shockRecoveryState;
    cancelShockRecovery();
    if (window.EchidnaLive2D) {
      window.EchidnaLive2D.clearTemporaryExpression();
    }
    if (!isShocked) return;
    isShocked = false;
    updateSceneVisuals(Boolean(state && state.refreshDialogueAfter));
  }

  function tryCompleteShockRecovery() {
    if (!shockRecoveryState || !isShocked) return;
    if (shockRecoveryState.minElapsed && shockRecoveryState.voiceDone) {
      if (shockAfterVoiceTimer) clearTimeout(shockAfterVoiceTimer);
      shockAfterVoiceTimer = setTimeout(() => {
        finishShockRecoveryNow();
      }, 950);
    }
  }

  function notifyShockVoiceEnded() {
    if (!shockRecoveryState) return;
    shockRecoveryState.voiceDone = true;
    tryCompleteShockRecovery();
  }

  function scheduleShockRecovery({ refreshDialogueAfter = true, waitForVoice = true, minMs = 3200, maxMs = 45000 } = {}) {
    cancelShockRecovery();
    const shouldWaitVoice = Boolean(waitForVoice && !isMuted);
    shockRecoveryState = {
      refreshDialogueAfter,
      minElapsed: false,
      voiceDone: !shouldWaitVoice
    };

    shockMinTimer = setTimeout(() => {
      if (!shockRecoveryState) return;
      shockRecoveryState.minElapsed = true;
      tryCompleteShockRecovery();
    }, shouldWaitVoice ? minMs : 5200);

    // Generous safety ceiling so the stage can never get stuck if audio events fail to fire
    shockMaxTimer = setTimeout(() => {
      finishShockRecoveryNow();
    }, maxMs);
  }

  function triggerShockEasterEgg(clientX, clientY) {
    hasUserSwitchedDialogue = true;
    isShowingWeatherGreeting = false;
    cancelShockRecovery();
    if (activePanel) closeDrawer();

    // Future wardrobe hook: if current outfit has spinOnClick enabled, play spin
    if (window.EchidnaWardrobe && window.EchidnaWardrobe.triggerSpinIfEnabled()) {
      showToast('服裝旋轉展示！');
    }

    const stage = document.getElementById('stage');
    if (clientX && clientY) {
      const rect = stage.getBoundingClientRect();
      const ripple = document.createElement('span');
      ripple.className = 'poke-ripple';
      ripple.style.left = (clientX - rect.left) + 'px';
      ripple.style.top = (clientY - rect.top) + 'px';
      stage.appendChild(ripple);
      setTimeout(() => ripple.remove(), 600);
    }

    stage.classList.remove('shock-shake');
    void stage.offsetWidth;
    stage.classList.add('shock-shake');

    // In Live2D mode, tapping Echidna's face/head triggers alternating smile & surprised reactions
    if (live2dActive && window.EchidnaLive2D && window.EchidnaLive2D.isReady()) {
      const reaction = window.EchidnaLive2D.reactToTap(clientX, clientY, 'auto');
      if (reaction && reaction.expression === 'smile') {
        isShocked = false;
        const quote = LIVE2D_SMILE_QUOTES[live2dSmileCursor % LIVE2D_SMILE_QUOTES.length];
        live2dSmileCursor += 1;
        document.getElementById('jpLine').textContent = quote.jp;
        document.getElementById('zhLine').textContent = quote.zh;
        const counterEl = document.getElementById('lineCounter');
        if (counterEl) counterEl.textContent = '微笑';
        const statusTag = document.getElementById('statusTag');
        if (statusTag) {
          statusTag.textContent = '心情愉快';
          statusTag.className = 'text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-400/25 text-emerald-100 font-medium';
        }
        window.EchidnaLive2D.triggerExpression('smile', 0, 0.72);
        playCurrentVoice(quote.jp, {
          onEnded: () => {
            setTimeout(() => {
              if (!isShocked) {
                window.EchidnaLive2D?.clearTemporaryExpression();
                updateSceneVisuals(false);
              }
            }, 900);
          }
        });
        showToast('互動彩蛋：艾姬多娜露出了溫柔微笑！');
        return;
      }
      // Surprised reaction with physics sway
      window.EchidnaLive2D.triggerExpression('surprised', 0, 1.05);
    }

    isShocked = true;
    updateSceneVisuals(false);
    renderCurrentDialogue(true);
    scheduleShockRecovery({ refreshDialogueAfter: true, waitForVoice: true });
    playCurrentVoice(null, { onEnded: notifyShockVoiceEnded });
    showToast(live2dActive ? '互動彩蛋：驚訝晃動反應！' : '觸發彩蛋：大驚噴茶飛書！');
  }

  // =========================================================
  // 4. Live Clock, Taipei Weather & Daily Weather Outfit Greeting
  // =========================================================
  const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

  function tickClock() {
    const now = new Date();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    const w = WEEKDAYS[now.getDay()];
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');

    document.getElementById('dateLabel').textContent = `${m}月${d}日・${w}`;
    document.getElementById('clockHM').textContent = `${hh}:${mm}`;
    document.getElementById('clockSec').textContent = ss;
  }

  function decodeWeatherCode(code) {
    if (code === 0) return '晴朗';
    if (code <= 2) return '晴時多雲';
    if (code === 3) return '多雲';
    if (code <= 48) return '有霧';
    if (code <= 57) return '毛毛雨';
    if (code <= 67) return '陣雨';
    if (code <= 77) return '降雪';
    if (code <= 82) return '驟雨';
    return '雷陣雨';
  }

  function mapWeatherCodeToTag(code) {
    if (code === 0) return 'clear';
    if (code <= 2) return 'partly-cloudy';
    if (code === 3) return 'cloudy';
    if (code <= 48) return 'fog';
    if (code <= 77) return 'rain';
    return 'rain';
  }

  function getTimeSalutation() {
    const h = new Date().getHours();
    if (h >= 5 && h < 11) return { jp: 'おはよう。', zh: '早安。' };
    if (h >= 11 && h < 17) return { jp: 'こんにちは。', zh: '午安。' };
    return { jp: 'こんばんは。', zh: '晚安。' };
  }

  function buildWeatherOutfitTemplate(weather) {
    const curTemp = Number.isFinite(weather?.curTemp) ? weather.curTemp : 21;
    const tMin = Number.isFinite(weather?.tMin) ? weather.tMin : curTemp - 3;
    const tMax = Number.isFinite(weather?.tMax) ? weather.tMax : curTemp + 4;
    const rain = Number.isFinite(weather?.rain) ? weather.rain : 20;
    const desc = weather?.desc || '多雲';
    const swing = Math.max(0, tMax - tMin);
    const isRainyNow = weather?.weatherTag === 'rain';
    const sal = getTimeSalutation();

    let outfitJp = '';
    let outfitZh = '';

    if (curTemp <= 14) {
      outfitJp = `今の台北は${curTemp}度とかなり冷え込んでいるよ。厚手のコートとマフラーでしっかり防寒していきなよ。`;
      outfitZh = `現在台北只有 ${curTemp}°（${desc}，今日 ${tMin}~${tMax}°），相當寒冷呢。記得穿上厚大衣或羽絨外套搭配圍巾做好保暖。`;
    } else if (curTemp <= 19) {
      outfitJp = `今の台北は${curTemp}度で肌寒いね。長袖ニットに防風ジャケットを羽織っていくと安心だよ。`;
      outfitZh = `現在台北 ${curTemp}°（${desc}，今日 ${tMin}~${tMax}°），偏涼喔。建議穿長袖針織或衛衣，外搭一件防風外套最剛好。`;
    } else if (curTemp <= 24) {
      outfitJp = `今の台北は${curTemp}度と過ごしやすい気候だよ。軽めのシャツに薄手の羽織りがあるとちょうどいいね。`;
      outfitZh = `現在台北 ${curTemp}°（${desc}，今日 ${tMin}~${tMax}°），氣溫舒適微涼。穿輕薄長袖或襯衫再配一件薄外套就很俐落。`;
    } else if (curTemp <= 28) {
      outfitJp = `今の台北は${curTemp}度で暖かいね。風通しのいい半袖や薄手のシャツが快適だよ。`;
      outfitZh = `現在台北 ${curTemp}°（${desc}，今日 ${tMin}~${tMax}°），天氣偏暖。穿透氣短袖或輕薄襯衫出門會很舒服。`;
    } else {
      outfitJp = `今の台北は${curTemp}度とかなり暑いよ。涼しい服装にして、日差し対策と水分補給を忘れないでね。`;
      outfitZh = `現在台北高達 ${curTemp}°（${desc}，今日 ${tMin}~${tMax}°），相當炎熱喔。建議穿涼爽透氣衣物，並注意防曬與補充水分。`;
    }

    let swingJp = '';
    let swingZh = '';
    if (swing >= 7) {
      swingJp = `今日は寒暖差が${swing}度もあるから、脱ぎ着しやすい重ね着がおすすめさ。`;
      swingZh = `今天日夜溫差高達 ${swing}°，強烈建議採用方便穿脫的洋蔥式穿搭。`;
    }

    let rainJp = '';
    let rainZh = '';
    if (rain >= 50 || isRainyNow) {
      rainJp = `降水確率は${rain}パーセントだから、出かける時は絶対に傘を忘れないでね。`;
      rainZh = `降雨機率達 ${rain}%，出門一定要記得帶傘，別淋濕了喔。`;
    } else if (rain >= 30) {
      rainJp = `降水確率が${rain}パーセントほどあるし、念のため折りたたみ傘を鞄に入れておくと安心だよ。`;
      rainZh = `降雨機率約 ${rain}%，建議在包包放一把摺疊傘以備不時之需。`;
    } else {
      rainJp = `降水確率は${rain}パーセントと低いから、傘はなくても大丈夫そうだね。`;
      rainZh = `降雨機率僅 ${rain}%，今天應該不必帶傘，可以輕鬆出門。`;
    }

    return {
      jp: `${sal.jp}${outfitJp}${swingJp}${rainJp}`,
      zh: `${sal.zh}${outfitZh}${swingZh}${rainZh}`
    };
  }

  function loadCachedWeatherGreeting(todayKey) {
    try {
      const raw = localStorage.getItem(WEATHER_OUTFIT_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === todayKey && parsed.jp && parsed.zh) {
        return parsed;
      }
    } catch (_e) {}
    return null;
  }

  function saveCachedWeatherGreeting(entry) {
    try {
      localStorage.setItem(WEATHER_OUTFIT_CACHE_KEY, JSON.stringify(entry));
    } catch (_e) {}
  }

  function markWeatherGreetingSeen(todayKey) {
    try {
      localStorage.setItem(WEATHER_GREETING_SEEN_KEY, todayKey);
    } catch (_e) {}
  }

  function displayWeatherOutfitGreeting(entry) {
    if (!entry || !entry.jp || !entry.zh) return;
    isShowingWeatherGreeting = true;
    document.getElementById('jpLine').textContent = entry.jp;
    document.getElementById('zhLine').textContent = entry.zh;
    const counterEl = document.getElementById('lineCounter');
    if (counterEl) counterEl.textContent = '穿搭';
    stopVoicePlayback(true);
  }

  async function enhanceWeatherGreetingWithGemini(weather, todayKey) {
    if (weatherGeminiInFlight || !weather) return;
    const existing = loadCachedWeatherGreeting(todayKey);
    if (existing && existing.source === 'gemini') return;

    const useLocalKey = Boolean(aiConfig.apiKey);
    const useServerProxy = !useLocalKey && Boolean(currentUser && serverGeminiEnabled);
    if (!useLocalKey && !useServerProxy) return;

    weatherGeminiInFlight = true;
    const swing = Math.max(0, weather.tMax - weather.tMin);
    const sysPrompt = `你是《Re:從零開始的異世界生活》的強欲魔女「艾姬多娜（Echidna）」，同時是使用者專屬個人助理。
語氣聰明優雅、帶點神秘與關心，日文稱呼對方「君」、自稱「私」。
請嚴格只回傳 JSON：{"jp":"1到2句自然日文天氣穿著與帶傘建議（適合日文語音朗讀，不要加括號動作描寫）","zh":"對應的繁體中文翻譯（1到2句）","mood":"auto"}。`;
    const userPrompt = `今天是 ${todayKey}，台北即時天氣：目前 ${weather.curTemp}°C（${weather.desc}），今日氣溫 ${weather.tMin}~${weather.tMax}°C（溫差 ${swing}°C），降雨機率 ${weather.rain}%。請用艾姬多娜的口吻給出今日第一則問候，包含具體的穿著建議（若溫差大提醒洋蔥式穿搭）與是否要帶傘的提醒。`;

    try {
      const result = await callGeminiJson({
        systemInstruction: sysPrompt,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        useLocalKey,
        useServerProxy,
        silent: true
      });
      if (result && result.jp && result.zh) {
        const enhanced = {
          date: todayKey,
          jp: result.jp,
          zh: result.zh,
          source: 'gemini',
          temp: weather.curTemp,
          tMin: weather.tMin,
          tMax: weather.tMax,
          rain: weather.rain,
          desc: weather.desc
        };
        saveCachedWeatherGreeting(enhanced);
        if (isShowingWeatherGreeting && !hasUserSwitchedDialogue && !isAiBusy && !isPlayingVoice) {
          displayWeatherOutfitGreeting(enhanced);
        }
      }
    } catch (_err) {
      // Built-in template greeting is already displayed; silently keep it
    } finally {
      weatherGeminiInFlight = false;
    }
  }

  function applyDailyWeatherGreetingIfNeeded(weather, forceUpdateDisplay = false) {
    const todayKey = getTodayDateKey();
    if (!isFirstOpenToday && !forceUpdateDisplay) return;
    if (hasUserSwitchedDialogue && !forceUpdateDisplay) return;

    const cached = loadCachedWeatherGreeting(todayKey);
    if (cached && !forceUpdateDisplay) {
      displayWeatherOutfitGreeting(cached);
      markWeatherGreetingSeen(todayKey);
      if (cached.source !== 'gemini' && weather) {
        enhanceWeatherGreetingWithGemini(weather, todayKey);
      }
      return;
    }

    const template = buildWeatherOutfitTemplate(weather);
    const entry = {
      date: todayKey,
      jp: template.jp,
      zh: template.zh,
      source: 'template',
      temp: weather?.curTemp ?? null,
      tMin: weather?.tMin ?? null,
      tMax: weather?.tMax ?? null,
      rain: weather?.rain ?? null,
      desc: weather?.desc || ''
    };
    saveCachedWeatherGreeting(entry);
    displayWeatherOutfitGreeting(entry);
    markWeatherGreetingSeen(todayKey);

    if (weather) {
      enhanceWeatherGreetingWithGemini(weather, todayKey);
    }
  }

  async function fetchTaipeiWeather(showFeedback = false) {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=25.033&longitude=121.5654&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTaipei&forecast_days=2';
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const curTemp = Math.round(data.current.temperature_2m);
      const desc = decodeWeatherCode(data.current.weather_code);
      const weatherTag = mapWeatherCodeToTag(data.current.weather_code);
      const tMin = Math.round(data.daily.temperature_2m_min[0]);
      const tMax = Math.round(data.daily.temperature_2m_max[0]);
      const rain = data.daily.precipitation_probability_max[0] ?? 10;
      const tmMin = Math.round(data.daily.temperature_2m_min[1]);
      const tmMax = Math.round(data.daily.temperature_2m_max[1]);

      latestWeather = { curTemp, desc, weatherTag, tMin, tMax, rain, tmMin, tmMax };

      if (window.EchidnaWardrobe) {
        window.EchidnaWardrobe.setWeatherTag(weatherTag);
      }

      document.getElementById('weatherTemp').textContent = `${curTemp}°`;
      document.getElementById('weatherDesc').textContent = desc;
      document.getElementById('weatherSub').textContent = `今日 ${tMin}~${tMax}°・降雨 ${rain}%・明日 ${tmMin}~${tmMax}°`;

      if (isFirstOpenToday && !hasUserSwitchedDialogue) {
        applyDailyWeatherGreetingIfNeeded(latestWeather, false);
      } else if (showFeedback && isShowingWeatherGreeting) {
        applyDailyWeatherGreetingIfNeeded(latestWeather, true);
      }

      if (showFeedback) showToast('已更新台北即時天氣');
    } catch (_err) {
      if (isFirstOpenToday && !hasUserSwitchedDialogue && !isShowingWeatherGreeting) {
        applyDailyWeatherGreetingIfNeeded(
          { curTemp: 20, desc: '多雲', weatherTag: 'cloudy', tMin: 17, tMax: 24, rain: 20 },
          false
        );
      }
      if (showFeedback) showToast('目前使用離線天氣資訊');
    }
  }

  // =========================================================
  // 5. Voice Synthesis (Gemini 3.8 AI Japanese TTS + Browser Fallback) & Music Box BGM
  // =========================================================
  let isMuted = loadVoiceMutedPreference();
  let isPlayingVoice = false;
  let voiceSessionCounter = 0;
  let voiceProgressTimer = null;
  let voiceFallbackTimeout = null;
  let ttsAudioEl = null;
  let ttsAbortController = null;
  const ttsAudioCache = new Map(); // cacheKey -> objectUrl (max 60 clips)
  const MAX_TTS_CACHE = 60;

  function updateMuteButtonUI() {
    const btn = document.getElementById('muteBtn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    btn.setAttribute('aria-label', isMuted ? '語音開關（目前已關閉）' : '語音開關（目前已開啟）');
    btn.title = isMuted ? '目前語音已關閉（點擊開啟語音）' : '目前語音已開啟（點擊靜音）';
    btn.innerHTML = isMuted
      ? '<i data-lucide="volume-x" class="w-4 h-4 text-rose-500"></i>'
      : '<i data-lucide="volume-2" class="w-4 h-4"></i>';
    refreshIcons(btn);
  }

  function refreshIcons(root) {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try {
        window.lucide.createIcons(root ? { root } : undefined);
      } catch (_e) {}
    }
  }

  function setVoiceUI(playing, progressPct = null, loading = false) {
    isPlayingVoice = playing || loading;
    const btn = document.getElementById('voicePlayBtn');
    if (btn) {
      btn.innerHTML = loading
        ? '<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i>'
        : playing
        ? '<i data-lucide="pause" class="w-3.5 h-3.5 fill-current"></i>'
        : '<i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>';
      refreshIcons(btn);
    }
    if (progressPct !== null) {
      const bar = document.getElementById('voiceProgress');
      if (bar) bar.style.width = progressPct + '%';
    }
  }

  function stopVoicePlayback(resetBar = true) {
    voiceSessionCounter++;
    if (ttsAbortController) {
      try {
        ttsAbortController.abort();
      } catch (_e) {}
      ttsAbortController = null;
    }
    if (ttsAudioEl) {
      try {
        ttsAudioEl.onended = null;
        ttsAudioEl.onerror = null;
        ttsAudioEl.ontimeupdate = null;
        ttsAudioEl.pause();
        ttsAudioEl.currentTime = 0;
      } catch (_e) {}
      ttsAudioEl = null;
    }
    if (voiceProgressTimer) {
      clearInterval(voiceProgressTimer);
      voiceProgressTimer = null;
    }
    if (voiceFallbackTimeout) {
      clearTimeout(voiceFallbackTimeout);
      voiceFallbackTimeout = null;
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_e) {}
    }
    if (window.EchidnaLive2D) {
      window.EchidnaLive2D.stopSpeechLipSync();
    }
    setVoiceUI(false, resetBar ? 0 : null, false);
  }

  // Split long Japanese lines at natural sentence boundaries so neither Gemini TTS nor
  // Chrome Web Speech API ever truncates long utterances, while speeding up first audio.
  function splitIntoSpeechChunks(text, maxChunkLen = 58) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (clean.length <= maxChunkLen) return [clean];

    const rawSentences = clean.match(/[^。！？!?.\n]+[。！？!?.\n]*/g) || [clean];
    const expanded = [];
    rawSentences.forEach((raw) => {
      const s = raw.trim();
      if (!s) return;
      if (s.length <= maxChunkLen + 14) {
        expanded.push(s);
        return;
      }
      // Split extra-long single sentences gently at Japanese/Chinese commas
      const clauses = s.match(/[^、，,]+[、，,]*/g) || [s];
      let buf = '';
      clauses.forEach((c) => {
        if (buf && buf.length + c.length > maxChunkLen) {
          expanded.push(buf.trim());
          buf = c;
        } else {
          buf += c;
        }
      });
      if (buf.trim()) expanded.push(buf.trim());
    });

    // Merge consecutive short sentences up to maxChunkLen for smooth natural cadence
    const chunks = [];
    let current = '';
    expanded.forEach((seg) => {
      if (current && current.length + seg.length > maxChunkLen) {
        chunks.push(current);
        current = seg;
      } else {
        current += seg;
      }
    });
    if (current) chunks.push(current);
    return chunks.length ? chunks : [clean];
  }

  function base64ToUint8Array(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function extractPcmFromWavBytes(bytes) {
    if (bytes.byteLength < 44) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const readTag = (offset) =>
      String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3)
      );
    if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') return null;

    let offset = 12;
    while (offset + 8 <= bytes.byteLength) {
      const id = readTag(offset);
      const size = view.getUint32(offset + 4, true);
      if (id === 'data') {
        const end = Math.min(bytes.byteLength, offset + 8 + size);
        return {
          sampleRate: view.getUint32(24, true) || 24000,
          numChannels: view.getUint16(22, true) || 1,
          bitsPerSample: view.getUint16(34, true) || 16,
          pcm: bytes.subarray(offset + 8, end)
        };
      }
      offset += 8 + size + (size % 2);
    }
    return null;
  }

  function wrapPcmBytesAsWavBlob(pcmBytes, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
    const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
    const blockAlign = numChannels * (bitsPerSample / 8);
    const dataSize = pcmBytes.byteLength;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    new Uint8Array(buffer, 44).set(pcmBytes);
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function concatUint8Arrays(arrays) {
    const total = arrays.reduce((sum, a) => sum + a.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    arrays.forEach((a) => {
      out.set(a, offset);
      offset += a.byteLength;
    });
    return out;
  }

  function buildPlayableAudioBlob(audioParts) {
    if (!Array.isArray(audioParts) || audioParts.length === 0) {
      throw new Error('無有效音訊資料');
    }

    const firstMime = String(audioParts[0].mimeType || 'audio/wav').toLowerCase();
    const byteArrays = audioParts.map((p) => base64ToUint8Array(p.audioBase64));

    if (firstMime.includes('l16') || firstMime.includes('pcm')) {
      const rateMatch = firstMime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const mergedPcm = byteArrays.length === 1 ? byteArrays[0] : concatUint8Arrays(byteArrays);
      return wrapPcmBytesAsWavBlob(mergedPcm, sampleRate, 1, 16);
    }

    if (byteArrays.length > 1) {
      const parsedWavs = byteArrays.map(extractPcmFromWavBytes);
      if (parsedWavs.every(Boolean)) {
        const mergedPcm = concatUint8Arrays(parsedWavs.map((w) => w.pcm));
        return wrapPcmBytesAsWavBlob(
          mergedPcm,
          parsedWavs[0].sampleRate,
          parsedWavs[0].numChannels,
          parsedWavs[0].bitsPerSample
        );
      }
    }

    return new Blob([byteArrays[0]], { type: audioParts[0].mimeType || 'audio/wav' });
  }

  function extractInlineAudioPartsFromGemini(jsonRes) {
    const parts = jsonRes?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return [];
    const results = [];
    for (const part of parts) {
      const inline = part?.inlineData || part?.inline_data;
      if (inline && typeof inline.data === 'string' && inline.data.length > 0) {
        results.push({
          audioBase64: inline.data,
          mimeType: inline.mimeType || inline.mime_type || 'audio/wav'
        });
      }
    }
    return results;
  }

  function cacheTtsAudioUrl(key, url) {
    if (ttsAudioCache.size >= MAX_TTS_CACHE) {
      const oldestKey = ttsAudioCache.keys().next().value;
      const oldestUrl = ttsAudioCache.get(oldestKey);
      ttsAudioCache.delete(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch (_e) {}
      }
    }
    ttsAudioCache.set(key, url);
  }

  function getTtsStylePrompt(styleId) {
    const found = TTS_STYLES.find((s) => s.id === styleId);
    return found ? found.prompt : TTS_STYLES[0].prompt;
  }

  async function synthesizeGeminiTtsChunk(text, { voice, styleId, apiKeyOverride, signal }) {
    const stylePrompt = getTtsStylePrompt(styleId);
    const cacheKey = `${voice}|${styleId}|${text}`;
    if (ttsAudioCache.has(cacheKey)) {
      return { objectUrl: ttsAudioCache.get(cacheKey), cached: true };
    }

    const activeKey = (typeof apiKeyOverride === 'string' ? apiKeyOverride : aiConfig.apiKey || '').trim();
    const useLocalKey = Boolean(activeKey);
    const useServerProxy = !useLocalKey && Boolean(currentUser && serverGeminiEnabled);

    if (!useLocalKey && !useServerProxy) {
      throw Object.assign(new Error('NO_GEMINI_KEY'), { code: 'NO_GEMINI_KEY' });
    }

    let audioParts = [];
    let usedModel = TTS_FALLBACK_MODELS[0];

    if (useServerProxy) {
      const idToken = await window.EchidnaCloud.getIdToken();
      if (!idToken) throw new Error('UNAUTHENTICATED');
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({ text, voice, style: stylePrompt }),
        signal
      });
      const jsonRes = await res.json().catch(() => ({}));
      if (!res.ok || !jsonRes.audioBase64) {
        throw new Error(jsonRes?.message || jsonRes?.error || `HTTP ${res.status}`);
      }
      audioParts = [{ audioBase64: jsonRes.audioBase64, mimeType: jsonRes.mimeType || 'audio/wav' }];
      usedModel = jsonRes.usedModel || usedModel;
    } else {
      let lastErr = null;
      for (let i = 0; i < TTS_FALLBACK_MODELS.length; i++) {
        const candidateModel = TTS_FALLBACK_MODELS[i];
        const isLegacy25 = candidateModel.startsWith('gemini-2.5-');
        const payloads = isLegacy25
          ? [
              {
                contents: [{ role: 'user', parts: [{ text }] }],
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }
                  }
                }
              }
            ]
          : [
              {
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text,
                        ...(stylePrompt ? { speechMetadata: { style: stylePrompt } } : {})
                      }
                    ]
                  }
                ],
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    languageCode: 'ja-JP',
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }
                  }
                }
              },
              {
                contents: [{ role: 'user', parts: [{ text }] }],
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }
                  }
                }
              }
            ];

        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;

        for (let pIdx = 0; pIdx < payloads.length; pIdx++) {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': activeKey
            },
            body: JSON.stringify(payloads[pIdx]),
            signal
          });
          const jsonRes = await res.json().catch(() => ({}));
          if (res.ok) {
            const extracted = extractInlineAudioPartsFromGemini(jsonRes);
            if (extracted.length > 0) {
              audioParts = extracted;
              usedModel = candidateModel;
              break;
            }
            lastErr = new Error('語音模型未回傳音訊');
            break;
          }
          const errMsg = jsonRes?.error?.message || `HTTP ${res.status}`;
          lastErr = new Error(errMsg);
          if (res.status === 400 && pIdx + 1 < payloads.length) {
            continue;
          }
          const isRetryable =
            [404, 429, 500, 502, 503, 504].includes(res.status) ||
            /high demand|overloaded|unavailable|quota|rate|resource_exhausted|not found/i.test(errMsg);
          if (!isRetryable) {
            throw lastErr;
          }
          break;
        }

        if (audioParts.length > 0) break;
      }

      if (audioParts.length === 0) {
        throw lastErr || new Error('Gemini 語音模型暫時忙碌');
      }
    }

    const blob = buildPlayableAudioBlob(audioParts);
    const objectUrl = URL.createObjectURL(blob);
    cacheTtsAudioUrl(cacheKey, objectUrl);
    return { objectUrl, usedModel, cached: false };
  }

  function playSingleAudioUrl(objectUrl, sessionId, chunkIndex, totalChunks, chunkText = '') {
    return new Promise((resolve, reject) => {
      if (sessionId !== voiceSessionCounter) {
        resolve({ aborted: true });
        return;
      }
      const audio = new Audio(objectUrl);
      ttsAudioEl = audio;
      setVoiceUI(true, Math.max(8, Math.round((chunkIndex / totalChunks) * 100)), false);

      audio.onplay = () => {
        if (sessionId !== voiceSessionCounter || ttsAudioEl !== audio) return;
        if (window.EchidnaLive2D && chunkText) {
          window.EchidnaLive2D.startSpeechLipSync({
            text: chunkText,
            rate: 1.0,
            audioEl: audio
          });
        }
      };

      audio.ontimeupdate = () => {
        if (sessionId !== voiceSessionCounter || ttsAudioEl !== audio) return;
        if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
          const chunkRatio = Math.min(1, audio.currentTime / audio.duration);
          const pct = Math.min(100, Math.round(((chunkIndex + chunkRatio) / totalChunks) * 100));
          const bar = document.getElementById('voiceProgress');
          if (bar) bar.style.width = pct + '%';
        }
      };

      audio.onended = () => {
        if (ttsAudioEl === audio) ttsAudioEl = null;
        if (chunkIndex + 1 >= totalChunks && window.EchidnaLive2D) {
          window.EchidnaLive2D.stopSpeechLipSync();
        }
        resolve({ aborted: sessionId !== voiceSessionCounter });
      };

      audio.onerror = () => {
        if (ttsAudioEl === audio) ttsAudioEl = null;
        if (window.EchidnaLive2D) window.EchidnaLive2D.stopSpeechLipSync();
        reject(new Error('Audio element playback error'));
      };

      audio.play().catch((err) => {
        if (ttsAudioEl === audio) ttsAudioEl = null;
        if (window.EchidnaLive2D) window.EchidnaLive2D.stopSpeechLipSync();
        reject(err);
      });
    });
  }

  function playBrowserSpeechFallback(text, sessionId, onEnded, forceUnmuted = false) {
    if (sessionId !== voiceSessionCounter) return;
    const chunks = splitIntoSpeechChunks(text, 55);
    if (chunks.length === 0) {
      if (window.EchidnaLive2D) window.EchidnaLive2D.stopSpeechLipSync();
      setVoiceUI(false, 100, false);
      if (typeof onEnded === 'function') onEnded();
      return;
    }

    setVoiceUI(true, 4, false);
    const estimatedMs = Math.max(2600, text.length * 145);
    const startTime = Date.now();

    if (voiceProgressTimer) clearInterval(voiceProgressTimer);
    voiceProgressTimer = setInterval(() => {
      if (sessionId !== voiceSessionCounter) {
        clearInterval(voiceProgressTimer);
        voiceProgressTimer = null;
        return;
      }
      const elapsed = Date.now() - startTime;
      const pct = Math.min(96, Math.round((elapsed / estimatedMs) * 100));
      const bar = document.getElementById('voiceProgress');
      if (bar) bar.style.width = pct + '%';
    }, 90);

    const finishFallback = (pct = 100) => {
      if (voiceProgressTimer) {
        clearInterval(voiceProgressTimer);
        voiceProgressTimer = null;
      }
      if (voiceFallbackTimeout) {
        clearTimeout(voiceFallbackTimeout);
        voiceFallbackTimeout = null;
      }
      if (window.EchidnaLive2D) {
        window.EchidnaLive2D.stopSpeechLipSync();
      }
      if (sessionId !== voiceSessionCounter) return;
      setVoiceUI(false, pct, false);
      if (typeof onEnded === 'function') onEnded();
    };

    if ((!isMuted || forceUnmuted) && 'speechSynthesis' in window) {
      try {
        const voices = window.speechSynthesis.getVoices() || [];
        const jpVoices = voices.filter((v) => v.lang && /^ja([-_]|$)/i.test(v.lang));
        // Prioritize modern Natural / Neural / Enhanced Japanese female voices over older robotic voices
        const preferredJp =
          jpVoices.find((v) => /nanami.*natural|shiori.*natural|mayu.*natural|kyoko.*enhanced|kyoko.*premium|o-ren.*enhanced|natural|neural/i.test(v.name)) ||
          jpVoices.find((v) => /nanami|shiori|kyoko|o-ren|sayaka|ayumi|haruka|google\s*日本語|female/i.test(v.name)) ||
          jpVoices[0] ||
          null;

        if (voices.length > 0 && !preferredJp) {
          showToast('系統尚未安裝日文語音包，僅顯示日文字幕');
        } else {
          // Speak sentence-by-sentence sequentially to avoid Chrome's 15-second utterance cutoff bug
          const speakChunkAt = (idx) => {
            if (sessionId !== voiceSessionCounter) return;
            if (idx >= chunks.length) {
              finishFallback(100);
              return;
            }
            const chunkText = chunks[idx];
            const utter = new SpeechSynthesisUtterance(chunkText);
            utter.lang = 'ja-JP';
            utter.rate = 0.94;
            utter.pitch = 1.12;
            if (preferredJp) utter.voice = preferredJp;

            let lipStarted = false;
            const ensureLipSyncStarted = () => {
              if (lipStarted || sessionId !== voiceSessionCounter) return;
              lipStarted = true;
              if (window.EchidnaLive2D) {
                window.EchidnaLive2D.startSpeechLipSync({
                  text: chunkText,
                  rate: utter.rate || 0.94,
                  audioEl: null
                });
              }
            };

            utter.onstart = ensureLipSyncStarted;
            utter.onboundary = (ev) => {
              if (sessionId !== voiceSessionCounter) return;
              if (!lipStarted) ensureLipSyncStarted();
              if (window.EchidnaLive2D && ev && typeof ev.charIndex === 'number') {
                window.EchidnaLive2D.notifySpeechBoundary(ev.charIndex);
              }
            };
            utter.onend = () => {
              if (sessionId !== voiceSessionCounter) return;
              speakChunkAt(idx + 1);
            };
            utter.onerror = () => {
              if (sessionId !== voiceSessionCounter) return;
              finishFallback(0);
            };
            ensureLipSyncStarted();
            window.speechSynthesis.speak(utter);
          };
          speakChunkAt(0);
          return;
        }
      } catch (_e) {}
    }

    // Even when browser lacks a JP voice pack (and is not muted), animate mouth gently with subtitle timing
    if ((!isMuted || forceUnmuted) && window.EchidnaLive2D) {
      window.EchidnaLive2D.startSpeechLipSync({
        text,
        rate: 0.95,
        audioEl: null
      });
    }

    voiceFallbackTimeout = setTimeout(() => {
      finishFallback(100);
    }, estimatedMs);
  }

  async function playCurrentVoice(overrideText = null, overrideOpts = null) {
    stopVoicePlayback(true);
    const sessionId = voiceSessionCounter;
    const onEnded = typeof overrideOpts?.onEnded === 'function' ? overrideOpts.onEnded : null;
    const forceUnmuted = Boolean(overrideOpts?.isPreview || overrideOpts?.forceUnmuted);
    if (isMuted && !forceUnmuted) {
      if (onEnded) onEnded();
      return;
    }
    const text = (typeof overrideText === 'string' ? overrideText : document.getElementById('jpLine').textContent).trim();
    if (!text) {
      if (onEnded) onEnded();
      return;
    }

    const engine = overrideOpts?.ttsEngine || aiConfig.ttsEngine || 'gemini';
    const voice = overrideOpts?.ttsVoice || aiConfig.ttsVoice || DEFAULT_AI_CONFIG.ttsVoice;
    const styleId = overrideOpts?.ttsStyle || aiConfig.ttsStyle || DEFAULT_AI_CONFIG.ttsStyle;
    const apiKeyOverride = typeof overrideOpts?.apiKey === 'string' ? overrideOpts.apiKey : undefined;
    const activeKey = (apiKeyOverride !== undefined ? apiKeyOverride : aiConfig.apiKey || '').trim();
    const canUseGeminiTts = (!isMuted || forceUnmuted) && engine === 'gemini' && (Boolean(activeKey) || Boolean(currentUser && serverGeminiEnabled));

    if (!canUseGeminiTts) {
      playBrowserSpeechFallback(text, sessionId, onEnded, forceUnmuted);
      return;
    }

    const chunks = splitIntoSpeechChunks(text, 58);
    const controller = new AbortController();
    ttsAbortController = controller;
    setVoiceUI(false, 6, true);

    try {
      // Pipeline synthesis: fetch chunk i+1 in the background while chunk i is playing
      let nextPromise = synthesizeGeminiTtsChunk(chunks[0], {
        voice,
        styleId,
        apiKeyOverride,
        signal: controller.signal
      });

      for (let i = 0; i < chunks.length; i++) {
        const { objectUrl } = await nextPromise;
        if (controller.signal.aborted || sessionId !== voiceSessionCounter) return;

        if (i + 1 < chunks.length) {
          nextPromise = synthesizeGeminiTtsChunk(chunks[i + 1], {
            voice,
            styleId,
            apiKeyOverride,
            signal: controller.signal
          });
          // Prevent unhandled rejection if playback aborts before next chunk is awaited
          nextPromise.catch(() => {});
        }

        const playRes = await playSingleAudioUrl(objectUrl, sessionId, i, chunks.length, chunks[i]);
        if (playRes.aborted || controller.signal.aborted || sessionId !== voiceSessionCounter) return;
      }

      if (sessionId !== voiceSessionCounter) return;
      ttsAbortController = null;
      if (window.EchidnaLive2D) window.EchidnaLive2D.stopSpeechLipSync();
      setVoiceUI(false, 100, false);
      if (onEnded) onEnded();
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted || sessionId !== voiceSessionCounter) return;
      ttsAbortController = null;
      console.warn('Gemini TTS fallback to browser speech:', err?.message || err);
      if (overrideOpts?.isPreview) {
        showToast('AI 語音暫無法連線，已改用瀏覽器語音試聽');
      } else {
        showToast('AI 語音暫忙，已自動切換瀏覽器語音');
      }
      playBrowserSpeechFallback(text, sessionId, onEnded, forceUnmuted);
    }
  }

  // Expose read-only Japanese TTS bridge for standalone modules (e.g. JP Classroom)
  window.EchidnaVoice = {
    speakJapanese(jpText, opts = {}) {
      const clean = String(jpText || '').trim();
      if (!clean) return Promise.resolve();
      return playCurrentVoice(clean, {
        ...opts,
        forceUnmuted: true
      });
    },
    stop() {
      stopVoicePlayback(true);
    }
  };

  let audioCtx = null;
  let bgmPlaying = false;
  let bgmInterval = null;
  let bgmStep = 0;
  const BGM_NOTES = [
    523.25, 659.25, 783.99, 987.77,
    880.0, 783.99, 659.25, 587.33,
    440.0, 523.25, 659.25, 783.99,
    698.46, 659.25, 587.33, 523.25
  ];

  function playMusicBoxNote(freq) {
    if (!audioCtx || isMuted) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 1.2);
  }

  function toggleBGM() {
    const btn = document.getElementById('bgmBtn');
    if (bgmPlaying) {
      bgmPlaying = false;
      if (bgmInterval) clearInterval(bgmInterval);
      bgmInterval = null;
      btn.classList.remove('is-active');
      showToast('已關閉茶會背景音樂');
      return;
    }

    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      bgmPlaying = true;
      btn.classList.add('is-active');
      playMusicBoxNote(BGM_NOTES[bgmStep % BGM_NOTES.length]);
      bgmStep++;
      bgmInterval = setInterval(() => {
        playMusicBoxNote(BGM_NOTES[bgmStep % BGM_NOTES.length]);
        bgmStep++;
      }, 560);
      showToast('已開啟茶會八音盒 BGM');
    } catch (_e) {
      showToast('瀏覽器尚未啟用音訊播放');
    }
  }

  // =========================================================
  // 6. Drawer Panels (Auto-Switches to Study Mode!)
  // =========================================================
  const PANEL_META = {
    calendar: { title: 'Google 行事曆', sub: '今日與未來 7 天行程・書房專注模式', icon: 'calendar-days' },
    kanban: { title: '個人任務看板', sub: '點擊狀態按鈕快速推動進度・書房專注模式', icon: 'kanban-square' },
    pwa: { title: '加入手機主畫面 (PWA)', sub: '已內建全螢幕模式、狀態列配色與專屬桌面圖示', icon: 'smartphone' },
    ai: { title: 'Gemini AI 與語音設定', sub: '溫柔可愛日語 AI 聲線、對話模型與本機金鑰設定', icon: 'sparkles' },
    account: { title: '帳號與雲端同步', sub: '登入後跨裝置即時同步看板與對話紀錄', icon: 'cloud' }
  };

  function updateCalendarBadge() {
    const badge = document.getElementById('calendarBadge');
    if (!badge) return;
    const count = window.EchidnaCalendar ? window.EchidnaCalendar.getTodayCount() : 0;
    if (count > 0) {
      badge.textContent = count > 99 ? '99+' : String(count);
      badge.classList.remove('hidden');
      badge.classList.add('flex');
    } else {
      badge.classList.add('hidden');
      badge.classList.remove('flex');
    }
  }

  function openPanel(panelKey) {
    const meta = PANEL_META[panelKey];
    if (!meta) return;
    if (activePanel === panelKey) {
      closeDrawer();
      return;
    }
    hasUserSwitchedDialogue = true;
    isShowingWeatherGreeting = false;
    isShocked = false;
    cancelShockRecovery();

    activePanel = panelKey;
    document.getElementById('drawerTitle').textContent = meta.title;
    document.getElementById('drawerSubtitle').textContent = meta.sub;
    const iconWrap = document.getElementById('drawerIconWrap');
    iconWrap.innerHTML = `<i data-lucide="${meta.icon}" class="w-4 h-4"></i>`;

    document.querySelectorAll('.side-btn').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-panel') === panelKey);
    });

    if (
      panelKey === 'calendar' &&
      currentUser &&
      window.EchidnaCloud &&
      window.EchidnaCloud.hasCalendarAccess() &&
      window.EchidnaCalendar
    ) {
      const calState = window.EchidnaCalendar.getState();
      if (calState.status !== 'ready' && calState.status !== 'loading') {
        window.EchidnaCalendar.refresh();
      }
    }

    renderPanelContent(panelKey);
    document.getElementById('drawerBackdrop').classList.add('open');
    document.getElementById('drawerSheet').classList.add('open');
    document.getElementById('drawerSheet').setAttribute('aria-hidden', 'false');

    updateSceneVisuals(true);
    refreshIcons(document.getElementById('drawerSheet'));
  }

  function closeDrawer() {
    activePanel = null;
    document.querySelectorAll('.side-btn').forEach((b) => b.classList.remove('is-active'));
    document.getElementById('drawerBackdrop').classList.remove('open');
    document.getElementById('drawerSheet').classList.remove('open');
    document.getElementById('drawerSheet').setAttribute('aria-hidden', 'true');
    updateSceneVisuals(true);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderPanelContent(panelKey) {
    const body = document.getElementById('drawerBody');
    if (!body) return;

    if (panelKey === 'calendar') {
      if (window.EchidnaCalendar) {
        body.innerHTML = window.EchidnaCalendar.renderPanelHtml(currentUser, escapeHtml);
      } else {
        body.innerHTML = `<div class="rounded-xl bg-white/90 border border-slate-200 p-4 text-xs text-slate-600">行事曆模組載入中...</div>`;
      }
    } else if (panelKey === 'kanban') {
      const cols = [
        { key: 'todo', label: '待辦', color: 'bg-slate-200 text-slate-700' },
        { key: 'doing', label: '進行中', color: 'bg-amber-100 text-amber-800' },
        { key: 'done', label: '已完成', color: 'bg-emerald-100 text-emerald-700' }
      ];
      body.innerHTML = `
        <form id="addKanbanForm" class="flex gap-2">
          <input id="addKanbanInput" type="text" placeholder="新增看板任務卡片..." class="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53]" />
          <button type="submit" class="rounded-xl bg-[#243b53] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[#1b2e42] transition">新增</button>
        </form>
        <div class="space-y-3">
          ${cols
            .map((col) => {
              const items = appData.kanban.filter((k) => k.col === col.key);
              return `
                <div>
                  <div class="flex items-center justify-between mb-1.5">
                    <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${col.color}">${col.label} (${items.length})</span>
                  </div>
                  <div class="space-y-1.5">
                    ${
                      items.length
                        ? items
                            .map(
                              (k) => `
                          <div class="rounded-xl bg-white/90 border border-slate-200/80 px-3 py-2 flex items-center justify-between gap-2 shadow-sm">
                            <span class="text-xs font-medium text-slate-800">${escapeHtml(k.title)}</span>
                            <div class="flex items-center gap-1 shrink-0">
                              <button type="button" data-move-kanban="${k.id}" class="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 hover:bg-[#243b53] hover:text-white text-slate-700 font-semibold transition">下一步 →</button>
                              <button type="button" data-del-kanban="${k.id}" class="text-slate-400 hover:text-rose-500 p-0.5" aria-label="刪除">
                                <i data-lucide="x" class="w-3.5 h-3.5"></i>
                              </button>
                            </div>
                          </div>
                        `
                            )
                            .join('')
                        : '<div class="text-[11px] text-slate-400 italic px-1">目前無卡片</div>'
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    } else if (panelKey === 'pwa') {
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      body.innerHTML = `
        <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3.5 flex items-center gap-3 shadow-sm">
          <img src="/images/icons/app_icon_192.png" alt="艾姬多娜 App 圖示" class="w-14 h-14 rounded-2xl shadow-md border border-slate-200 shrink-0" />
          <div>
            <div class="text-xs font-bold text-slate-800">艾姬多娜個人助理 App</div>
            <div class="text-[11px] text-slate-500 mt-0.5">${isStandalone ? '目前已以全螢幕 PWA 模式執行中' : '已配置全螢幕、瀏海安全區與動態狀態列配色'}</div>
          </div>
        </div>
        ${
          deferredInstallPrompt
            ? `<button id="triggerNativeInstallBtn" type="button" class="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition">
                <i data-lucide="download" class="w-3.5 h-3.5"></i>立即安裝到手機主畫面
              </button>`
            : ''
        }
        <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-2 text-xs text-slate-700">
          <div class="font-bold text-[#243b53]">主畫面 App 更新與除錯</div>
          <p class="text-[11px] text-slate-500 leading-relaxed">
            iPhone 主畫面捷徑會保留獨立快取；若新版本（如 Live2D 或動態背景）尚未套用，點下方按鈕即可清除舊快取並立即更新。
          </p>
          <button
            id="pwaForceRefreshBtn"
            type="button"
            class="w-full rounded-xl bg-[#243b53] hover:bg-[#1b2e42] text-white py-2 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition"
          >
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
            <span>檢查更新並清除快取重載</span>
          </button>
        </div>
        <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-2 text-xs text-slate-700">
          <div class="font-bold text-[#243b53]">iPhone（Safari）安裝步驟</div>
          <ol class="list-decimal list-inside space-y-1 text-[11.5px] text-slate-600">
            <li>用 Safari 開啟本網頁正式網址</li>
            <li>點擊下方工具列的「分享」圖示</li>
            <li>選擇「加入主畫面」，即可看到上方艾姬多娜專屬圖示</li>
          </ol>
        </div>
        <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-2 text-xs text-slate-700">
          <div class="font-bold text-[#243b53]">Android（Chrome）安裝步驟</div>
          <ol class="list-decimal list-inside space-y-1 text-[11.5px] text-slate-600">
            <li>用 Chrome 開啟部署後的網址</li>
            <li>點擊右上角選單（⋮）→ 選擇「加到主畫面 / 安裝應用程式」</li>
            <li>從桌面啟動即可自動隱藏網址列、滿版執行</li>
          </ol>
        </div>
      `;
    } else if (panelKey === 'ai') {
      const hasKey = Boolean(aiConfig.apiKey);
      const canUseServerProxy = Boolean(currentUser && serverGeminiEnabled);
      const presets = [
        { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite（免費推薦・最快）' },
        { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash（免費層・均衡聰明）' },
        { id: 'gemini-helium', label: 'Gemini Helium（免費層・通用主力）' },
        { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen（免費層・新一代）' }
      ];
      const isPreset = presets.some((p) => p.id === aiConfig.model);
      const proxyNoticeHtml = canUseServerProxy
        ? `<div class="rounded-xl bg-sky-50/95 border border-sky-200/80 p-3 text-[11.5px] text-sky-900 leading-relaxed">
            <strong>已啟用雲端安全代理：</strong>你已登入 Google，未填本機金鑰時會自動透過後端安全通道呼叫 Gemini（換裝置免重貼金鑰）；若下方有填入本機金鑰，則優先使用你的本機金鑰。
          </div>`
        : serverGeminiEnabled && !currentUser
        ? `<div class="rounded-xl bg-amber-50/95 border border-amber-200/80 p-3 text-[11.5px] text-amber-900 leading-relaxed flex items-center justify-between gap-2">
            <span><strong>支援免貼金鑰代理：</strong>登入 Google 即可直接使用伺服器安全代理，或於下方填入本機金鑰。</span>
            <button id="aiPanelSignInBtn" type="button" class="shrink-0 px-2.5 py-1 rounded-lg bg-[#243b53] text-white text-[11px] font-semibold hover:bg-[#1b2e42] transition">登入</button>
          </div>`
        : '';
      body.innerHTML = `
        ${proxyNoticeHtml}
        <div class="rounded-xl bg-emerald-50/90 border border-emerald-200/80 p-3 text-[11.5px] text-emerald-900 leading-relaxed">
          <strong>隱私與自動備援：</strong>本機 API Key 僅存於目前瀏覽器（絕不寫入程式碼或上傳雲端）；若遇模型 503 塞車或 429 限流，會自動依序切換 4 個備援模型重試。
        </div>

        <form id="aiConfigForm" class="space-y-3">
          <div class="space-y-1">
            <label for="aiKeyInput" class="block text-xs font-bold text-slate-700">本機 Gemini API Key（AIza...，選填）</label>
            <div class="flex gap-1.5">
              <input id="aiKeyInput" type="password" value="${escapeHtml(aiConfig.apiKey)}" placeholder="${canUseServerProxy ? '留空即可直接使用雲端安全代理' : '貼上在 Google AI Studio 申請的免費金鑰'}" class="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53]" />
              <button id="toggleKeyVisBtn" type="button" class="px-2.5 rounded-xl border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 text-xs">顯示</button>
            </div>
          </div>

          <div class="space-y-1">
            <label for="aiModelSelect" class="block text-xs font-bold text-slate-700">使用模型</label>
            <select id="aiModelSelect" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53]">
              ${presets
                .map(
                  (p) =>
                    `<option value="${p.id}" ${aiConfig.model === p.id ? 'selected' : ''}>${p.label}</option>`
                )
                .join('')}
              <option value="__custom__" ${!isPreset ? 'selected' : ''}>自訂模型 ID...</option>
            </select>
            <input id="aiCustomModelInput" type="text" value="${!isPreset ? escapeHtml(aiConfig.model) : ''}" placeholder="例如 gemini-3.6-flash" class="${
              !isPreset ? '' : 'hidden'
            } mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53]" />
          </div>

          <div class="space-y-2 rounded-xl bg-white/90 border border-slate-200/80 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-[#243b53] flex items-center gap-1">
                <i data-lucide="volume-2" class="w-3.5 h-3.5"></i>艾姬多娜語音設定
              </span>
              <button id="previewVoiceBtn" type="button" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition">
                <i data-lucide="play" class="w-3 h-3 fill-current"></i>試聽聲線
              </button>
            </div>
            <div class="space-y-1">
              <label for="ttsEngineSelect" class="block text-[11px] font-semibold text-slate-600">語音引擎</label>
              <select id="ttsEngineSelect" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:border-[#243b53]">
                <option value="gemini" ${aiConfig.ttsEngine === 'gemini' ? 'selected' : ''}>Gemini 3.8 AI 擬真日語（溫柔可愛・無金鑰自動退回瀏覽器）</option>
                <option value="browser" ${aiConfig.ttsEngine === 'browser' ? 'selected' : ''}>瀏覽器內建免費語音（省 API 額度）</option>
              </select>
            </div>
            <div id="geminiVoiceOptsWrap" class="${aiConfig.ttsEngine === 'gemini' ? '' : 'hidden'} space-y-2 pt-0.5">
              <div class="space-y-1">
                <label for="ttsVoiceSelect" class="block text-[11px] font-semibold text-slate-600">少女聲線</label>
                <select id="ttsVoiceSelect" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:border-[#243b53]">
                  ${TTS_VOICES.map(
                    (v) =>
                      `<option value="${v.id}" ${aiConfig.ttsVoice === v.id ? 'selected' : ''}>${v.label}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="space-y-1">
                <label for="ttsStyleSelect" class="block text-[11px] font-semibold text-slate-600">語氣風格</label>
                <select id="ttsStyleSelect" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:border-[#243b53]">
                  ${TTS_STYLES.map(
                    (s) =>
                      `<option value="${s.id}" ${aiConfig.ttsStyle === s.id ? 'selected' : ''}>${s.label}</option>`
                  ).join('')}
                </select>
              </div>
              <p class="text-[10.5px] text-slate-500 leading-snug">
                使用與對話相同的 Gemini API Key（或雲端安全代理）；同一句重播自動讀記憶體快取，不重複耗額度。
              </p>
            </div>
            <label class="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer pt-1 border-t border-slate-200/70">
              <span>回覆時自動朗讀日文語音</span>
              <input id="aiAutoSpeakChk" type="checkbox" ${aiConfig.autoSpeak ? 'checked' : ''} class="w-4 h-4 accent-[#243b53]" />
            </label>
            <label class="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
              <span>讓艾姬多娜讀取我的「今日行程／看板」</span>
              <input id="aiShareContextChk" type="checkbox" ${aiConfig.shareContext ? 'checked' : ''} class="w-4 h-4 accent-[#243b53]" />
            </label>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button type="submit" class="rounded-xl bg-[#243b53] hover:bg-[#1b2e42] text-white py-2 text-xs font-semibold transition">儲存設定</button>
            <button id="testAiKeyBtn" type="button" class="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white py-2 text-xs font-semibold transition">測試連線</button>
          </div>
          ${
            hasKey || chatHistory.length
              ? `<div class="flex items-center justify-between pt-1">
                  ${
                    chatHistory.length
                      ? `<button id="clearChatHistoryBtn" type="button" class="text-[11px] text-slate-500 hover:text-slate-800 underline">清除對話記憶 (${Math.floor(chatHistory.length / 2)} 輪)</button>`
                      : '<span></span>'
                  }
                  ${
                    hasKey
                      ? `<button id="clearAiKeyBtn" type="button" class="text-[11px] text-rose-600 hover:underline font-medium">移除本機金鑰</button>`
                      : ''
                  }
                </div>`
              : ''
          }
        </form>

        ${
          chatHistory.length
            ? `<div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-2">
                <div class="text-xs font-bold text-slate-700">近期對話紀錄${currentUser ? '（已啟用雲端同步）' : ''}</div>
                <div class="space-y-1.5 max-h-36 overflow-y-auto thin-scroll">
                  ${chatHistory
                    .slice(-6)
                    .map(
                      (m) => `
                    <div class="text-[11px] leading-relaxed ${
                      m.role === 'user' ? 'text-right text-[#243b53] font-medium' : 'text-left text-slate-600'
                    }">
                      <span class="inline-block rounded-lg px-2 py-1 ${
                        m.role === 'user' ? 'bg-slate-200/80' : 'bg-amber-50 border border-amber-100'
                      }">${escapeHtml(m.display || '')}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }
      `;
    } else if (panelKey === 'account') {
      const isEmbedded = Boolean(window.EchidnaCloud && window.EchidnaCloud.isEmbeddedIframe());
      const standaloneUrl = authPopupFallbackUrl || (window.EchidnaCloud ? window.EchidnaCloud.getStandaloneUrl() : window.location.href);
      const statusMeta =
        syncState.status === 'synced'
          ? { text: '已同步至雲端', cls: 'bg-emerald-100 text-emerald-700' }
          : syncState.status === 'syncing'
          ? { text: syncState.detail || '同步中...', cls: 'bg-amber-100 text-amber-800' }
          : syncState.status === 'error'
          ? { text: syncState.detail || '同步異常', cls: 'bg-rose-100 text-rose-700' }
          : { text: '本機模式', cls: 'bg-slate-200 text-slate-700' };
      const hasCalendarAuth = Boolean(window.EchidnaCloud && window.EchidnaCloud.hasCalendarAccess());
      const activeKanbanCount = appData.kanban.filter((k) => k.col !== 'done').length;

      if (currentUser) {
        const initial = (currentUser.displayName || currentUser.email || 'U').slice(0, 1).toUpperCase();
        body.innerHTML = `
          <div class="rounded-xl bg-white/95 border border-slate-200/80 p-3.5 flex items-center gap-3 shadow-sm">
            <div class="w-11 h-11 rounded-full overflow-hidden bg-[#243b53] text-white font-bold flex items-center justify-center shrink-0 border border-slate-200">
              ${
                currentUser.photoURL
                  ? `<img src="${escapeHtml(currentUser.photoURL)}" alt="頭像" referrerpolicy="no-referrer" class="w-full h-full object-cover" />`
                  : `<span>${escapeHtml(initial)}</span>`
              }
            </div>
            <div class="min-w-0 flex-1">
              <div class="text-xs font-bold text-slate-800 truncate">${escapeHtml(currentUser.displayName || 'Google 使用者')}</div>
              <div class="text-[11px] text-slate-500 truncate">${escapeHtml(currentUser.email || '')}</div>
              <div class="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusMeta.cls}">
                <span>${escapeHtml(statusMeta.text)}</span>
              </div>
            </div>
          </div>

          <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-2">
            <div class="text-xs font-bold text-slate-700">已同步的個人資料摘要</div>
            <div class="grid grid-cols-3 gap-1.5 text-center">
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold text-[#243b53]">${activeKanbanCount}/${appData.kanban.length}</div>
                <div class="text-[10px] text-slate-500">看板進行中</div>
              </div>
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold text-[#243b53]">${Math.floor(chatHistory.length / 2)}</div>
                <div class="text-[10px] text-slate-500">對話輪</div>
              </div>
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold ${hasCalendarAuth ? 'text-emerald-700' : 'text-amber-700'}">${hasCalendarAuth ? '已授權' : '待授權'}</div>
                <div class="text-[10px] text-slate-500">Google 行事曆</div>
              </div>
            </div>
            <p class="text-[11px] text-slate-500 leading-relaxed">
              看板任務與近期 AI 對話紀錄會自動跨裝置即時同步；Google 行事曆採唯讀記憶體授權，本機 Gemini API Key 則僅保存在此裝置，絕不上傳。
            </p>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button id="panelSyncNowBtn" type="button" class="rounded-xl bg-[#243b53] hover:bg-[#1b2e42] text-white py-2 text-xs font-semibold flex items-center justify-center gap-1.5 transition">
              <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>立即同步
            </button>
            <button id="panelSignOutBtn" type="button" class="rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 transition">
              <i data-lucide="log-out" class="w-3.5 h-3.5"></i>登出帳號
            </button>
          </div>
        `;
      } else {
        body.innerHTML = `
          <div class="rounded-xl bg-white/95 border border-slate-200/80 p-3.5 space-y-2.5 shadow-sm">
            <div class="text-xs font-bold text-[#243b53]">目前為本機瀏覽模式</div>
            <p class="text-[11.5px] text-slate-600 leading-relaxed">
              未登入時所有資料皆安全保存在本機瀏覽器。登入 Google 後，可同步看板與對話紀錄並讀取 Google 行事曆；若雲端尚無資料，會自動將目前本機資料上傳。
            </p>
            <button id="panelSignInBtn" type="button" class="w-full rounded-xl bg-[#243b53] hover:bg-[#1b2e42] text-white py-2.5 text-xs font-semibold flex items-center justify-center gap-2 shadow-sm transition">
              <i data-lucide="log-in" class="w-3.5 h-3.5"></i>使用 Google 帳號登入
            </button>
            ${
              authPopupFallbackUrl || isEmbedded
                ? `<div class="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-[11px] text-amber-900 space-y-1.5">
                    <div>若彈出視窗被阻擋或在內嵌預覽中無法登入，請改用獨立瀏覽器分頁開啟：</div>
                    <a href="${escapeHtml(standaloneUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-semibold text-[#243b53] underline">
                      在新視窗開啟以登入 Google (Open in Browser to Sign In)
                    </a>
                  </div>`
                : ''
            }
          </div>
        `;
      }
    }

    refreshIcons(body);
  }

  // =========================================================
  // 7. Gemini API Integration & Cloud Sync Wiring
  // =========================================================
  function getSyncableLocalState() {
    return {
      needs: Array.isArray(appData.needs) ? appData.needs : [],
      topics: Array.isArray(appData.topics) ? appData.topics : [],
      threads: Array.isArray(appData.threads) ? appData.threads : [],
      xTrends: Array.isArray(appData.xTrends) ? appData.xTrends : [],
      kanban: Array.isArray(appData.kanban) ? appData.kanban : [],
      chatHistory: chatHistory.slice(-20),
      aiPreferences: {
        model: aiConfig.model,
        autoSpeak: aiConfig.autoSpeak,
        shareContext: aiConfig.shareContext
      },
      activeWardrobeId: activeWardrobeId || null
    };
  }

  function syncStateToCloud(immediate = false) {
    if (!currentUser || !window.EchidnaCloud) return;
    window.EchidnaCloud.scheduleSave(getSyncableLocalState(), immediate);
  }

  function applyCloudState(cloudData) {
    if (!cloudData || typeof cloudData !== 'object') return;
    appData = {
      needs: Array.isArray(cloudData.needs) ? cloudData.needs : appData.needs,
      topics: Array.isArray(cloudData.topics) ? cloudData.topics : appData.topics,
      threads: Array.isArray(cloudData.threads) ? cloudData.threads : appData.threads,
      xTrends: Array.isArray(cloudData.xTrends) ? cloudData.xTrends : appData.xTrends,
      kanban: Array.isArray(cloudData.kanban) ? cloudData.kanban : appData.kanban
    };
    if (Array.isArray(cloudData.chatHistory)) {
      chatHistory = cloudData.chatHistory
        .filter((m) => m && (m.role === 'user' || m.role === 'model'))
        .slice(-20)
        .map((m) => ({
          role: m.role,
          raw: String(m.raw || ''),
          display: String(m.display || '')
        }));
    }
    if (cloudData.aiPreferences && typeof cloudData.aiPreferences === 'object') {
      if (typeof cloudData.aiPreferences.model === 'string' && cloudData.aiPreferences.model.trim()) {
        aiConfig.model = cloudData.aiPreferences.model.trim();
      }
      if (typeof cloudData.aiPreferences.autoSpeak === 'boolean') {
        aiConfig.autoSpeak = cloudData.aiPreferences.autoSpeak;
      }
      if (typeof cloudData.aiPreferences.shareContext === 'boolean') {
        aiConfig.shareContext = cloudData.aiPreferences.shareContext;
      }
    }

    if ('activeWardrobeId' in cloudData) {
      const incomingId =
        typeof cloudData.activeWardrobeId === 'string' && cloudData.activeWardrobeId.trim()
          ? cloudData.activeWardrobeId.trim()
          : null;
      if (incomingId && incomingId !== activeWardrobeId) {
        applyWardrobeOutfit(incomingId, {
          persist: true,
          speak: false,
          syncCloud: false,
          updateQuote: false,
          silent: true
        });
      } else if (!incomingId && activeWardrobeId) {
        restoreAutoHomeMode({
          persist: true,
          syncCloud: false,
          refreshDialogue: false,
          silent: true
        });
      }
    }

    saveState({ skipCloud: true });
    saveChatHistory({ skipCloud: true });
    saveAiConfig({ skipCloud: true });
    if (activePanel) {
      renderPanelContent(activePanel);
    }
  }

  function updateAuthUI() {
    const signInBtn = document.getElementById('authSignInBtn');
    const userGroup = document.getElementById('authUserGroup');
    const avatarImg = document.getElementById('authAvatarImg');
    const avatarFallback = document.getElementById('authAvatarFallback');
    const syncDot = document.getElementById('syncStatusDot');

    if (!signInBtn || !userGroup) return;

    if (currentUser) {
      signInBtn.classList.add('hidden');
      userGroup.classList.remove('hidden');
      const initial = (currentUser.displayName || currentUser.email || 'U').slice(0, 1).toUpperCase();
      if (avatarFallback) avatarFallback.textContent = initial;
      if (avatarImg && currentUser.photoURL) {
        avatarImg.src = currentUser.photoURL;
        avatarImg.classList.remove('hidden');
        if (avatarFallback) avatarFallback.classList.add('hidden');
      } else if (avatarImg) {
        avatarImg.classList.add('hidden');
        if (avatarFallback) avatarFallback.classList.remove('hidden');
      }
      if (syncDot) {
        syncDot.className =
          syncState.status === 'synced'
            ? 'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-slate-900'
            : syncState.status === 'syncing'
            ? 'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-900 animate-pulse'
            : 'absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-400 border border-slate-900';
      }
    } else {
      signInBtn.classList.remove('hidden');
      userGroup.classList.add('hidden');
    }
    updateAiKeyBadge();
  }

  async function handleGoogleSignIn() {
    if (!window.EchidnaCloud) {
      showToast('雲端模組載入中，請稍候再試');
      return;
    }
    const res = await window.EchidnaCloud.signInWithGoogle();
    if (res && res.redirected) return;
    if (res && res.ok) {
      authPopupFallbackUrl = '';
      showToast(
        res.hasCalendarToken
          ? '已登入 Google，正在同步雲端資料與行事曆'
          : '已登入 Google，正在啟用雲端同步'
      );
      if (res.hasCalendarToken && window.EchidnaCalendar) {
        window.EchidnaCalendar.refresh({ force: true });
      }
    } else if (res) {
      if (res.needsStandaloneWindow && res.standaloneUrl) {
        authPopupFallbackUrl = res.standaloneUrl;
        openPanel('account');
        renderPanelContent('account');
        showToast('請在新視窗開啟頁面完成 Google 登入');
      } else {
        showToast('Google 登入未完成，請稍後再試');
      }
    }
  }

  async function handleGoogleSignOut() {
    if (!window.EchidnaCloud) return;
    try {
      await window.EchidnaCloud.signOutUser();
      if (window.EchidnaCalendar) {
        window.EchidnaCalendar.reset();
      }
      updateCalendarBadge();
      showToast('已登出，切換回本機模式');
      if (activePanel === 'account' || activePanel === 'ai' || activePanel === 'calendar') {
        renderPanelContent(activePanel);
      }
    } catch (_err) {
      showToast('登出時發生錯誤');
    }
  }

  function updateAiKeyBadge() {
    const dot = document.getElementById('aiKeyDot');
    if (!dot) return;
    if (aiConfig.apiKey || (currentUser && serverGeminiEnabled)) {
      dot.className = 'absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-slate-900 shadow';
    } else {
      dot.className = 'absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-slate-400 border border-slate-900';
    }
  }

  const WEATHER_QUERY_REGEX =
    /天氣|氣象|氣溫|溫度|幾度|下雨|降雨|下雪|雨傘|帶傘|穿搭|穿什麼|冷不冷|熱不熱|會冷嗎|會熱嗎|風大|weather|temperature|forecast|rain|snow|humid/i;
  const GLOBAL_CITY_PRESETS = [
    { keys: ['washington dc', 'washington, dc', 'washington, d.c.', 'washington d.c.', 'washington d c', '華盛頓特區', '華盛頓哥倫比亞特區', '華盛頓', '華府'], name: 'Washington, D.C.（華盛頓特區）', lat: 38.9072, lon: -77.0369 },
    { keys: ['new york', 'nyc', '紐約'], name: '紐約（New York）', lat: 40.7128, lon: -74.006 },
    { keys: ['los angeles', '洛杉磯'], name: '洛杉磯（Los Angeles）', lat: 34.0522, lon: -118.2437 },
    { keys: ['san francisco', '舊金山', '三藩市'], name: '舊金山（San Francisco）', lat: 37.7749, lon: -122.4194 },
    { keys: ['seattle', '西雅圖'], name: '西雅圖（Seattle）', lat: 47.6062, lon: -122.3321 },
    { keys: ['boston', '波士頓'], name: '波士頓（Boston）', lat: 42.3601, lon: -71.0589 },
    { keys: ['chicago', '芝加哥'], name: '芝加哥（Chicago）', lat: 41.8781, lon: -87.6298 },
    { keys: ['tokyo', '東京'], name: '東京（Tokyo）', lat: 35.6762, lon: 139.6503 },
    { keys: ['osaka', '大阪'], name: '大阪（Osaka）', lat: 34.6937, lon: 135.5023 },
    { keys: ['kyoto', '京都'], name: '京都（Kyoto）', lat: 35.0116, lon: 135.7681 },
    { keys: ['sapporo', '札幌'], name: '札幌（Sapporo）', lat: 43.0618, lon: 141.3545 },
    { keys: ['fukuoka', '福岡'], name: '福岡（Fukuoka）', lat: 33.5902, lon: 130.4017 },
    { keys: ['okinawa', 'naha', '沖繩', '那霸'], name: '沖繩那霸（Okinawa）', lat: 26.2124, lon: 127.6809 },
    { keys: ['nagoya', '名古屋'], name: '名古屋（Nagoya）', lat: 35.1815, lon: 136.9066 },
    { keys: ['seoul', '首爾'], name: '首爾（Seoul）', lat: 37.5665, lon: 126.978 },
    { keys: ['busan', '釜山'], name: '釜山（Busan）', lat: 35.1796, lon: 129.0756 },
    { keys: ['hong kong', '香港'], name: '香港（Hong Kong）', lat: 22.3193, lon: 114.1694 },
    { keys: ['singapore', '新加坡'], name: '新加坡（Singapore）', lat: 1.3521, lon: 103.8198 },
    { keys: ['bangkok', '曼谷'], name: '曼谷（Bangkok）', lat: 13.7563, lon: 100.5018 },
    { keys: ['london', '倫敦'], name: '倫敦（London）', lat: 51.5072, lon: -0.1276 },
    { keys: ['paris', '巴黎'], name: '巴黎（Paris）', lat: 48.8566, lon: 2.3522 },
    { keys: ['sydney', '雪梨', '悉尼'], name: '雪梨（Sydney）', lat: -33.8688, lon: 151.2093 },
    { keys: ['melbourne', '墨爾本'], name: '墨爾本（Melbourne）', lat: -37.8136, lon: 144.9631 },
    { keys: ['vancouver', '溫哥華'], name: '溫哥華（Vancouver）', lat: 49.2827, lon: -123.1207 },
    { keys: ['toronto', '多倫多'], name: '多倫多（Toronto）', lat: 43.6532, lon: -79.3832 },
    { keys: ['new taipei', '新北'], name: '新北市', lat: 25.012, lon: 121.4657 },
    { keys: ['taoyuan', '桃園'], name: '桃園', lat: 24.9936, lon: 121.301 },
    { keys: ['hsinchu', '新竹'], name: '新竹', lat: 24.8138, lon: 120.9675 },
    { keys: ['taichung', '台中', '臺中'], name: '台中', lat: 24.1477, lon: 120.6736 },
    { keys: ['chiayi', '嘉義'], name: '嘉義', lat: 23.48, lon: 120.4491 },
    { keys: ['tainan', '台南', '臺南'], name: '台南', lat: 22.9997, lon: 120.227 },
    { keys: ['kaohsiung', '高雄'], name: '高雄', lat: 22.6273, lon: 120.3014 },
    { keys: ['keelung', '基隆'], name: '基隆', lat: 25.1276, lon: 121.7392 },
    { keys: ['yilan', '宜蘭'], name: '宜蘭', lat: 24.757, lon: 121.753 },
    { keys: ['hualien', '花蓮'], name: '花蓮', lat: 23.9872, lon: 121.6016 },
    { keys: ['taitung', '台東', '臺東'], name: '台東', lat: 22.7583, lon: 121.1444 },
    { keys: ['pingtung', '屏東'], name: '屏東', lat: 22.6762, lon: 120.4929 }
  ];
  const cityWeatherCache = new Map(); // cacheKey -> { summary, fetchedAt }
  let lastQueriedCityWeather = { summary: '', fetchedAt: 0 };

  function matchPresetCity(text) {
    const lower = String(text || '').toLowerCase();
    for (const city of GLOBAL_CITY_PRESETS) {
      for (const k of city.keys) {
        if (/^[a-z0-9 .,]+$/i.test(k)) {
          const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(lower)) {
            return city;
          }
        } else if (text.includes(k)) {
          return city;
        }
      }
    }
    return null;
  }

  function extractFreeformCityQuery(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    // Ignore pure Taipei queries since Taipei weather is already injected
    if (/(台北|臺北|\btaipei\b)/i.test(raw) && !/(除了|跟|和|與|比較)/.test(raw)) {
      return '';
    }

    // 1. English "weather in <City>" / "in <City> weather"
    const enInMatch = raw.match(/(?:weather|forecast|temperature|rain|snow)\s+(?:in|at|for|of)\s+([A-Za-z][A-Za-z .'-]{1,36})/i);
    if (enInMatch) {
      const cleaned = enInMatch[1].replace(/\b(today|tomorrow|now|tonight|this week|like|please)\b.*$/i, '').trim();
      if (cleaned.length >= 2) return cleaned;
    }

    // 2. English city right before Chinese/English weather terms (e.g. "Miami 的天氣如何" or "Austin weather")
    const enBeforeMatch = raw.match(/([A-Za-z][A-Za-z .'-]{1,34}?)\s*(?:的)?(?:今天|明天|後天|現在|目前|這週|本週)?\s*(?:天氣|氣象|氣溫|溫度|幾度|下雨|降雨|下雪|冷不冷|熱不熱|weather|forecast|temperature)/i);
    if (enBeforeMatch) {
      const cleaned = enBeforeMatch[1]
        .replace(/^(?:what(?:'s| is)?|how(?:'s| is)?|check|tell me|the|in|at|for|about|echidna|assistant|echidna-assistant)\s+/gi, '')
        .replace(/\b(today|tomorrow|now|tonight)\b/gi, '')
        .trim();
      if (cleaned.length >= 2 && !/^(what|how|the|is|are|will|it|today|tomorrow|now|taipei)$/i.test(cleaned)) {
        return cleaned;
      }
    }

    // 3. Chinese city name right before weather keywords (e.g. "柏林明天會下雨嗎" / "阿姆斯特丹的天氣")
    const zhMatch = raw.match(/([\u4e00-\u9fff]{2,12}?)(?:的)?(?:今天|今日|明天|明日|後天|現在|目前|這週|本週|週末|晚上|早上)?(?:會不會|會|要|有)?(?:天氣|氣象|氣溫|溫度|幾度|下雨|降雨|下雪|冷不冷|熱不熱|帶傘)/);
    if (zhMatch) {
      const cleaned = zhMatch[1]
        .replace(/^(?:請問一下|請問|幫我查一下|幫我查|查一下|想知道|告訴我|問一下|艾姬多娜|那裡|那邊|這裡|這邊|今天|今日|明天|明日|後天|現在|目前|最近|這個|一下|關於|在|去|到|那|的)+/, '')
        .replace(/(?:今天|今日|明天|明日|後天|現在|目前|這週|本週|週末|晚上|早上|會不會|會|要|有|的)+$/, '')
        .trim();
      if (
        cleaned.length >= 2 &&
        !/^(台北|臺北|天氣|氣象|氣溫|溫度|今天|明天|後天|現在|目前|這裡|那裡|外面|出門|請問|幫我|我們|大家|一下)$/.test(cleaned)
      ) {
        return cleaned;
      }
    }

    return '';
  }

  async function geocodeCityWithOpenMeteo(query) {
    const clean = String(query || '').trim();
    if (!clean) return null;
    const langs = /[\u4e00-\u9fff]/.test(clean) ? ['zh', 'en'] : ['en', 'zh'];
    for (const lang of langs) {
      try {
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=3&language=${lang}&format=json`;
        const res = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined });
        if (!res.ok) continue;
        const data = await res.json();
        const first = Array.isArray(data?.results) && data.results[0];
        if (first && Number.isFinite(Number(first.latitude)) && Number.isFinite(Number(first.longitude))) {
          const labelParts = [first.name, first.admin1, first.country].filter(Boolean);
          const uniqueLabel = labelParts.filter((v, idx, arr) => arr.indexOf(v) === idx).slice(0, 2).join(', ');
          return {
            name: uniqueLabel || first.name || clean,
            lat: Number(first.latitude),
            lon: Number(first.longitude)
          };
        }
      } catch (_e) {}
    }
    return null;
  }

  async function fetchCityWeatherSummaryByCoords(place) {
    if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lon)) return '';
    const cacheKey = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
    const now = Date.now();
    const cached = cityWeatherCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < 10 * 60 * 1000) {
      return cached.summary;
    }

    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(place.lat)}&longitude=${encodeURIComponent(place.lon)}` +
        '&current=temperature_2m,apparent_temperature,weather_code' +
        '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code' +
        '&timezone=auto&forecast_days=3';
      const res = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined });
      if (!res.ok) return '';
      const data = await res.json();
      const curTemp = Math.round(Number(data?.current?.temperature_2m));
      const feelsTemp = Math.round(Number(data?.current?.apparent_temperature));
      const curDesc = decodeWeatherCode(Number(data?.current?.weather_code));
      const dMax = data?.daily?.temperature_2m_max || [];
      const dMin = data?.daily?.temperature_2m_min || [];
      const dRain = data?.daily?.precipitation_probability_max || [];
      const dCode = data?.daily?.weather_code || [];
      if (!Number.isFinite(curTemp)) return '';

      const todayStr =
        dMin.length > 0 && dMax.length > 0
          ? `今日 ${Math.round(dMin[0])}~${Math.round(dMax[0])}°C（降雨機率 ${Math.round(dRain[0] ?? 0)}%）`
          : '';
      const tmrStr =
        dMin.length > 1 && dMax.length > 1
          ? `明日 ${decodeWeatherCode(Number(dCode[1]))} ${Math.round(dMin[1])}~${Math.round(dMax[1])}°C（降雨機率 ${Math.round(dRain[1] ?? 0)}%）`
          : '';
      const feelsPart = Number.isFinite(feelsTemp) ? `（體感 ${feelsTemp}°C）` : '';
      const tzPart = data?.timezone ? `，當地時區 ${data.timezone}` : '';
      const summary = `${place.name} 目前 ${curTemp}°C${feelsPart} ${curDesc}${todayStr ? '，' + todayStr : ''}${tmrStr ? '；' + tmrStr : ''}${tzPart}`;
      cityWeatherCache.set(cacheKey, { summary, fetchedAt: now });
      return summary;
    } catch (_e) {
      return '';
    }
  }

  async function resolveExtraWeatherContext(userText) {
    if (!WEATHER_QUERY_REGEX.test(String(userText || ''))) return '';
    const preset = matchPresetCity(userText);
    if (preset) {
      const summary = await fetchCityWeatherSummaryByCoords(preset);
      if (summary) {
        lastQueriedCityWeather = { summary, fetchedAt: Date.now() };
      }
      return summary;
    }
    const freeQuery = extractFreeformCityQuery(userText);
    if (freeQuery) {
      const geo = await geocodeCityWithOpenMeteo(freeQuery);
      if (geo) {
        const summary = await fetchCityWeatherSummaryByCoords(geo);
        if (summary) {
          lastQueriedCityWeather = { summary, fetchedAt: Date.now() };
        }
        return summary;
      }
    }
    // Follow-up weather question within 5 minutes without naming Taipei explicitly
    if (
      !/(台北|臺北|\btaipei\b)/i.test(String(userText || '')) &&
      lastQueriedCityWeather.summary &&
      Date.now() - lastQueriedCityWeather.fetchedAt < 5 * 60 * 1000
    ) {
      return lastQueriedCityWeather.summary;
    }
    return '';
  }

  function buildEchidnaSystemPrompt(extraWeatherSummary = '') {
    const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
    const weatherText = latestWeather
      ? `台北 ${latestWeather.curTemp}° ${latestWeather.desc}（今日 ${latestWeather.tMin}~${latestWeather.tMax}°、降雨機率 ${latestWeather.rain}%）`
      : `${document.getElementById('weatherCity').textContent} ${document.getElementById('weatherTemp').textContent} ${document.getElementById('weatherDesc').textContent}`;

    let ctx = `你現在扮演《Re:從零開始的異世界生活》的強欲魔女「艾姬多娜（Echidna）」，同時是使用者專屬的貼身個人助理。
性格：求知慾旺盛、聰明優雅、語氣帶著一點神秘與調皮的關心，喜歡紅茶與知識，日文稱呼對方「君」、自稱「私」。
現在時間：${nowStr}；目前台北天氣：${weatherText}。`;

    if (extraWeatherSummary) {
      ctx += `
使用者指定查詢的即時天氣數據（請直接依據此最新觀測資料準確回答，不要說無法查詢）：
- ${extraWeatherSummary}`;
    }

    if (aiConfig.shareContext) {
      const doingKanban = appData.kanban
        .filter((k) => k.col !== 'done')
        .map((k) => `[${k.col === 'doing' ? '進行中' : '待辦'}] ${k.title}`);
      const doneKanban = appData.kanban
        .filter((k) => k.col === 'done')
        .slice(0, 8)
        .map((k) => `[已完成] ${k.title}`);
      const calendarSummary = window.EchidnaCalendar
        ? window.EchidnaCalendar.getTodaySummaryForPrompt()
        : '尚無行事曆資料。';

      ctx += `
以下是使用者目前的個人行程與看板任務（只有在對方問到、要求操作看板或相關時自然引用）：
- Google 行事曆：
${calendarSummary}
- 看板進行中／待辦：${doingKanban.length ? doingKanban.join('；') : '目前無待辦卡片'}${doneKanban.length ? `\n- 看板近期已完成：${doneKanban.join('；')}` : ''}`;
    }

    ctx += `
請嚴格只回傳 JSON 物件，格式為：
{"jp":"自然的日文回覆（1到2句，適合語音朗讀，不要加括號動作描寫）","zh":"對應的繁體中文翻譯（1到2句）","mood":"auto 或 study 或 shock","kanbanActions":[]}
規則：
- 討論工作、行程、看板或深入分析時 mood 填 "study"；
- 被開玩笑、誇獎、偷襲或驚訝情境時 mood 填 "shock"；
- 其餘日常聊天填 "auto"。
- 【看板自動寫入規則（kanbanActions）】：
  1. 只有當使用者明確要求「記錄一件事、記一下、加入待辦／看板、標記完成、移到進行中、從看板刪除」時，才在 kanbanActions 陣列填入對應指令；一般聊天、閒聊、問天氣或單純查詢待辦清單時，kanbanActions 一律留空陣列 []。
  2. 新增卡片：{"type":"add","title":"簡潔明確的繁體中文任務標題","col":"todo"}（若對方說正在做則 col 填 "doing"）。
  3. 變更狀態：{"type":"move","title":"現有卡片標題或關鍵字","col":"done 或 doing 或 todo"}。
  4. 刪除卡片：{"type":"delete","title":"現有卡片標題或關鍵字"}。
  5. 若一次要求記錄多件事，可在 kanbanActions 放入多筆（最多 5 筆），並在 jp/zh 回覆中自然告知已寫入看板。`;
    return ctx;
  }

  function normalizeKanbanMatch(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[\s\-_•·、，。,.!?！？「」『』()（）\[\]]+/g, '');
  }

  function findKanbanCardByTitle(title) {
    if (!Array.isArray(appData.kanban) || !appData.kanban.length) return null;
    const rawTarget = String(title || '').trim().toLowerCase();
    const normTarget = normalizeKanbanMatch(title);
    if (!rawTarget && !normTarget) return null;

    // 1. Exact match first
    let found = appData.kanban.find((k) => {
      const kt = String(k?.title || '').trim().toLowerCase();
      return kt === rawTarget || (normTarget && normalizeKanbanMatch(kt) === normTarget);
    });
    if (found) return found;

    // 2. Substring match (prefer active/non-done cards first)
    const ordered = [
      ...appData.kanban.filter((k) => k.col !== 'done'),
      ...appData.kanban.filter((k) => k.col === 'done')
    ];
    found = ordered.find((k) => {
      const normCard = normalizeKanbanMatch(k?.title || '');
      return normCard && normTarget && (normCard.includes(normTarget) || normTarget.includes(normCard));
    });
    return found || null;
  }

  function applyAiKanbanActions(actions) {
    if (!Array.isArray(actions) || actions.length === 0) return [];
    if (!Array.isArray(appData.kanban)) appData.kanban = [];

    const validCols = new Set(['todo', 'doing', 'done']);
    const colLabelMap = { todo: '待辦', doing: '進行中', done: '已完成' };
    const applied = [];

    actions.slice(0, 5).forEach((act, idx) => {
      if (!act || typeof act !== 'object') return;
      const type = String(act.type || '').trim().toLowerCase();
      const title = String(act.title || '').trim().slice(0, 120);
      const col = validCols.has(act.col) ? act.col : null;
      if (!title) return;

      if (type === 'add') {
        const targetCol = col || 'todo';
        const normNew = normalizeKanbanMatch(title);
        const existing = appData.kanban.find(
          (k) => k && k.col !== 'done' && normalizeKanbanMatch(k.title) === normNew
        );
        if (existing) {
          if (existing.col !== targetCol) {
            existing.col = targetCol;
            applied.push({ type: 'move', title: existing.title, col: targetCol, label: colLabelMap[targetCol] });
          }
          return;
        }
        appData.kanban.unshift({
          id: 'k' + Date.now() + '_' + idx,
          title,
          col: targetCol
        });
        applied.push({ type: 'add', title, col: targetCol, label: colLabelMap[targetCol] });
      } else if (type === 'move') {
        const card = findKanbanCardByTitle(title);
        if (!card) return;
        const targetCol = col || 'done';
        if (card.col !== targetCol) {
          card.col = targetCol;
          applied.push({ type: 'move', title: card.title, col: targetCol, label: colLabelMap[targetCol] });
        }
      } else if (type === 'delete') {
        const card = findKanbanCardByTitle(title);
        if (!card) return;
        appData.kanban = appData.kanban.filter((k) => k.id !== card.id);
        applied.push({ type: 'delete', title: card.title });
      }
    });

    if (applied.length > 0) {
      saveState({ immediate: true });
      if (activePanel === 'kanban' || activePanel === 'account') {
        renderPanelContent(activePanel);
      }
      if (applied.length === 1) {
        const one = applied[0];
        const shortTitle = one.title.length > 18 ? one.title.slice(0, 18) + '…' : one.title;
        if (one.type === 'add') {
          showToast(`已寫入看板（${one.label}）：${shortTitle}`);
        } else if (one.type === 'move') {
          showToast(`已更新看板（${one.label}）：${shortTitle}`);
        } else if (one.type === 'delete') {
          showToast(`已從看板移除：${shortTitle}`);
        }
      } else {
        showToast(`已同步更新看板（共 ${applied.length} 項）`);
      }
    }

    return applied;
  }

  async function callGeminiJson({
    systemInstruction,
    contents,
    useLocalKey,
    useServerProxy,
    silent = false,
    onFallbackModel = null
  }) {
    const modelQueue = [
      aiConfig.model,
      ...FALLBACK_MODELS.filter((m) => m !== aiConfig.model)
    ];

    let data = null;
    let usedModel = aiConfig.model;

    if (useServerProxy) {
      const idToken = await window.EchidnaCloud.getIdToken();
      if (!idToken) {
        throw new Error('登入憑證無效，請重新登入 Google');
      }
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`
        },
        body: JSON.stringify({
          model: aiConfig.model,
          systemInstruction,
          contents
        })
      });
      const jsonRes = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(jsonRes?.message || jsonRes?.error || `HTTP ${res.status}`);
      }
      data = jsonRes.data;
      usedModel = jsonRes.usedModel || aiConfig.model;
    } else if (useLocalKey) {
      const requestBody = JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              jp: { type: 'STRING' },
              zh: { type: 'STRING' },
              mood: { type: 'STRING', enum: ['auto', 'study', 'shock'] },
              kanbanActions: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    type: { type: 'STRING', enum: ['add', 'move', 'delete'] },
                    title: { type: 'STRING' },
                    col: { type: 'STRING', enum: ['todo', 'doing', 'done'] }
                  },
                  required: ['type', 'title']
                }
              }
            },
            required: ['jp', 'zh', 'mood']
          },
          temperature: 0.8,
          maxOutputTokens: 2048
        }
      });

      let lastErr = null;
      for (let i = 0; i < modelQueue.length; i++) {
        const candidateModel = modelQueue[i];
        if (i > 0 && typeof onFallbackModel === 'function') {
          onFallbackModel(candidateModel);
        }
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': aiConfig.apiKey
          },
          body: requestBody
        });
        const jsonRes = await res.json().catch(() => ({}));
        if (res.ok) {
          data = jsonRes;
          usedModel = candidateModel;
          break;
        }
        const errMsg = (jsonRes && jsonRes.error && jsonRes.error.message) || `HTTP ${res.status}`;
        lastErr = new Error(errMsg);
        const isRetryable =
          [429, 500, 502, 503, 504].includes(res.status) ||
          /high demand|overloaded|unavailable|quota|rate|resource_exhausted|not found/i.test(errMsg);
        if (!isRetryable) {
          throw lastErr;
        }
      }

      if (!data) {
        throw lastErr || new Error('所有備援模型目前皆忙碌，請稍後再試');
      }
    } else {
      throw new Error('未設定 Gemini API Key 或登入代理');
    }

    if (!silent && usedModel !== aiConfig.model) {
      showToast(`已自動切換備援模型：${usedModel}`);
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const answerParts = parts.filter((p) => p && !p.thought && typeof p.text === 'string');
    const rawText = (answerParts.length ? answerParts : parts)
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    const cleanText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
    let parsed = null;
    try {
      parsed = JSON.parse(cleanText);
    } catch (_e) {
      const match = cleanText.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
        } catch (_e2) {}
      }
    }

    if (!parsed && !cleanText) {
      const reason = data?.candidates?.[0]?.finishReason || 'EMPTY_RESPONSE';
      throw new Error(`模型未回傳文字（${reason}），請再試一次或切換模型`);
    }

    return {
      jp: parsed && parsed.jp ? String(parsed.jp).trim() : cleanText,
      zh: parsed && parsed.zh ? String(parsed.zh).trim() : cleanText,
      mood: parsed && parsed.mood ? String(parsed.mood).trim() : 'auto',
      kanbanActions: parsed && Array.isArray(parsed.kanbanActions) ? parsed.kanbanActions : [],
      usedModel
    };
  }

  async function callGeminiAsEchidna(userText) {
    const useLocalKey = Boolean(aiConfig.apiKey);
    const useServerProxy = !useLocalKey && Boolean(currentUser && serverGeminiEnabled);

    if (!useLocalKey && !useServerProxy) {
      showToast(
        serverGeminiEnabled && !currentUser
          ? '請登入 Google 使用安全代理，或設定本機 API Key'
          : '請先設定免費 Gemini API Key'
      );
      openPanel('ai');
      return;
    }
    if (isAiBusy) return;

    hasUserSwitchedDialogue = true;
    isShowingWeatherGreeting = false;
    isAiBusy = true;
    const inputEl = document.getElementById('geminiChatInput');
    const sendBtn = document.getElementById('geminiSendBtn');
    if (sendBtn) sendBtn.disabled = true;

    document.getElementById('jpLine').textContent = 'ふむ、少し考えさせてくれ……';
    const isWeatherAsk = WEATHER_QUERY_REGEX.test(userText);
    document.getElementById('zhLine').textContent = isWeatherAsk
      ? '嗯，我幫你查一下即時天氣……'
      : useServerProxy
      ? '嗯，讓我想想……（透過安全代理連線 Gemini）'
      : '嗯，讓我想想……（正在連線 Gemini）';
    stopVoicePlayback(true);

    let extraWeatherSummary = '';
    if (isWeatherAsk) {
      extraWeatherSummary = await resolveExtraWeatherContext(userText);
    }

    const systemPrompt = buildEchidnaSystemPrompt(extraWeatherSummary);
    const contents = [
      ...chatHistory.slice(-12).map((m) => ({ role: m.role, parts: [{ text: m.raw }] })),
      { role: 'user', parts: [{ text: userText }] }
    ];

    try {
      const { jp, zh, mood, kanbanActions } = await callGeminiJson({
        systemInstruction: systemPrompt,
        contents,
        useLocalKey,
        useServerProxy,
        silent: false,
        onFallbackModel: (candidateModel) => {
          document.getElementById('zhLine').textContent = `原模型暫時忙碌，自動切換至 ${candidateModel} 重試中……`;
        }
      });

      chatHistory.push({ role: 'user', raw: userText, display: userText });
      chatHistory.push({ role: 'model', raw: JSON.stringify({ jp, zh, mood }), display: zh });
      if (chatHistory.length > 20) chatHistory = chatHistory.slice(-20);
      saveChatHistory();

      if (Array.isArray(kanbanActions) && kanbanActions.length > 0) {
        applyAiKanbanActions(kanbanActions);
      }

      if (inputEl) inputEl.value = '';

      if (mood === 'shock') {
        isShocked = true;
        const stage = document.getElementById('stage');
        stage.classList.remove('shock-shake');
        void stage.offsetWidth;
        stage.classList.add('shock-shake');
        updateSceneVisuals(false);
        scheduleShockRecovery({
          refreshDialogueAfter: false,
          waitForVoice: Boolean(aiConfig.autoSpeak)
        });
      } else {
        isShocked = false;
        cancelShockRecovery();
        updateSceneVisuals(false);
      }

      document.getElementById('jpLine').textContent = jp;
      document.getElementById('zhLine').textContent = zh;
      const counterEl = document.getElementById('lineCounter');
      if (counterEl) counterEl.textContent = 'AI';

      if (live2dActive && window.EchidnaLive2D && window.EchidnaLive2D.isReady()) {
        window.EchidnaLive2D.reactToAiReply({ mood, jp, zh });
      }

      if (aiConfig.autoSpeak) {
        playCurrentVoice(null, mood === 'shock' ? { onEnded: notifyShockVoiceEnded } : null);
      }
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      document.getElementById('jpLine').textContent = 'おや、通信がうまくいかなかったみたいだよ。';
      if (/429|quota|rate/i.test(msg)) {
        document.getElementById('zhLine').textContent = '目前免費額度請求太頻繁，請稍候一分鐘再試，或切換成 Flash-Lite 模型。';
      } else if (/400|401|403|api key|permission/i.test(msg)) {
        document.getElementById('zhLine').textContent = '驗證失敗，請檢查本機 API Key 或重新登入 Google 帳號。';
      } else {
        document.getElementById('zhLine').textContent = `連線失敗：${msg.slice(0, 80)}`;
      }
      showToast('Gemini 連線發生錯誤');
    } finally {
      isAiBusy = false;
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  async function testGeminiConnection() {
    const keyInput = document.getElementById('aiKeyInput');
    const key = keyInput ? keyInput.value.trim() : aiConfig.apiKey;
    const sel = document.getElementById('aiModelSelect');
    const custom = document.getElementById('aiCustomModelInput');
    const model = sel && sel.value === '__custom__' ? (custom.value.trim() || DEFAULT_AI_CONFIG.model) : (sel ? sel.value : aiConfig.model);

    if (!key && currentUser && serverGeminiEnabled) {
      showToast('正在測試雲端安全代理連線...');
      try {
        const idToken = await window.EchidnaCloud.getIdToken();
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({ model, testMode: true })
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(d?.message || d?.error || `HTTP ${res.status}`);
        }
        aiConfig.model = model;
        saveAiConfig();
        showToast(`雲端安全代理連線成功（${d.usedModel || model}）`);
        renderPanelContent('ai');
      } catch (err) {
        showToast('連線失敗：' + String(err.message || err).slice(0, 42));
      }
      return;
    }

    if (!key) {
      showToast('請先貼上 Gemini API Key');
      return;
    }
    showToast('正在測試 Gemini API 連線...');
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
          generationConfig: { maxOutputTokens: 256 }
        })
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d?.error?.message || `HTTP ${res.status}`);
      }
      aiConfig.apiKey = key;
      aiConfig.model = model;
      saveAiConfig();
      showToast('連線成功！已儲存本機金鑰');
      renderPanelContent('ai');
    } catch (err) {
      showToast('連線失敗：' + String(err.message || err).slice(0, 42));
    }
  }

  // =========================================================
  // 8. Utility: Toast
  // =========================================================
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // =========================================================
  // 9. Service Worker & Bootstrap
  // =========================================================
  if ('serviceWorker' in navigator) {
    let swRegistration = null;
    const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);
    let swReloadTriggered = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadControllerAtBoot || swReloadTriggered) return;
      try {
        const lastReload = Number(sessionStorage.getItem('echidna_sw_reload_ts') || '0');
        if (Date.now() - lastReload < 10000) return;
        sessionStorage.setItem('echidna_sw_reload_ts', String(Date.now()));
      } catch (_e) {}
      swReloadTriggered = true;
      window.location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          swRegistration = reg;
          reg.update().catch(() => {});
        })
        .catch((err) => {
          console.warn('Service Worker registration skipped:', err.message);
        });
    });

    const checkSwUpdate = () => {
      if (swRegistration && !document.hidden) {
        swRegistration.update().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', checkSwUpdate);
    window.addEventListener('pageshow', checkSwUpdate);
  }

  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    } catch (_e) {}
  }

  document.addEventListener('DOMContentLoaded', async () => {
    refreshIcons();
    tickClock();
    setInterval(tickClock, 1000);
    updateAiKeyBadge();
    updateCalendarBadge();

    // Determine whether this is the first open today for the weather outfit greeting
    const todayKey = getTodayDateKey();
    try {
      isFirstOpenToday = localStorage.getItem(WEATHER_GREETING_SEEN_KEY) !== todayKey;
    } catch (_e) {
      isFirstOpenToday = true;
    }

    if (window.EchidnaCalendar) {
      window.EchidnaCalendar.init({
        onChange: () => {
          updateCalendarBadge();
          if (activePanel === 'calendar' || activePanel === 'account') {
            renderPanelContent(activePanel);
          }
        }
      });
    }

    // Initialize lazy-loading wardrobe first, then render only the active timeSlot scene or saved wardrobe look
    if (window.EchidnaWardrobe) {
      await window.EchidnaWardrobe.init({
        stageEl: document.getElementById('spriteStage'),
        ambientBgEl: document.getElementById('ambientBg')
      });
      activeWardrobeId = window.EchidnaWardrobe.getActiveWardrobeId();
    }

    if (activeWardrobeId) {
      await applyWardrobeOutfit(activeWardrobeId, {
        persist: false,
        speak: false,
        syncCloud: false,
        updateQuote: !isFirstOpenToday,
        silent: true
      });
      if (isFirstOpenToday) {
        const cachedToday = loadCachedWeatherGreeting(todayKey);
        if (cachedToday) {
          displayWeatherOutfitGreeting(cachedToday);
          markWeatherGreetingSeen(todayKey);
        } else {
          document.getElementById('jpLine').textContent = 'ふむ、今日の台北の天気を確認して、君に合う服装を見てあげよう。';
          document.getElementById('zhLine').textContent = '嗯，讓我先確認一下今天台北的即時天氣，幫你看看適合怎麼穿吧。';
          const counterEl = document.getElementById('lineCounter');
          if (counterEl) counterEl.textContent = '穿搭';
        }
      }
    } else if (isFirstOpenToday) {
      updateSceneVisuals(false);
      const cachedToday = loadCachedWeatherGreeting(todayKey);
      if (cachedToday) {
        displayWeatherOutfitGreeting(cachedToday);
        markWeatherGreetingSeen(todayKey);
      } else {
        // Show instant weather-checking prompt until live Taipei weather resolves (~200ms)
        document.getElementById('jpLine').textContent = 'ふむ、今日の台北の天気を確認して、君に合う服装を見てあげよう。';
        document.getElementById('zhLine').textContent = '嗯，讓我先確認一下今天台北的即時天氣，幫你看看適合怎麼穿吧。';
        const counterEl = document.getElementById('lineCounter');
        if (counterEl) counterEl.textContent = '穿搭';
      }
    } else {
      updateSceneVisuals(true);
    }

    updateWardrobeIndicatorUI();

    // Fetch full 150 greetings & live Taipei weather in parallel
    loadGreetingsData();
    fetchTaipeiWeather(false);

    // Initialize Live2D WebGL2 interactive model (race-free with ES module load)
    updateLive2DToggleUI();
    let live2dBootstrapped = false;
    function initEchidnaLive2DIfReady() {
      if (live2dBootstrapped || !window.EchidnaLive2D) return;
      live2dBootstrapped = true;
      live2dSupported = window.EchidnaLive2D.isSupported();
      if (!live2dSupported) {
        live2dActive = false;
        updateLive2DToggleUI();
        return;
      }
      const canLive2DCurrent = !activeWardrobeId || isLive2DSupportedOutfit(activeWardrobeId);
      if (live2dPreferred && canLive2DCurrent) {
        enableLive2DMode({ silent: true, outfitId: activeWardrobeId || 'default' });
      } else {
        updateLive2DToggleUI();
      }
    }
    initEchidnaLive2DIfReady();
    window.addEventListener('echidna-live2d-ready', initEchidnaLive2DIfReady);

    // Top-bar Live2D <-> Static Sprite toggle button
    const live2dToggleBtn = document.getElementById('live2dToggleBtn');
    if (live2dToggleBtn) {
      live2dToggleBtn.addEventListener('click', async () => {
        if (live2dActive) {
          live2dPreferred = false;
          saveLive2DPreference(false);
          disableLive2DMode({ silent: false });
          if (activeWardrobeId && window.EchidnaWardrobe) {
            window.EchidnaWardrobe.activateWardrobeItem(activeWardrobeId, { persist: false });
          }
        } else {
          const keepLive2DSkin = activeWardrobeId && isLive2DSupportedOutfit(activeWardrobeId);
          if (activeWardrobeId && !keepLive2DSkin) {
            activeWardrobeId = null;
            window.EchidnaWardrobe?.clearWardrobeSelection({ persist: true });
            updateSceneVisuals(false);
            updateWardrobeIndicatorUI();
            syncStateToCloud(true);
          }
          live2dPreferred = true;
          saveLive2DPreference(true);
          const ok = await enableLive2DMode({
            silent: false,
            outfitId: keepLive2DSkin ? activeWardrobeId : 'default'
          });
          if (!ok) {
            updateLive2DToggleUI();
          }
        }
      });
    }

    // Collapsible Live2D Action & Expression Mini Dock
    const live2dActionDock = document.getElementById('live2dActionDock');
    const live2dActionToggleBtn = document.getElementById('live2dActionToggleBtn');
    const live2dActionMenu = document.getElementById('live2dActionMenu');
    if (live2dActionToggleBtn) {
      live2dActionToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setLive2DActionDockOpen(!live2dActionDockOpen);
        syncLive2DActionDockUI();
      });
    }
    if (live2dActionMenu) {
      live2dActionMenu.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-l2d-action]');
        if (!btn) return;
        e.stopPropagation();
        const l2d = window.EchidnaLive2D;
        if (!l2d || !l2d.isReady()) {
          showToast('Live2D 尚未載入完成');
          return;
        }
        const action = btn.getAttribute('data-l2d-action');
        if (action === 'demo') {
          const isOn = l2d.toggleDemoMode();
          syncLive2DActionDockUI();
          showToast(isOn ? '已開啟律動搖擺（Demo 模式）' : '已關閉律動搖擺');
          return;
        }
        const actionConfigs = {
          smile: { expr: 'smile', gesture: 'nod', impulse: 0.45, toast: '表情：溫柔微笑' },
          surprised: { expr: 'surprised', gesture: 'surprised_bounce', impulse: 0.95, toast: '表情：驚訝反應' },
          study: { expr: 'study', gesture: 'nod', impulse: 0.28, toast: '表情：專注思考' },
          shy: { expr: 'shy', gesture: 'shy_fidget', impulse: 0.55, toast: '表情：微羞臉紅' }
        };
        const cfg = actionConfigs[action];
        if (!cfg) return;
        l2d.triggerExpression(cfg.expr, 4500, cfg.impulse);
        l2d.playGesture(cfg.gesture, 2.2);
        syncLive2DActionDockUI();
        showToast(cfg.toast);
      });
    }
    document.addEventListener('click', (e) => {
      if (live2dActionDockOpen && live2dActionDock && !live2dActionDock.contains(e.target)) {
        setLive2DActionDockOpen(false);
      }
    });

    // Dressing Room (3x3 Wardrobe Modal) controls
    const wardrobeOpenBtn = document.getElementById('wardrobeOpenBtn');
    const wardrobeCloseBtn = document.getElementById('wardrobeCloseBtn');
    const wardrobeModalBackdrop = document.getElementById('wardrobeModalBackdrop');
    const wardrobeGrid = document.getElementById('wardrobeGrid');
    const wardrobeRestoreAutoBtn = document.getElementById('wardrobeRestoreAutoBtn');

    if (wardrobeOpenBtn) {
      wardrobeOpenBtn.addEventListener('click', openWardrobeModal);
    }
    if (wardrobeCloseBtn) {
      wardrobeCloseBtn.addEventListener('click', closeWardrobeModal);
    }
    if (wardrobeModalBackdrop) {
      wardrobeModalBackdrop.addEventListener('click', closeWardrobeModal);
    }
    if (wardrobeGrid) {
      wardrobeGrid.addEventListener('click', async (e) => {
        const card = e.target.closest('.wardrobe-item[data-wardrobe-id]');
        if (!card) return;
        const itemId = card.getAttribute('data-wardrobe-id');
        if (!itemId) return;
        await applyWardrobeOutfit(itemId, {
          persist: true,
          speak: true,
          syncCloud: true,
          updateQuote: true
        });
        closeWardrobeModal();
      });
    }
    if (wardrobeRestoreAutoBtn) {
      wardrobeRestoreAutoBtn.addEventListener('click', () => {
        restoreAutoHomeMode({ persist: true, syncCloud: true, refreshDialogue: true });
        closeWardrobeModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && wardrobeModalOpen) {
        closeWardrobeModal();
      }
    });

    // Scene pills
    document.querySelectorAll('.scene-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        hasUserSwitchedDialogue = true;
        isShowingWeatherGreeting = false;
        const activeItem = activeWardrobeId && window.EchidnaWardrobe
          ? window.EchidnaWardrobe.getActiveWardrobeItem()
          : null;
        const keepLayeredOutfit = Boolean(
          activeItem && ((live2dActive && isLive2DSupportedOutfit(activeWardrobeId)) || activeItem.transparentSprite)
        );
        const hadWardrobe = Boolean(activeWardrobeId);
        if (hadWardrobe && !keepLayeredOutfit) {
          activeWardrobeId = null;
          window.EchidnaWardrobe?.clearWardrobeSelection({ persist: true });
          updateWardrobeIndicatorUI();
          syncStateToCloud(true);
        }
        const nextMode = btn.getAttribute('data-scene-mode');
        sceneMode = VALID_SCENE_MODES.has(nextMode) ? nextMode : 'day';
        saveSceneModePreference(sceneMode);
        isShocked = false;
        cancelShockRecovery();
        if (window.EchidnaLive2D) {
          window.EchidnaLive2D.clearTemporaryExpression();
        }
        if (activePanel && sceneMode !== 'study') closeDrawer();
        updateSceneVisuals(!keepLayeredOutfit);
        if (hadWardrobe && !keepLayeredOutfit && live2dPreferred && window.EchidnaLive2D && window.EchidnaLive2D.isSupported()) {
          enableLive2DMode({ silent: true });
        }
      });
    });

    // Side panel buttons (Calendar & Kanban)
    document.querySelectorAll('.side-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        openPanel(btn.getAttribute('data-panel'));
      });
    });

    document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);

    // Poke Echidna -> Shock Easter Egg
    document.getElementById('pokeZone').addEventListener('click', (e) => {
      triggerShockEasterEgg(e.clientX, e.clientY);
    });

    // Weather refresh
    document.getElementById('weatherRefreshBtn').addEventListener('click', () => {
      fetchTaipeiWeather(true);
    });

    // PWA install guide button
    document.getElementById('pwaGuideBtn').addEventListener('click', () => {
      openPanel('pwa');
    });

    // Gemini AI settings button
    document.getElementById('aiSettingsBtn').addEventListener('click', () => {
      openPanel('ai');
    });

    // Google Auth & Account controls
    const authSignInBtn = document.getElementById('authSignInBtn');
    if (authSignInBtn) {
      authSignInBtn.addEventListener('click', handleGoogleSignIn);
    }
    const authAccountBtn = document.getElementById('authAccountBtn');
    if (authAccountBtn) {
      authAccountBtn.addEventListener('click', () => {
        openPanel('account');
      });
    }
    const authSignOutBtn = document.getElementById('authSignOutBtn');
    if (authSignOutBtn) {
      authSignOutBtn.addEventListener('click', handleGoogleSignOut);
    }

    // Initialize Firebase Auth & Cloud Firestore Sync (race-free with ES module load)
    let cloudInitialized = false;
    function initEchidnaCloudIfReady() {
      if (cloudInitialized || !window.EchidnaCloud) return;
      cloudInitialized = true;
      window.EchidnaCloud.init({
        getLocalState: () => getSyncableLocalState(),
        onAuthChange: (user) => {
          currentUser = user;
          updateAuthUI();
          if (user) {
            if (window.EchidnaCalendar && window.EchidnaCloud.hasCalendarAccess()) {
              window.EchidnaCalendar.refresh();
            }
            if (isFirstOpenToday && latestWeather) {
              enhanceWeatherGreetingWithGemini(latestWeather, getTodayDateKey());
            }
          } else if (window.EchidnaCalendar) {
            window.EchidnaCalendar.reset();
            updateCalendarBadge();
          }
          if (activePanel === 'account' || activePanel === 'ai' || activePanel === 'calendar') {
            renderPanelContent(activePanel);
          }
        },
        onCloudData: (cloudData, meta) => {
          if (meta && meta.firstUpload) {
            showToast('首次登入：已將本機資料自動上傳至雲端');
            if (activePanel === 'account') renderPanelContent('account');
            return;
          }
          if (cloudData) {
            applyCloudState(cloudData);
            if (meta && meta.initialLoad) {
              showToast('已從雲端載入你的個人資料');
            }
          }
        },
        onSyncStatus: (statusObj) => {
          syncState = statusObj;
          updateAuthUI();
          if (activePanel === 'account') {
            renderPanelContent('account');
          }
        },
        onServerConfig: (cfg) => {
          serverGeminiEnabled = Boolean(cfg && cfg.serverGeminiEnabled);
          updateAiKeyBadge();
          if (serverGeminiEnabled && currentUser && isFirstOpenToday && latestWeather) {
            enhanceWeatherGreetingWithGemini(latestWeather, getTodayDateKey());
          }
          if (activePanel === 'ai') {
            renderPanelContent('ai');
          }
        },
        onCalendarAuthChange: () => {
          updateCalendarBadge();
          if (activePanel === 'calendar' || activePanel === 'account') {
            renderPanelContent(activePanel);
          }
        }
      });
    }
    initEchidnaCloudIfReady();
    window.addEventListener('echidna-cloud-ready', initEchidnaCloudIfReady);

    // Gemini chat form submit
    document.getElementById('geminiChatForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const inputEl = document.getElementById('geminiChatInput');
      const text = inputEl.value.trim();
      if (!text) return;
      callGeminiAsEchidna(text);
    });

    // Dialogue controls (preserves the 150-greeting shuffled loop)
    document.getElementById('dialogueClickArea').addEventListener('click', () => {
      hasUserSwitchedDialogue = true;
      isShowingWeatherGreeting = false;
      renderCurrentDialogue(true);
    });
    document.getElementById('nextLineBtn').addEventListener('click', () => {
      hasUserSwitchedDialogue = true;
      isShowingWeatherGreeting = false;
      renderCurrentDialogue(true);
    });
    updateMuteButtonUI();
    document.getElementById('voicePlayBtn').addEventListener('click', () => {
      if (isPlayingVoice) {
        stopVoicePlayback(false);
      } else if (isMuted) {
        showToast('語音目前已關閉，請先點擊右側喇叭開啟');
      } else {
        playCurrentVoice();
      }
    });
    document.getElementById('bgmBtn').addEventListener('click', toggleBGM);
    const hideDialogueBtn = document.getElementById('hideDialogueBtn');
    const showDialogueBtn = document.getElementById('showDialogueBtn');
    const setDialogueHidden = (hidden) => {
      const stage = document.getElementById('stage');
      if (stage) stage.classList.toggle('dialogue-hidden', Boolean(hidden));
      const sec = document.getElementById('dialogueSection');
      if (sec) sec.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    };
    if (hideDialogueBtn) {
      hideDialogueBtn.addEventListener('click', () => setDialogueHidden(true));
    }
    if (showDialogueBtn) {
      showDialogueBtn.addEventListener('click', () => setDialogueHidden(false));
    }
    document.getElementById('muteBtn').addEventListener('click', () => {
      isMuted = !isMuted;
      saveVoiceMutedPreference(isMuted);
      updateMuteButtonUI();
      if (isMuted) stopVoicePlayback(false);
      showToast(isMuted ? '已關閉語音' : '已開啟語音');
    });

    // Delegated events inside drawerBody
    const drawerBody = document.getElementById('drawerBody');
    drawerBody.addEventListener('submit', (e) => {
      e.preventDefault();
      if (e.target.id === 'addKanbanForm') {
        const input = document.getElementById('addKanbanInput');
        const val = input.value.trim();
        if (!val) return;
        appData.kanban.unshift({ id: 'k' + Date.now(), title: val, col: 'todo' });
        saveState();
        renderPanelContent('kanban');
      } else if (e.target.id === 'aiConfigForm') {
        const keyEl = document.getElementById('aiKeyInput');
        const selEl = document.getElementById('aiModelSelect');
        const customEl = document.getElementById('aiCustomModelInput');
        const autoSpeakEl = document.getElementById('aiAutoSpeakChk');
        const shareCtxEl = document.getElementById('aiShareContextChk');
        const ttsEngineEl = document.getElementById('ttsEngineSelect');
        const ttsVoiceEl = document.getElementById('ttsVoiceSelect');
        const ttsStyleEl = document.getElementById('ttsStyleSelect');

        aiConfig.apiKey = keyEl.value.trim();
        aiConfig.model =
          selEl.value === '__custom__'
            ? customEl.value.trim() || DEFAULT_AI_CONFIG.model
            : selEl.value;
        aiConfig.autoSpeak = Boolean(autoSpeakEl.checked);
        aiConfig.shareContext = Boolean(shareCtxEl.checked);
        if (ttsEngineEl) {
          aiConfig.ttsEngine = ttsEngineEl.value === 'browser' ? 'browser' : 'gemini';
        }
        if (ttsVoiceEl && TTS_VOICES.some((v) => v.id === ttsVoiceEl.value)) {
          aiConfig.ttsVoice = ttsVoiceEl.value;
        }
        if (ttsStyleEl && TTS_STYLES.some((s) => s.id === ttsStyleEl.value)) {
          aiConfig.ttsStyle = ttsStyleEl.value;
        }
        saveAiConfig();
        showToast(
          aiConfig.apiKey
            ? '已儲存 Gemini 與語音設定'
            : currentUser && serverGeminiEnabled
            ? '已儲存設定（使用雲端安全代理）'
            : '已儲存設定（尚未填入 API Key）'
        );
        renderPanelContent('ai');
      }
    });

    drawerBody.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'aiModelSelect') {
        const customInput = document.getElementById('aiCustomModelInput');
        if (customInput) {
          customInput.classList.toggle('hidden', e.target.value !== '__custom__');
        }
      } else if (e.target && e.target.id === 'ttsEngineSelect') {
        const wrap = document.getElementById('geminiVoiceOptsWrap');
        if (wrap) {
          wrap.classList.toggle('hidden', e.target.value !== 'gemini');
        }
      }
    });

    drawerBody.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;

      if (btn.hasAttribute('data-move-kanban')) {
        const id = btn.getAttribute('data-move-kanban');
        const k = appData.kanban.find((x) => x.id === id);
        const order = ['todo', 'doing', 'done'];
        if (k) {
          k.col = order[(order.indexOf(k.col) + 1) % order.length];
          saveState();
          renderPanelContent('kanban');
        }
      } else if (btn.hasAttribute('data-del-kanban')) {
        const id = btn.getAttribute('data-del-kanban');
        appData.kanban = appData.kanban.filter((x) => x.id !== id);
        saveState();
        renderPanelContent('kanban');
      } else if (btn.id === 'calendarRefreshBtn') {
        if (window.EchidnaCalendar) {
          window.EchidnaCalendar.refresh({ force: true }).then((r) => {
            if (r && r.ok) showToast('已更新 Google 行事曆');
          });
        }
      } else if (btn.id === 'calendarAuthBtn') {
        if (window.EchidnaCalendar) {
          window.EchidnaCalendar.authorizeAndRefresh().then((r) => {
            if (r && r.ok) {
              showToast('已完成 Google 行事曆授權');
            } else if (r && r.needsStandaloneWindow && r.standaloneUrl) {
              authPopupFallbackUrl = r.standaloneUrl;
              openPanel('account');
              renderPanelContent('account');
              showToast('請在新視窗開啟頁面完成授權');
            } else if (r && r.message) {
              showToast(r.message.slice(0, 36));
            }
          });
        }
      } else if (btn.id === 'calendarSignInBtn') {
        handleGoogleSignIn();
      } else if (btn.id === 'triggerNativeInstallBtn' && deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.finally(() => {
          deferredInstallPrompt = null;
          renderPanelContent('pwa');
        });
      } else if (btn.id === 'pwaForceRefreshBtn') {
        btn.disabled = true;
        showToast('正在清除舊快取並重新載入最新版...');
        Promise.resolve()
          .then(async () => {
            if ('caches' in window) {
              const keys = await caches.keys();
              await Promise.all(keys.map((k) => caches.delete(k)));
            }
            if ('serviceWorker' in navigator) {
              const regs = await navigator.serviceWorker.getRegistrations();
              await Promise.all(regs.map((r) => r.update().catch(() => {})));
            }
          })
          .finally(() => {
            window.location.reload();
          });
      } else if (btn.id === 'toggleKeyVisBtn') {
        const inp = document.getElementById('aiKeyInput');
        if (inp) {
          const isPwd = inp.type === 'password';
          inp.type = isPwd ? 'text' : 'password';
          btn.textContent = isPwd ? '隱藏' : '顯示';
        }
      } else if (btn.id === 'previewVoiceBtn') {
        const keyEl = document.getElementById('aiKeyInput');
        const engineEl = document.getElementById('ttsEngineSelect');
        const voiceEl = document.getElementById('ttsVoiceSelect');
        const styleEl = document.getElementById('ttsStyleSelect');
        const previewOpts = {
          apiKey: keyEl ? keyEl.value.trim() : aiConfig.apiKey,
          ttsEngine: engineEl ? engineEl.value : aiConfig.ttsEngine,
          ttsVoice: voiceEl ? voiceEl.value : aiConfig.ttsVoice,
          ttsStyle: styleEl ? styleEl.value : aiConfig.ttsStyle,
          isPreview: true
        };
        const sampleJp = 'おはよう、君。今日も私と一緒に紅茶を飲みながら、ゆっくり頑張ろうね。';
        showToast(
          previewOpts.ttsEngine === 'gemini' && (previewOpts.apiKey || (currentUser && serverGeminiEnabled))
            ? `正在生成 ${previewOpts.ttsVoice} 溫柔日語試聽...`
            : '正在以瀏覽器語音試聽...'
        );
        playCurrentVoice(sampleJp, previewOpts);
      } else if (btn.id === 'testAiKeyBtn') {
        testGeminiConnection();
      } else if (btn.id === 'clearAiKeyBtn') {
        aiConfig.apiKey = '';
        saveAiConfig();
        showToast('已從本機移除 API Key');
        renderPanelContent('ai');
      } else if (btn.id === 'clearChatHistoryBtn') {
        chatHistory = [];
        saveChatHistory({ immediate: true });
        showToast('已清除對話記憶');
        renderPanelContent('ai');
      } else if (btn.id === 'panelSignInBtn' || btn.id === 'aiPanelSignInBtn') {
        handleGoogleSignIn();
      } else if (btn.id === 'panelSignOutBtn') {
        handleGoogleSignOut();
      } else if (btn.id === 'panelSyncNowBtn') {
        if (window.EchidnaCloud && currentUser) {
          window.EchidnaCloud.forceSyncNow(getSyncableLocalState())
            .then(() => showToast('已立即同步至雲端'))
            .catch(() => showToast('雲端同步失敗，請稍後再試'));
        }
      }
    });
  });
})();
