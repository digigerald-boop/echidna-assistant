/* ============================================================================
 * Echidna JP Classroom (日文小教室) — Standalone Lazy-Loaded Module
 * - Zero network fetches on initial home load (JSON packs + classroom images
 *   are fetched strictly on demand when the user opens the classroom overlay).
 * - Reuses home pure-Japanese TTS (window.EchidnaVoice.speakJapanese) with
 *   clean browser ja-JP fallback. Always speaks Japanese ONLY.
 * ============================================================================ */
(function () {
  'use strict';

  const INDEX_URL = '/data/jp/index.json?v=20261231c';
  const CLASSROOM_BG_URL = '/images/jp/classroom_bg.webp';
  const TEACHER_SPRITE_URL = '/images/jp/echidna_teacher.webp';
  const STORAGE_KEY = 'echidna_jp_classroom_state_v1';

  const TAG_LABELS = {
    all: '全部',
    checkin: '入住',
    luggage: '行李',
    room: '客房',
    cleaning: '房務',
    facility: '設施',
    trouble: '排解',
    checkout: '退房',
    transport: '交通',
    seating: '候位',
    ordering: '點餐',
    dining: '用餐',
    payment: '結帳',
    shopping: '購物',
    fitting: '試穿',
    taxfree: '免稅',
    conbini: '超商',
    greeting: '寒暄',
    reaction: '吐槽反應',
    tsundere: '傲嬌',
    asmr: '睡前陪伴',
    anime: '動漫',
    slang: '口語流行',
    daily: '日常',
    ticket: '抽票入場',
    venue: '場館物販',
    mc: '偶像 MC',
    call: '打 Call',
    encore: '安可',
    after: '散場感想',
    lyrics_healing: '治癒成長',
    lyrics_poetic: '擬聲詩意',
    lyrics_rain: '雨中思念',
    lyrics_flower: '不凋之花',
    lyrics_prayer: '指尖祈願'
  };

  let indexData = null;
  let indexPromise = null;
  const packCache = new Map();
  let assetsLoaded = false;

  const state = {
    isOpen: false,
    activePackId: null,
    activeTag: 'all',
    currentIndex: 0,
    hideKana: false,
    hideZh: false,
    isSpeaking: false,
    masteredIds: new Set()
  };

  let els = null;

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.activePackId === 'string') state.activePackId = parsed.activePackId;
        if (typeof parsed.currentIndex === 'number' && parsed.currentIndex >= 0) {
          state.currentIndex = Math.floor(parsed.currentIndex);
        }
        if (typeof parsed.hideKana === 'boolean') state.hideKana = parsed.hideKana;
        if (Array.isArray(parsed.masteredIds)) {
          state.masteredIds = new Set(parsed.masteredIds.filter((x) => typeof x === 'string'));
        }
      }
    } catch (_err) {}
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          activePackId: state.activePackId,
          currentIndex: state.currentIndex,
          hideKana: state.hideKana,
          masteredIds: Array.from(state.masteredIds).slice(-600)
        })
      );
    } catch (_err) {}
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function resolveElements() {
    if (els) return els;
    const modal = document.getElementById('jpClassroomModal');
    if (!modal) return null;
    els = {
      openBtn: document.getElementById('jpClassroomOpenBtn'),
      modal,
      backdrop: document.getElementById('jpClassroomBackdrop'),
      bgLayer: document.getElementById('jpClassroomBg'),
      teacherImg: document.getElementById('jpTeacherSprite'),
      closeBtn: document.getElementById('jpClassroomCloseBtn'),
      packTabs: document.getElementById('jpPackTabs'),
      tagBar: document.getElementById('jpTagBar'),
      progressPill: document.getElementById('jpProgressPill'),
      masteredPill: document.getElementById('jpMasteredPill'),
      cardBody: document.getElementById('jpCardBody'),
      speakBtn: document.getElementById('jpSpeakBtn'),
      prevBtn: document.getElementById('jpPrevBtn'),
      nextBtn: document.getElementById('jpNextBtn'),
      randomBtn: document.getElementById('jpRandomBtn'),
      toggleKanaBtn: document.getElementById('jpToggleKanaBtn'),
      masterBtn: document.getElementById('jpMasterBtn')
    };
    return els;
  }

  function lazyLoadClassroomVisuals() {
    if (assetsLoaded) return;
    const dom = resolveElements();
    if (!dom) return;
    assetsLoaded = true;
    if (dom.bgLayer) {
      dom.bgLayer.style.backgroundImage = `url('${CLASSROOM_BG_URL}')`;
    }
    if (dom.teacherImg && !dom.teacherImg.getAttribute('src')) {
      dom.teacherImg.setAttribute('src', TEACHER_SPRITE_URL);
      dom.teacherImg.addEventListener(
        'load',
        () => dom.teacherImg.classList.add('is-loaded'),
        { once: true }
      );
    }
  }

  async function ensureIndexLoaded() {
    if (indexData) return indexData;
    if (!indexPromise) {
      indexPromise = fetch(INDEX_URL, { cache: 'default' })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })
        .then((data) => {
          indexData = data;
          return data;
        })
        .catch((err) => {
          indexPromise = null;
          throw err;
        });
    }
    return indexPromise;
  }

  async function loadPack(pack) {
    if (!pack || !pack.id) return [];
    if (packCache.has(pack.id)) {
      return packCache.get(pack.id);
    }
    const res = await fetch(pack.file, { cache: 'default' });
    if (!res.ok) {
      throw new Error(`無法載入主題包（HTTP ${res.status}）`);
    }
    const json = await res.json();
    const list = Array.isArray(json)
      ? json
      : Array.isArray(json.items)
      ? json.items
      : Array.isArray(json.phrases)
      ? json.phrases
      : [];
    packCache.set(pack.id, list);
    return list;
  }

  function getActivePack() {
    if (!indexData || !Array.isArray(indexData.packs)) return null;
    return (
      indexData.packs.find((p) => p.id === state.activePackId) ||
      indexData.packs[0] ||
      null
    );
  }

  function getFilteredPhrases() {
    const pack = getActivePack();
    if (!pack) return [];
    const all = packCache.get(pack.id) || [];
    if (!state.activeTag || state.activeTag === 'all') return all;
    return all.filter((item) => item && item.tag === state.activeTag);
  }

  function getCurrentPhrase() {
    const list = getFilteredPhrases();
    if (!list.length) return null;
    if (state.currentIndex < 0) state.currentIndex = list.length - 1;
    if (state.currentIndex >= list.length) state.currentIndex = 0;
    return list[state.currentIndex];
  }

  function stopJapaneseSpeech() {
    state.isSpeaking = false;
    updateSpeakButtonUI();
    if (window.EchidnaVoice && typeof window.EchidnaVoice.stop === 'function') {
      window.EchidnaVoice.stop();
    } else if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch (_err) {}
    }
  }

  function updateSpeakButtonUI() {
    const dom = resolveElements();
    if (!dom || !dom.speakBtn) return;
    dom.speakBtn.classList.toggle('is-speaking', state.isSpeaking);
    dom.speakBtn.setAttribute('aria-pressed', state.isSpeaking ? 'true' : 'false');
    const labelEl = dom.speakBtn.querySelector('[data-speak-label]');
    if (labelEl) {
      labelEl.textContent = state.isSpeaking ? '朗讀中…（點此停止）' : '唸給我聽';
    }
    if (dom.teacherImg) {
      dom.teacherImg.classList.toggle('is-speaking', state.isSpeaking);
    }
  }

  function speakCurrentJapaneseOnly() {
    const item = getCurrentPhrase();
    if (!item || !item.jp) return;

    if (state.isSpeaking) {
      stopJapaneseSpeech();
      return;
    }

    // Strictly speak Japanese sentence ONLY (`item.jp`)
    const jpOnly = String(item.jp).trim();
    if (!jpOnly) return;

    state.isSpeaking = true;
    updateSpeakButtonUI();

    const onEnded = () => {
      state.isSpeaking = false;
      updateSpeakButtonUI();
    };

    if (window.EchidnaVoice && typeof window.EchidnaVoice.speakJapanese === 'function') {
      window.EchidnaVoice.speakJapanese(jpOnly, { onEnded }).catch(() => {
        onEnded();
      });
      return;
    }

    // Standalone fallback if EchidnaVoice is unavailable: pure ja-JP SpeechSynthesis
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(jpOnly);
        utter.lang = 'ja-JP';
        utter.rate = 0.94;
        utter.pitch = 1.1;
        const voices = window.speechSynthesis.getVoices() || [];
        const jpVoice = voices.find((v) => v.lang && /^ja([-_]|$)/i.test(v.lang));
        if (jpVoice) utter.voice = jpVoice;
        utter.onend = onEnded;
        utter.onerror = onEnded;
        window.speechSynthesis.speak(utter);
        return;
      } catch (_err) {}
    }
    onEnded();
  }

  function renderPackTabs() {
    const dom = resolveElements();
    if (!dom || !dom.packTabs || !indexData) return;
    const packs = Array.isArray(indexData.packs) ? indexData.packs : [];
    dom.packTabs.innerHTML = packs
      .map((pack) => {
        const active = pack.id === state.activePackId;
        return `
          <button
            type="button"
            role="tab"
            aria-selected="${active ? 'true' : 'false'}"
            data-jp-pack="${escapeHtml(pack.id)}"
            class="jp-pack-tab ${active ? 'is-active' : ''}"
          >
            <span class="jp-pack-icon" aria-hidden="true">${escapeHtml(pack.icon || '📘')}</span>
            <span class="jp-pack-meta">
              <span class="jp-pack-title">${escapeHtml(pack.title || pack.id)}</span>
              <span class="jp-pack-sub">${escapeHtml(pack.subtitle || '')}</span>
            </span>
          </button>
        `;
      })
      .join('');
  }

  function renderTagBar() {
    const dom = resolveElements();
    const pack = getActivePack();
    if (!dom || !dom.tagBar || !pack) return;
    const tags = ['all', ...(Array.isArray(pack.tags) ? pack.tags : [])];
    dom.tagBar.innerHTML = tags
      .map((tag) => {
        const active = state.activeTag === tag;
        const label = TAG_LABELS[tag] || tag;
        return `
          <button
            type="button"
            data-jp-tag="${escapeHtml(tag)}"
            class="jp-tag-chip ${active ? 'is-active' : ''}"
          >${escapeHtml(label)}</button>
        `;
      })
      .join('');
  }

  function renderLoadingCard(message) {
    const dom = resolveElements();
    if (!dom || !dom.cardBody) return;
    dom.cardBody.innerHTML = `
      <div class="jp-card-loading">
        <span class="jp-spinner" aria-hidden="true"></span>
        <span>${escapeHtml(message || '正在翻開艾姬多娜的日文講義…')}</span>
      </div>
    `;
  }

  function renderErrorCard(message) {
    const dom = resolveElements();
    if (!dom || !dom.cardBody) return;
    dom.cardBody.innerHTML = `
      <div class="jp-card-error">
        <p>${escapeHtml(message || '題庫載入失敗，請稍後再試')}</p>
        <button type="button" id="jpRetryBtn" class="jp-secondary-btn">重新載入</button>
      </div>
    `;
    const retryBtn = document.getElementById('jpRetryBtn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => selectPack(state.activePackId, false));
    }
  }

  function renderCurrentCard() {
    const dom = resolveElements();
    if (!dom || !dom.cardBody) return;
    const list = getFilteredPhrases();
    const pack = getActivePack();
    const allInPack = pack ? packCache.get(pack.id) || [] : [];
    const masteredInPack = allInPack.filter((p) => p && state.masteredIds.has(p.id)).length;

    if (dom.masteredPill) {
      dom.masteredPill.textContent = `已熟記 ${masteredInPack} / ${allInPack.length}`;
    }

    if (!list.length) {
      if (dom.progressPill) dom.progressPill.textContent = '0 / 0';
      dom.cardBody.innerHTML = `
        <div class="jp-card-loading">
          <span>這個分類暫時沒有句子，切換其他標籤看看吧。</span>
        </div>
      `;
      return;
    }

    const item = getCurrentPhrase();
    if (dom.progressPill) {
      dom.progressPill.textContent = `${state.currentIndex + 1} / ${list.length}`;
    }

    const tagLabel = TAG_LABELS[item.tag] || item.tag || '實用句';
    const isMastered = state.masteredIds.has(item.id);

    dom.cardBody.innerHTML = `
      <div class="jp-phrase-top">
        <span class="jp-phrase-badge">${escapeHtml(pack ? pack.icon : '🎧')} ${escapeHtml(tagLabel)}</span>
        <span class="jp-phrase-id">${escapeHtml(item.id || '')}</span>
      </div>
      <div class="jp-phrase-jp" lang="ja">${escapeHtml(item.jp || '')}</div>
      <div class="jp-phrase-kana ${state.hideKana ? 'is-blurred' : ''}" lang="ja" title="${state.hideKana ? '點擊顯示平假名標音' : '平假名標音'}">${escapeHtml(item.kana || '')}</div>
      <div class="jp-phrase-zh">${escapeHtml(item.zh || '')}</div>
      <div class="jp-nuance-box">
        <span class="jp-nuance-label">👩‍🏫 艾姬多娜解析</span>
        <p class="jp-nuance-text">${escapeHtml(item.nuance || '')}</p>
      </div>
    `;

    const kanaEl = dom.cardBody.querySelector('.jp-phrase-kana');
    if (kanaEl) {
      kanaEl.addEventListener('click', () => {
        if (state.hideKana) {
          kanaEl.classList.toggle('is-blurred');
        }
      });
    }

    if (dom.toggleKanaBtn) {
      dom.toggleKanaBtn.setAttribute('aria-pressed', state.hideKana ? 'true' : 'false');
      dom.toggleKanaBtn.textContent = state.hideKana ? '👁️ 顯示假名' : '🙈 遮住假名';
    }
    if (dom.masterBtn) {
      dom.masterBtn.classList.toggle('is-mastered', isMastered);
      dom.masterBtn.setAttribute('aria-pressed', isMastered ? 'true' : 'false');
      dom.masterBtn.textContent = isMastered ? '✅ 已熟記' : '☆ 標記熟記';
    }
    updateSpeakButtonUI();
  }

  async function selectPack(packId, resetIndex = true) {
    stopJapaneseSpeech();
    if (!indexData || !Array.isArray(indexData.packs)) return;
    const pack = indexData.packs.find((p) => p.id === packId) || indexData.packs[0];
    if (!pack) return;

    const changedPack = state.activePackId !== pack.id;
    state.activePackId = pack.id;
    if (changedPack || resetIndex) {
      state.activeTag = 'all';
      if (resetIndex) state.currentIndex = 0;
    }

    renderPackTabs();
    renderTagBar();

    if (!packCache.has(pack.id)) {
      renderLoadingCard(`正在載入「${pack.title}」100 句題庫…`);
    }

    try {
      await loadPack(pack);
      const list = getFilteredPhrases();
      if (state.currentIndex >= list.length) state.currentIndex = 0;
      saveState();
      renderCurrentCard();
    } catch (err) {
      renderErrorCard(err?.message || '題庫載入失敗');
    }
  }

  function stepPhrase(delta) {
    stopJapaneseSpeech();
    const list = getFilteredPhrases();
    if (!list.length) return;
    state.currentIndex = (state.currentIndex + delta + list.length) % list.length;
    saveState();
    renderCurrentCard();
  }

  function randomPhrase() {
    stopJapaneseSpeech();
    const list = getFilteredPhrases();
    if (list.length <= 1) return;
    let next = state.currentIndex;
    for (let i = 0; i < 6 && next === state.currentIndex; i++) {
      next = Math.floor(Math.random() * list.length);
    }
    state.currentIndex = next;
    saveState();
    renderCurrentCard();
  }

  function toggleMasterCurrent() {
    const item = getCurrentPhrase();
    if (!item || !item.id) return;
    if (state.masteredIds.has(item.id)) {
      state.masteredIds.delete(item.id);
    } else {
      state.masteredIds.add(item.id);
    }
    saveState();
    renderCurrentCard();
  }

  async function open() {
    const dom = resolveElements();
    if (!dom) return;

    // Lazy-load classroom background & teacher sprite ONLY on first open
    lazyLoadClassroomVisuals();

    state.isOpen = true;
    dom.modal.classList.add('open');
    dom.modal.setAttribute('aria-hidden', 'false');

    if (!indexData) {
      renderLoadingCard('正在開啟艾姬多娜的日文小教室…');
      try {
        await ensureIndexLoaded();
      } catch (err) {
        renderErrorCard(err?.message || '無法讀取題庫總索引');
        return;
      }
    }

    const targetPackId = state.activePackId || (indexData.packs[0] && indexData.packs[0].id);
    await selectPack(targetPackId, false);
  }

  function close() {
    const dom = resolveElements();
    if (!dom || !state.isOpen) return;
    stopJapaneseSpeech();
    state.isOpen = false;
    dom.modal.classList.remove('open');
    dom.modal.setAttribute('aria-hidden', 'true');
  }

  function bindEvents() {
    const dom = resolveElements();
    if (!dom) return;

    if (dom.openBtn) {
      dom.openBtn.addEventListener('click', (e) => {
        e.preventDefault();
        open();
      });
    }
    if (dom.closeBtn) {
      dom.closeBtn.addEventListener('click', close);
    }
    if (dom.backdrop) {
      dom.backdrop.addEventListener('click', close);
    }
    if (dom.packTabs) {
      dom.packTabs.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-jp-pack]');
        if (!btn) return;
        const packId = btn.getAttribute('data-jp-pack');
        if (packId) selectPack(packId, true);
      });
    }
    if (dom.tagBar) {
      dom.tagBar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-jp-tag]');
        if (!btn) return;
        const nextTag = btn.getAttribute('data-jp-tag') || 'all';
        if (nextTag === state.activeTag) return;
        stopJapaneseSpeech();
        state.activeTag = nextTag;
        state.currentIndex = 0;
        renderTagBar();
        renderCurrentCard();
      });
    }
    if (dom.speakBtn) {
      dom.speakBtn.addEventListener('click', speakCurrentJapaneseOnly);
    }
    if (dom.prevBtn) {
      dom.prevBtn.addEventListener('click', () => stepPhrase(-1));
    }
    if (dom.nextBtn) {
      dom.nextBtn.addEventListener('click', () => stepPhrase(1));
    }
    if (dom.randomBtn) {
      dom.randomBtn.addEventListener('click', randomPhrase);
    }
    if (dom.toggleKanaBtn) {
      dom.toggleKanaBtn.addEventListener('click', () => {
        state.hideKana = !state.hideKana;
        saveState();
        renderCurrentCard();
      });
    }
    if (dom.masterBtn) {
      dom.masterBtn.addEventListener('click', toggleMasterCurrent);
    }

    document.addEventListener('keydown', (e) => {
      if (!state.isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPhrase(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepPhrase(1);
      } else if (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        speakCurrentJapaneseOnly();
      }
    });
  }

  function init() {
    loadSavedState();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }

  window.EchidnaJpClassroom = {
    open,
    close,
    isOpen: () => state.isOpen,
    speakCurrent: speakCurrentJapaneseOnly
  };
})();
