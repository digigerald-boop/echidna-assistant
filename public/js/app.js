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
  const GREETINGS_URL = '/data/greetings.json';

  const DEFAULT_DATA = {
    needs: [
      { id: 'n1', text: '確認本週專案進度與待辦優先順序', tag: '今日優先', done: false },
      { id: 'n2', text: '回覆重要信件並整理行事曆空檔', tag: '工作', done: false },
      { id: 'n3', text: '測試新生成的立體光影助理主頁', tag: '個人', done: false },
      { id: 'n4', text: '補齊艾姬多娜五張立繪差分', tag: '已完成', done: true }
    ],
    topics: [
      { id: 't1', title: 'Meta Muse AI 登台實測：台灣 11 家夥伴好用嗎？', status: '撰寫中', starred: true },
      { id: 't2', title: '不用訂閱也能做！用 Gemini Canvas 打造專屬二次元助理主頁', status: '靈感', starred: true },
      { id: 't3', title: '2026 年底個人 AI Agent 隱私設定檢查清單', status: '待研究', starred: false }
    ],
    threads: [
      { id: 'th1', text: '今天花 10 分鐘把艾姬多娜做成會隨早中晚換裝的個人助理主頁，點她還會嚇到噴茶，這才是 AI 的正確打開方式吧 ☕✨', time: '剛剛草擬' },
      { id: 'th2', text: '發現昏暗書房＋體積光厚塗畫風跟視覺小說 UI 超搭，工作模式切過去瞬間有種熬夜趕稿的儀式感。', time: '昨日草擬' }
    ],
    xTrends: [
      { id: 'x1', cat: 'AI', tag: '#MuseNetwork', title: 'Meta 推出 Muse Network，AI 代理可互相加密協調行程', heat: '12.8 萬討論', saved: false },
      { id: 'x2', cat: 'AI', tag: '#GeminiCanvas', title: '視覺小說風個人儀表板爆紅，創作者紛紛自製角色立繪', heat: '8.4 萬討論', saved: false },
      { id: 'x3', cat: '科技', tag: '#WindowsApp', title: '桌面端 AI 代理權限控管與本機檔案安全成熱議焦點', heat: '5.1 萬討論', saved: false },
      { id: 'x4', cat: '動漫', tag: '#ReZero', title: '強欲魔女艾姬多娜茶會名場面二創與厚塗同人新作', heat: '6.9 萬討論', saved: false }
    ],
    kanban: [
      { id: 'k1', title: '整理本週靈感選題清單', col: 'todo' },
      { id: 'k2', title: '優化互動儀表板語音與 BGM', col: 'doing' },
      { id: 'k3', title: '收集艾姬多娜參考素材並生成五張差分', col: 'done' },
      { id: 'k4', title: '撰寫本週工作週報摘要', col: 'todo' }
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

  const DEFAULT_AI_CONFIG = {
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    autoSpeak: true,
    shareContext: true
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_DATA));
      const parsed = JSON.parse(raw);
      return {
        needs: Array.isArray(parsed.needs) ? parsed.needs : DEFAULT_DATA.needs,
        topics: Array.isArray(parsed.topics) ? parsed.topics : DEFAULT_DATA.topics,
        threads: Array.isArray(parsed.threads) ? parsed.threads : DEFAULT_DATA.threads,
        xTrends: Array.isArray(parsed.xTrends) ? parsed.xTrends : DEFAULT_DATA.xTrends,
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
      return {
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
        model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_AI_CONFIG.model,
        autoSpeak: parsed.autoSpeak !== false,
        shareContext: parsed.shareContext !== false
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
  let sceneMode = 'auto'; // 'auto' | 'day' | 'sunset' | 'night' | 'study'
  let activePanel = null;
  let isShocked = false;
  let shockTimer = null;
  let xFilter = '全部';
  let isAiBusy = false;
  let currentUser = null;
  let serverGeminiEnabled = false;
  let syncState = { status: 'local', detail: '本機模式', at: Date.now() };
  let authPopupFallbackUrl = '';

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
        renderCurrentDialogue(false);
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

  function getEffectiveScene() {
    if (isShocked) return 'shock';
    if (activePanel) return 'study';
    if (sceneMode === 'auto') return getAutoTimeScene();
    return sceneMode;
  }

  function updateSceneVisuals(forceDialogueRefresh = false) {
    const target = getEffectiveScene();
    const activeOutfit = window.EchidnaWardrobe
      ? window.EchidnaWardrobe.activateScene(target)
      : null;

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
  function triggerShockEasterEgg(clientX, clientY) {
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

    isShocked = true;
    stage.classList.remove('shock-shake');
    void stage.offsetWidth;
    stage.classList.add('shock-shake');

    updateSceneVisuals(false);
    renderCurrentDialogue(true);
    playCurrentVoice();
    showToast('觸發彩蛋：大驚噴茶飛書！');

    if (shockTimer) clearTimeout(shockTimer);
    shockTimer = setTimeout(() => {
      isShocked = false;
      updateSceneVisuals(true);
    }, 4800);
  }

  // =========================================================
  // 4. Live Clock & Taipei Weather (Open-Meteo + Fallback)
  // =========================================================
  const WEEKDAYS = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  let lastAutoScene = getAutoTimeScene();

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

    if (sceneMode === 'auto' && !isShocked && !activePanel) {
      const currentAuto = getAutoTimeScene();
      if (currentAuto !== lastAutoScene) {
        lastAutoScene = currentAuto;
        updateSceneVisuals(true);
      }
    }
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

      if (window.EchidnaWardrobe) {
        window.EchidnaWardrobe.setWeatherTag(weatherTag);
      }

      document.getElementById('weatherTemp').textContent = `${curTemp}°`;
      document.getElementById('weatherDesc').textContent = desc;
      document.getElementById('weatherSub').textContent = `今日 ${tMin}~${tMax}°・降雨 ${rain}%・明日 ${tmMin}~${tmMax}°`;
      if (showFeedback) showToast('已更新台北即時天氣');
    } catch (_err) {
      if (showFeedback) showToast('目前使用離線天氣資訊');
    }
  }

  // =========================================================
  // 5. Voice Synthesis (Japanese) & Web Audio Music Box BGM
  // =========================================================
  let isMuted = false;
  let isPlayingVoice = false;
  let voiceProgressTimer = null;

  function setVoiceUI(playing, progressPct = null) {
    isPlayingVoice = playing;
    const btn = document.getElementById('voicePlayBtn');
    btn.innerHTML = playing
      ? '<i data-lucide="pause" class="w-3.5 h-3.5 fill-current"></i>'
      : '<i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>';
    lucide.createIcons({ root: btn });
    if (progressPct !== null) {
      document.getElementById('voiceProgress').style.width = progressPct + '%';
    }
  }

  function stopVoicePlayback(resetBar = true) {
    if (voiceProgressTimer) {
      clearInterval(voiceProgressTimer);
      voiceProgressTimer = null;
    }
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_e) {}
    }
    setVoiceUI(false, resetBar ? 0 : null);
  }

  function playCurrentVoice() {
    stopVoicePlayback(true);
    const text = document.getElementById('jpLine').textContent.trim();
    if (!text) return;

    setVoiceUI(true, 4);
    const estimatedMs = Math.max(2600, text.length * 145);
    const startTime = Date.now();

    voiceProgressTimer = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(96, Math.round((elapsed / estimatedMs) * 100));
      document.getElementById('voiceProgress').style.width = pct + '%';
      if (elapsed >= estimatedMs + 600 && !('speechSynthesis' in window)) {
        stopVoicePlayback(false);
        document.getElementById('voiceProgress').style.width = '100%';
      }
    }, 90);

    if (!isMuted && 'speechSynthesis' in window) {
      try {
        const voices = window.speechSynthesis.getVoices() || [];
        const jpVoices = voices.filter((v) => v.lang && /^ja([-_]|$)/i.test(v.lang));
        const preferredJp =
          jpVoices.find((v) => /kyoko|nanami|haruka|o-ren|sayaka|google\s*日本語|female/i.test(v.name)) ||
          jpVoices[0] ||
          null;

        if (voices.length > 0 && !preferredJp) {
          showToast('系統尚未安裝日文語音包，僅顯示日文字幕');
        } else {
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = 'ja-JP';
          utter.rate = 0.96;
          utter.pitch = 1.08;
          if (preferredJp) utter.voice = preferredJp;

          utter.onend = () => {
            if (voiceProgressTimer) clearInterval(voiceProgressTimer);
            voiceProgressTimer = null;
            setVoiceUI(false, 100);
          };
          utter.onerror = () => {
            if (voiceProgressTimer) clearInterval(voiceProgressTimer);
            voiceProgressTimer = null;
            setVoiceUI(false, 0);
          };
          window.speechSynthesis.speak(utter);
          return;
        }
      } catch (_e) {}
    }

    setTimeout(() => {
      if (isPlayingVoice) {
        stopVoicePlayback(false);
        document.getElementById('voiceProgress').style.width = '100%';
      }
    }, estimatedMs);
  }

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
    needs: { title: '需要你', sub: '待確認與今日優先事項・書房專注模式', icon: 'bell-ring' },
    topics: { title: '選題靈感庫', sub: '管理寫作與創作主題・書房專注模式', icon: 'newspaper' },
    threads: { title: 'Threads 草稿箱', sub: '隨時記錄靈感並一鍵複製・書房專注模式', icon: 'message-circle-heart' },
    xtrends: { title: 'X 熱門趨勢', sub: '關注領域即時話題摘要・書房專注模式', icon: 'flame' },
    kanban: { title: '個人任務看板', sub: '點擊狀態按鈕快速推動進度・書房專注模式', icon: 'kanban-square' },
    weekly: { title: '本週進度週報', sub: '自動彙整你的待辦與看板成果・書房專注模式', icon: 'scroll-text' },
    pwa: { title: '加入手機主畫面 (PWA)', sub: '已內建全螢幕模式、狀態列配色與專屬桌面圖示', icon: 'smartphone' },
    ai: { title: 'Gemini AI 對話設定', sub: '支援本機金鑰與已登入安全代理，絕不寫入程式碼', icon: 'sparkles' },
    account: { title: '帳號與雲端同步', sub: '登入後跨裝置即時同步工作面板與對話紀錄', icon: 'cloud' }
  };

  function updateNeedsBadge() {
    const count = appData.needs.filter((item) => !item.done).length;
    const badge = document.getElementById('needsBadge');
    if (!badge) return;
    badge.textContent = count;
    badge.style.display = count > 0 ? 'flex' : 'none';
  }

  function openPanel(panelKey) {
    if (activePanel === panelKey) {
      closeDrawer();
      return;
    }
    isShocked = false;
    if (shockTimer) clearTimeout(shockTimer);

    activePanel = panelKey;
    const meta = PANEL_META[panelKey];
    document.getElementById('drawerTitle').textContent = meta.title;
    document.getElementById('drawerSubtitle').textContent = meta.sub;
    const iconWrap = document.getElementById('drawerIconWrap');
    iconWrap.innerHTML = `<i data-lucide="${meta.icon}" class="w-4 h-4"></i>`;

    document.querySelectorAll('.side-btn').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-panel') === panelKey);
    });

    renderPanelContent(panelKey);
    document.getElementById('drawerBackdrop').classList.add('open');
    document.getElementById('drawerSheet').classList.add('open');
    document.getElementById('drawerSheet').setAttribute('aria-hidden', 'false');

    updateSceneVisuals(true);
    lucide.createIcons({ root: document.getElementById('drawerSheet') });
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
    if (panelKey === 'needs') {
      const pending = appData.needs.filter((n) => !n.done).length;
      body.innerHTML = `
        <form id="addNeedForm" class="flex gap-2">
          <input id="addNeedInput" type="text" placeholder="新增需要你處理的事項..." class="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53]" />
          <button type="submit" class="rounded-xl bg-[#243b53] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[#1b2e42] transition">新增</button>
        </form>
        <div class="text-[11px] text-slate-500 flex justify-between">
          <span>尚有 <strong class="text-rose-600">${pending}</strong> 項待處理</span>
          <span>點擊項目切換完成狀態</span>
        </div>
        <div class="space-y-2">
          ${appData.needs
            .map(
              (item) => `
            <div class="flex items-center gap-2.5 rounded-xl bg-white/90 border border-slate-200/80 px-3 py-2.5 shadow-sm">
              <button type="button" data-toggle-need="${item.id}" class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                item.done ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'
              }">
                ${item.done ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : ''}
              </button>
              <div class="flex-1 min-w-0">
                <div class="text-xs font-medium ${item.done ? 'line-through text-slate-400' : 'text-slate-800'}">${escapeHtml(item.text)}</div>
              </div>
              <span class="text-[10px] px-2 py-0.5 rounded-full ${
                item.done ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
              } font-medium shrink-0">${escapeHtml(item.tag)}</span>
              <button type="button" data-del-need="${item.id}" class="text-slate-400 hover:text-rose-500 p-1" aria-label="刪除">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } else if (panelKey === 'topics') {
      body.innerHTML = `
        <form id="addTopicForm" class="flex gap-2">
          <input id="addTopicInput" type="text" placeholder="輸入新選題或研究點子..." class="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53]" />
          <button type="submit" class="rounded-xl bg-[#243b53] text-white px-3.5 py-2 text-xs font-semibold hover:bg-[#1b2e42] transition">加入</button>
        </form>
        <div class="space-y-2">
          ${appData.topics
            .map(
              (t) => `
            <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 shadow-sm flex items-start gap-2.5">
              <button type="button" data-star-topic="${t.id}" class="mt-0.5 ${t.starred ? 'text-amber-500' : 'text-slate-300'} hover:scale-110 transition">
                <i data-lucide="star" class="w-4 h-4 ${t.starred ? 'fill-current' : ''}"></i>
              </button>
              <div class="flex-1 min-w-0">
                <div class="text-xs font-semibold text-slate-800 leading-snug">${escapeHtml(t.title)}</div>
                <div class="mt-1.5 flex items-center gap-2">
                  <button type="button" data-cycle-topic="${t.id}" class="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition">${escapeHtml(t.status)} ↻</button>
                </div>
              </div>
              <button type="button" data-del-topic="${t.id}" class="text-slate-400 hover:text-rose-500 p-1" aria-label="刪除">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } else if (panelKey === 'threads') {
      body.innerHTML = `
        <form id="addThreadForm" class="space-y-2">
          <textarea id="addThreadInput" rows="2" placeholder="寫下想發在 Threads 的貼文靈感..." class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-[#243b53] resize-none"></textarea>
          <div class="flex justify-end">
            <button type="submit" class="rounded-xl bg-[#243b53] text-white px-3.5 py-1.5 text-xs font-semibold hover:bg-[#1b2e42] transition">存成草稿</button>
          </div>
        </form>
        <div class="space-y-2.5">
          ${appData.threads
            .map(
              (post) => `
            <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 shadow-sm">
              <p class="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap">${escapeHtml(post.text)}</p>
              <div class="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                <span>${escapeHtml(post.time)}</span>
                <div class="flex items-center gap-2">
                  <button type="button" data-copy-thread="${post.id}" class="inline-flex items-center gap-1 text-[#243b53] font-semibold hover:underline">
                    <i data-lucide="copy" class="w-3 h-3"></i>複製
                  </button>
                  <button type="button" data-del-thread="${post.id}" class="text-slate-400 hover:text-rose-500">刪除</button>
                </div>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `;
    } else if (panelKey === 'xtrends') {
      const cats = ['全部', 'AI', '科技', '動漫'];
      const list = xFilter === '全部' ? appData.xTrends : appData.xTrends.filter((x) => x.cat === xFilter);
      body.innerHTML = `
        <div class="flex items-center gap-1.5 flex-wrap">
          ${cats
            .map(
              (c) => `
            <button type="button" data-x-cat="${c}" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
              xFilter === c ? 'bg-[#243b53] text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }">${c}</button>
          `
            )
            .join('')}
        </div>
        <div class="space-y-2">
          ${list
            .map(
              (x) => `
            <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 shadow-sm flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="text-[11px] font-bold text-[#243b53]">${escapeHtml(x.tag)}</span>
                  <span class="text-[10px] text-slate-400">・${escapeHtml(x.heat)}</span>
                </div>
                <p class="text-xs text-slate-700 mt-1 leading-snug">${escapeHtml(x.title)}</p>
              </div>
              <button type="button" data-save-x="${x.id}" class="shrink-0 text-[10px] px-2.5 py-1 rounded-lg font-semibold transition ${
                x.saved ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 hover:bg-[#243b53] hover:text-white text-slate-700'
              }">${x.saved ? '已收選題' : '+ 收選題'}</button>
            </div>
          `
            )
            .join('')}
        </div>
      `;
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
    } else if (panelKey === 'weekly') {
      const needsDone = appData.needs.filter((n) => n.done).length;
      const needsTotal = appData.needs.length;
      const kDone = appData.kanban.filter((k) => k.col === 'done').length;
      const kTotal = appData.kanban.length;
      const totalItems = needsTotal + kTotal;
      const totalDone = needsDone + kDone;
      const pct = totalItems > 0 ? Math.round((totalDone / totalItems) * 100) : 0;

      body.innerHTML = `
        <div class="rounded-xl bg-gradient-to-br from-[#243b53] to-[#1a2a3d] text-white p-3.5 shadow-md">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-200">本週整體達成率</span>
            <span class="text-lg font-bold text-emerald-300 tabular-nums">${pct}%</span>
          </div>
          <div class="mt-2 h-2 rounded-full bg-white/15 overflow-hidden">
            <div class="h-full rounded-full bg-emerald-400 transition-all duration-300" style="width:${pct}%"></div>
          </div>
          <div class="mt-2.5 grid grid-cols-3 gap-2 text-center">
            <div class="rounded-lg bg-white/10 py-1.5">
              <div class="text-sm font-bold">${needsDone}/${needsTotal}</div>
              <div class="text-[10px] text-slate-300">需要你完成</div>
            </div>
            <div class="rounded-lg bg-white/10 py-1.5">
              <div class="text-sm font-bold">${kDone}/${kTotal}</div>
              <div class="text-[10px] text-slate-300">看板已結案</div>
            </div>
            <div class="rounded-lg bg-white/10 py-1.5">
              <div class="text-sm font-bold">${appData.topics.length}</div>
              <div class="text-[10px] text-slate-300">累積選題</div>
            </div>
          </div>
        </div>

        <div class="rounded-xl bg-white/90 border border-slate-200/80 p-3 space-y-1.5">
          <div class="text-xs font-bold text-slate-800">艾姬多娜的本週總評</div>
          <p class="text-xs text-slate-600 leading-relaxed">
            這週你已完成 ${totalDone} 項核心任務，並累積了 ${appData.topics.length} 個創作選題與 ${appData.threads.length} 則社群草稿。維持這個節奏，記得在傍晚喝杯茶喘口氣喔。
          </p>
        </div>

        <button id="copyWeeklyBtn" type="button" class="w-full rounded-xl bg-[#243b53] hover:bg-[#1b2e42] text-white py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition">
          <i data-lucide="clipboard-copy" class="w-3.5 h-3.5"></i>一鍵複製本週週報文字
        </button>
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
            <label class="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
              <span>回覆時自動朗讀日文語音</span>
              <input id="aiAutoSpeakChk" type="checkbox" ${aiConfig.autoSpeak ? 'checked' : ''} class="w-4 h-4 accent-[#243b53]" />
            </label>
            <label class="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
              <span>讓艾姬多娜讀取我的「需要你／看板／選題」</span>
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
            <div class="grid grid-cols-4 gap-1.5 text-center">
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold text-[#243b53]">${appData.needs.length}</div>
                <div class="text-[10px] text-slate-500">需要你</div>
              </div>
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold text-[#243b53]">${appData.topics.length}</div>
                <div class="text-[10px] text-slate-500">選題</div>
              </div>
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold text-[#243b53]">${appData.kanban.length}</div>
                <div class="text-[10px] text-slate-500">看板</div>
              </div>
              <div class="rounded-lg bg-slate-100 py-1.5">
                <div class="text-xs font-bold text-[#243b53]">${Math.floor(chatHistory.length / 2)}</div>
                <div class="text-[10px] text-slate-500">對話輪</div>
              </div>
            </div>
            <p class="text-[11px] text-slate-500 leading-relaxed">
              工作面板（需要你、選題、Threads、X 熱門、看板、週報）與近期 AI 對話紀錄會自動即時同步；本機 Gemini API Key 則僅保存在此裝置，絕不上傳。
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
              未登入時所有資料皆安全保存在本機瀏覽器。登入 Google 後，若雲端尚無資料，會自動將你目前的本機工作面板與對話紀錄合併上傳，並跨裝置即時同步。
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

    lucide.createIcons({ root: body });
  }

  // =========================================================
  // 7. Gemini API Integration & Cloud Sync Wiring
  // =========================================================
  function getSyncableLocalState() {
    return {
      needs: appData.needs,
      topics: appData.topics,
      threads: appData.threads,
      xTrends: appData.xTrends,
      kanban: appData.kanban,
      chatHistory: chatHistory.slice(-20),
      aiPreferences: {
        model: aiConfig.model,
        autoSpeak: aiConfig.autoSpeak,
        shareContext: aiConfig.shareContext
      }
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

    saveState({ skipCloud: true });
    saveChatHistory({ skipCloud: true });
    saveAiConfig({ skipCloud: true });
    updateNeedsBadge();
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
      showToast('已登入 Google，正在啟用雲端同步');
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
      showToast('已登出，切換回本機模式');
      if (activePanel === 'account' || activePanel === 'ai') {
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

  function buildEchidnaSystemPrompt() {
    const nowStr = new Date().toLocaleString('zh-TW', { hour12: false });
    const weatherText = `${document.getElementById('weatherCity').textContent} ${document.getElementById('weatherTemp').textContent} ${document.getElementById('weatherDesc').textContent}`;
    let ctx = `你現在扮演《Re:從零開始的異世界生活》的強欲魔女「艾姬多娜（Echidna）」，同時是使用者專屬的貼身個人助理。
性格：求知慾旺盛、聰明優雅、語氣帶著一點神秘與調皮的關心，喜歡紅茶與知識，日文稱呼對方「君」、自稱「私」。
現在時間：${nowStr}；目前天氣：${weatherText}。`;

    if (aiConfig.shareContext) {
      const todoNeeds = appData.needs.filter((n) => !n.done).map((n) => n.text);
      const doingKanban = appData.kanban.filter((k) => k.col !== 'done').map((k) => `[${k.col}] ${k.title}`);
      const topics = appData.topics.slice(0, 5).map((t) => t.title);
      ctx += `
以下是使用者目前的個人待辦與靈感（只有在對方問到或相關時自然引用）：
- 需要你處理：${todoNeeds.length ? todoNeeds.join('；') : '目前全部清空'}
- 看板進行中／待辦：${doingKanban.length ? doingKanban.join('；') : '無'}
- 選題靈感：${topics.length ? topics.join('；') : '無'}`;
    }

    ctx += `
請嚴格只回傳 JSON 物件，格式為：
{"jp":"自然的日文回覆（1到2句，適合語音朗讀，不要加括號動作描寫）","zh":"對應的繁體中文翻譯（1到2句）","mood":"auto 或 study 或 shock"}
規則：
- 討論工作、待辦、選題或深入分析時 mood 填 "study"；
- 被開玩笑、誇獎、偷襲或驚訝情境時 mood 填 "shock"；
- 其餘日常聊天填 "auto"。`;
    return ctx;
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

    isAiBusy = true;
    const inputEl = document.getElementById('geminiChatInput');
    const sendBtn = document.getElementById('geminiSendBtn');
    if (sendBtn) sendBtn.disabled = true;

    document.getElementById('jpLine').textContent = 'ふむ、少し考えさせてくれ……';
    document.getElementById('zhLine').textContent = useServerProxy
      ? '嗯，讓我想想……（透過安全代理連線 Gemini）'
      : '嗯，讓我想想……（正在連線 Gemini）';
    stopVoicePlayback(true);

    const systemPrompt = buildEchidnaSystemPrompt();
    const contents = [
      ...chatHistory.slice(-12).map((m) => ({ role: m.role, parts: [{ text: m.raw }] })),
      { role: 'user', parts: [{ text: userText }] }
    ];

    const FALLBACK_MODELS = [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-helium',
      'gemini-4-hydrogen'
    ];
    const modelQueue = [
      aiConfig.model,
      ...FALLBACK_MODELS.filter((m) => m !== aiConfig.model)
    ];

    try {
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
            systemInstruction: systemPrompt,
            contents
          })
        });
        const jsonRes = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(jsonRes?.message || jsonRes?.error || `HTTP ${res.status}`);
        }
        data = jsonRes.data;
        usedModel = jsonRes.usedModel || aiConfig.model;
      } else {
        const requestBody = JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                jp: { type: 'STRING' },
                zh: { type: 'STRING' },
                mood: { type: 'STRING', enum: ['auto', 'study', 'shock'] }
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
          if (i > 0) {
            document.getElementById('zhLine').textContent = `原模型暫時忙碌，自動切換至 ${candidateModel} 重試中……`;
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
      }

      if (usedModel !== aiConfig.model) {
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

      const jp = parsed && parsed.jp ? String(parsed.jp).trim() : cleanText;
      const zh = parsed && parsed.zh ? String(parsed.zh).trim() : cleanText;
      const mood = parsed && parsed.mood ? String(parsed.mood).trim() : 'auto';

      chatHistory.push({ role: 'user', raw: userText, display: userText });
      chatHistory.push({ role: 'model', raw: JSON.stringify({ jp, zh, mood }), display: zh });
      if (chatHistory.length > 20) chatHistory = chatHistory.slice(-20);
      saveChatHistory();

      if (inputEl) inputEl.value = '';

      if (mood === 'shock') {
        isShocked = true;
        const stage = document.getElementById('stage');
        stage.classList.remove('shock-shake');
        void stage.offsetWidth;
        stage.classList.add('shock-shake');
        updateSceneVisuals(false);
        if (shockTimer) clearTimeout(shockTimer);
        shockTimer = setTimeout(() => {
          isShocked = false;
          updateSceneVisuals(false);
        }, 5200);
      } else if (mood === 'study' && !activePanel) {
        sceneMode = 'study';
        isShocked = false;
        updateSceneVisuals(false);
      } else {
        isShocked = false;
        updateSceneVisuals(false);
      }

      document.getElementById('jpLine').textContent = jp;
      document.getElementById('zhLine').textContent = zh;
      const counterEl = document.getElementById('lineCounter');
      if (counterEl) counterEl.textContent = 'AI';

      if (aiConfig.autoSpeak) {
        playCurrentVoice();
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
  // 8. Utility: Clipboard & Toast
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

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast('已複製到剪貼簿'),
        () => fallbackCopy(text)
      );
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('已複製到剪貼簿');
    } catch (_e) {
      showToast('無法自動複製，請手動選取');
    }
    ta.remove();
  }

  // =========================================================
  // 9. Service Worker & Bootstrap
  // =========================================================
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service Worker registration skipped:', err.message);
      });
    });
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
    lucide.createIcons();
    tickClock();
    setInterval(tickClock, 1000);
    updateNeedsBadge();
    updateAiKeyBadge();

    // Initialize lazy-loading wardrobe first, then render only the active timeSlot scene
    if (window.EchidnaWardrobe) {
      await window.EchidnaWardrobe.init({
        stageEl: document.getElementById('spriteStage'),
        ambientBgEl: document.getElementById('ambientBg')
      });
    }
    updateSceneVisuals(true);

    // Fetch full 150 greetings & live Taipei weather in parallel
    loadGreetingsData();
    fetchTaipeiWeather(false);

    // Scene pills
    document.querySelectorAll('.scene-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        sceneMode = btn.getAttribute('data-scene-mode');
        isShocked = false;
        if (shockTimer) clearTimeout(shockTimer);
        if (activePanel && sceneMode !== 'study') closeDrawer();
        updateSceneVisuals(true);
      });
    });

    // Side panel buttons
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
          if (activePanel === 'account' || activePanel === 'ai') {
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
          if (activePanel === 'ai') {
            renderPanelContent('ai');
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

    // Dialogue controls
    document.getElementById('dialogueClickArea').addEventListener('click', () => {
      renderCurrentDialogue(true);
    });
    document.getElementById('nextLineBtn').addEventListener('click', () => {
      renderCurrentDialogue(true);
    });
    document.getElementById('voicePlayBtn').addEventListener('click', () => {
      if (isPlayingVoice) {
        stopVoicePlayback(false);
      } else {
        playCurrentVoice();
      }
    });
    document.getElementById('bgmBtn').addEventListener('click', toggleBGM);
    document.getElementById('muteBtn').addEventListener('click', () => {
      isMuted = !isMuted;
      const btn = document.getElementById('muteBtn');
      btn.innerHTML = isMuted
        ? '<i data-lucide="volume-x" class="w-4 h-4 text-rose-500"></i>'
        : '<i data-lucide="volume-2" class="w-4 h-4"></i>';
      lucide.createIcons({ root: btn });
      if (isMuted) stopVoicePlayback(false);
      showToast(isMuted ? '已靜音' : '已取消靜音');
    });

    // Delegated events inside drawerBody
    const drawerBody = document.getElementById('drawerBody');
    drawerBody.addEventListener('submit', (e) => {
      e.preventDefault();
      if (e.target.id === 'addNeedForm') {
        const input = document.getElementById('addNeedInput');
        const val = input.value.trim();
        if (!val) return;
        appData.needs.unshift({ id: 'n' + Date.now(), text: val, tag: '新增', done: false });
        saveState();
        updateNeedsBadge();
        renderPanelContent('needs');
      } else if (e.target.id === 'addTopicForm') {
        const input = document.getElementById('addTopicInput');
        const val = input.value.trim();
        if (!val) return;
        appData.topics.unshift({ id: 't' + Date.now(), title: val, status: '靈感', starred: false });
        saveState();
        renderPanelContent('topics');
      } else if (e.target.id === 'addThreadForm') {
        const input = document.getElementById('addThreadInput');
        const val = input.value.trim();
        if (!val) return;
        appData.threads.unshift({ id: 'th' + Date.now(), text: val, time: '剛剛草擬' });
        saveState();
        renderPanelContent('threads');
      } else if (e.target.id === 'addKanbanForm') {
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

        aiConfig.apiKey = keyEl.value.trim();
        aiConfig.model =
          selEl.value === '__custom__'
            ? customEl.value.trim() || DEFAULT_AI_CONFIG.model
            : selEl.value;
        aiConfig.autoSpeak = Boolean(autoSpeakEl.checked);
        aiConfig.shareContext = Boolean(shareCtxEl.checked);
        saveAiConfig();
        showToast(
          aiConfig.apiKey
            ? '已將 Gemini 設定存於本機'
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
      }
    });

    drawerBody.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;

      if (btn.hasAttribute('data-toggle-need')) {
        const id = btn.getAttribute('data-toggle-need');
        const item = appData.needs.find((n) => n.id === id);
        if (item) {
          item.done = !item.done;
          item.tag = item.done ? '已完成' : '待處理';
          saveState();
          updateNeedsBadge();
          renderPanelContent('needs');
        }
      } else if (btn.hasAttribute('data-del-need')) {
        const id = btn.getAttribute('data-del-need');
        appData.needs = appData.needs.filter((n) => n.id !== id);
        saveState();
        updateNeedsBadge();
        renderPanelContent('needs');
      } else if (btn.hasAttribute('data-star-topic')) {
        const id = btn.getAttribute('data-star-topic');
        const t = appData.topics.find((x) => x.id === id);
        if (t) {
          t.starred = !t.starred;
          saveState();
          renderPanelContent('topics');
        }
      } else if (btn.hasAttribute('data-cycle-topic')) {
        const id = btn.getAttribute('data-cycle-topic');
        const t = appData.topics.find((x) => x.id === id);
        const order = ['靈感', '待研究', '撰寫中', '已完成'];
        if (t) {
          t.status = order[(order.indexOf(t.status) + 1) % order.length];
          saveState();
          renderPanelContent('topics');
        }
      } else if (btn.hasAttribute('data-del-topic')) {
        const id = btn.getAttribute('data-del-topic');
        appData.topics = appData.topics.filter((x) => x.id !== id);
        saveState();
        renderPanelContent('topics');
      } else if (btn.hasAttribute('data-copy-thread')) {
        const id = btn.getAttribute('data-copy-thread');
        const post = appData.threads.find((x) => x.id === id);
        if (post) copyText(post.text);
      } else if (btn.hasAttribute('data-del-thread')) {
        const id = btn.getAttribute('data-del-thread');
        appData.threads = appData.threads.filter((x) => x.id !== id);
        saveState();
        renderPanelContent('threads');
      } else if (btn.hasAttribute('data-x-cat')) {
        xFilter = btn.getAttribute('data-x-cat');
        renderPanelContent('xtrends');
      } else if (btn.hasAttribute('data-save-x')) {
        const id = btn.getAttribute('data-save-x');
        const item = appData.xTrends.find((x) => x.id === id);
        if (item && !item.saved) {
          item.saved = true;
          appData.topics.unshift({ id: 't' + Date.now(), title: `${item.tag} ${item.title}`, status: '靈感', starred: true });
          saveState();
          renderPanelContent('xtrends');
          showToast('已加入「選題」靈感庫');
        }
      } else if (btn.hasAttribute('data-move-kanban')) {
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
      } else if (btn.id === 'copyWeeklyBtn') {
        const doneNeeds = appData.needs.filter((n) => n.done).map((n) => `- ${n.text}`).join('\n') || '- （尚無）';
        const todoNeeds = appData.needs.filter((n) => !n.done).map((n) => `- ${n.text}`).join('\n') || '- （已全部清空）';
        const report = `【本週進度週報】\n已完成事項：\n${doneNeeds}\n\n待處理事項：\n${todoNeeds}\n\n累積選題數：${appData.topics.length} 篇`;
        copyText(report);
      } else if (btn.id === 'triggerNativeInstallBtn' && deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.finally(() => {
          deferredInstallPrompt = null;
          renderPanelContent('pwa');
        });
      } else if (btn.id === 'toggleKeyVisBtn') {
        const inp = document.getElementById('aiKeyInput');
        if (inp) {
          const isPwd = inp.type === 'password';
          inp.type = isPwd ? 'text' : 'password';
          btn.textContent = isPwd ? '隱藏' : '顯示';
        }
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
