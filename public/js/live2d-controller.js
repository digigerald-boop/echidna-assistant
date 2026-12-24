// =========================================================
// Echidna Assistant — Standalone Live2D WebGL2 Controller
// Renders the 34-layer rigged Echidna model locally with:
// - Organic Idle Motion scheduler (every 5-8s, auto-yields to voice/drag)
// - Expanded head/body turn & gaze follow (±28°/±22° head, ±15°/±10° body)
// - 5s mobile touch gaze hold + lively hair, gothic gown & bust soft physics
// - Graceful continuous Demo Sway mode + Smile/Surprised/Focused/Shy presets
// - AI reply tone-aware gestures (nod / tilt / expression)
// - Japanese AIUEO lip-sync (both Gemini TTS <audio> & speechSynthesis)
// - iOS Safari / PWA optimizations (DPR <= 2, background rAF pause,
//   WebGL context loss recovery & automatic static fallback)
// =========================================================

import {
  Live2DWebGLRenderer,
  Live2DPhysicsEngine,
  loadRigFromUrl,
  createDefaultParams,
  createDefaultPhysicsConfig,
  createDefaultRenderOptions,
  EXPRESSION_PRESETS,
  VOWEL_PRESETS,
  buildVisemeTimelineSync,
  findSegmentAt,
  findSegmentByChar,
  scaleTimeline
} from '/live2d/engine/banana-live2d-bundle.js?v=20261224f';

const ASSET_VERSION = '20261224r';
const RIG_URL = `/live2d/echidna/rig.json?v=${ASSET_VERSION}`;
const LIVE2D_SKIN_IDS = new Set([
  'default',
  'gothic_maid',
  'sakura_school',
  'beach_bikini_black',
  'beach_bikini_white',
  'sunset_yacht',
  'sporty_home',
  'onsen_yukata',
  'night_slipdress',
  'vampire_gothic'
]);
const MAX_DPR = 2;

// Exact Echidna render tuning from langcore-live2d-studio/src/characters/echidna/pack.json
// Intentionally omits `sampling` so TextureSampler enforces Math.min(2, devicePixelRatio).
const ECHIDNA_RENDER_CONFIG = Object.freeze({
  bangsShadow: {
    alpha: 0.12,
    offsetY: 6
  },
  eyeGaze: {
    irisX: 3.1,
    irisUpY: 1.8,
    irisDownY: 2.0,
    pupilX: 3.5,
    pupilUpY: 2.0,
    pupilDownY: 2.2,
    highlightMainX: 3.6,
    highlightMainY: 2.2,
    highlightSubX: 2.4,
    highlightSubY: 1.5
  }
});

const VOWEL_MAP = Object.create(null);
for (const preset of VOWEL_PRESETS) {
  VOWEL_MAP[preset.id] = preset.params;
}

const PRESET_MAP = Object.create(null);
for (const preset of EXPRESSION_PRESETS) {
  PRESET_MAP[preset.id] = preset.params;
}

// Expressive presets tuned for Echidna (delicate petite mouth & gentle jaw movement)
const CUSTOM_EXPRESSIONS = Object.freeze({
  neutral: {
    ParamEyeLOpen: 1.0,
    ParamEyeROpen: 1.0,
    ParamEyeLSmile: 0.14,
    ParamEyeRSmile: 0.14,
    ParamEyeStarry: 0,
    ParamBrowLY: 0.05,
    ParamBrowRY: 0.05,
    ParamBrowLAngle: 0.04,
    ParamBrowRAngle: 0.04,
    ParamBrowLForm: 0.05,
    ParamBrowRForm: 0.05,
    ParamMouthOpenY: 0,
    ParamMouthForm: 0.22,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamMouthX: 0,
    ParamCheekPuff: 0,
    ParamCheek: 0.24
  },
  study: {
    ...(PRESET_MAP.focused || {}),
    ParamEyeLOpen: 0.86,
    ParamEyeROpen: 0.86,
    ParamEyeLSmile: 0.06,
    ParamEyeRSmile: 0.06,
    ParamEyeStarry: 0,
    ParamBrowLY: -0.22,
    ParamBrowRY: -0.22,
    ParamBrowLAngle: -0.28,
    ParamBrowRAngle: -0.28,
    ParamBrowLForm: -0.2,
    ParamBrowRForm: -0.2,
    ParamMouthOpenY: 0,
    ParamMouthForm: 0.05,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamMouthX: 0,
    ParamCheekPuff: 0,
    ParamCheek: 0.15
  },
  smile: {
    ...(PRESET_MAP.happy || {}),
    ParamEyeLOpen: 0.86,
    ParamEyeROpen: 0.86,
    ParamEyeLSmile: 0.88,
    ParamEyeRSmile: 0.88,
    ParamEyeStarry: 0.42,
    ParamBrowLY: 0.44,
    ParamBrowRY: 0.44,
    ParamBrowLAngle: 0.2,
    ParamBrowRAngle: 0.2,
    ParamMouthOpenY: 0.12,
    ParamMouthForm: 0.56,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamMouthX: 0,
    ParamCheekPuff: 0,
    ParamCheek: 0.78
  },
  surprised: {
    ...(PRESET_MAP.surprised || {}),
    ParamEyeLOpen: 1.22,
    ParamEyeROpen: 1.22,
    ParamEyeLSmile: 0.12,
    ParamEyeRSmile: 0.12,
    ParamEyeStarry: 0.9,
    ParamBrowLY: 0.88,
    ParamBrowRY: 0.88,
    ParamBrowLAngle: 0.35,
    ParamBrowRAngle: 0.35,
    ParamMouthOpenY: 0.38,
    ParamMouthForm: -0.1,
    ParamMouthFunnel: 0.42,
    ParamMouthPucker: 0.18,
    ParamMouthX: 0,
    ParamCheekPuff: 0,
    ParamCheek: 0.65
  },
  shy: {
    ...(PRESET_MAP.shy || {}),
    ParamEyeLOpen: 0.88,
    ParamEyeROpen: 0.88,
    ParamEyeLSmile: 0.48,
    ParamEyeRSmile: 0.48,
    ParamEyeStarry: 0.15,
    ParamBrowLY: 0.26,
    ParamBrowRY: 0.26,
    ParamBrowLAngle: 0.52,
    ParamBrowRAngle: 0.52,
    ParamBrowLForm: 0.38,
    ParamBrowRForm: 0.38,
    ParamMouthOpenY: 0.04,
    ParamMouthForm: 0.24,
    ParamMouthFunnel: 0.04,
    ParamMouthPucker: 0.16,
    ParamMouthX: -0.06,
    ParamCheekPuff: 0.06,
    ParamCheek: 1.0
  },
  amused: {
    ...(PRESET_MAP.amused || {}),
    ParamMouthOpenY: 0.1,
    ParamMouthForm: 0.5,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamMouthX: 0.12,
    ParamCheekPuff: 0,
    ParamCheek: 0.68
  }
});

const MOUTH_PARAM_KEYS = [
  'ParamMouthOpenY',
  'ParamMouthForm',
  'ParamMouthFunnel',
  'ParamMouthPucker',
  'ParamMouthX'
];

const IDLE_MOTION_TYPES = [
  'curious_tilt',
  'look_scenery',
  'nod_smile',
  'deep_breath_sway'
];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothBell(t) {
  const c = clamp(t, 0, 1);
  return Math.sin(c * Math.PI);
}

function detectWebGL2Support() {
  try {
    if (typeof document === 'undefined' || typeof WebGL2RenderingContext === 'undefined') {
      return false;
    }
    const probe = document.createElement('canvas');
    probe.width = 2;
    probe.height = 2;
    const gl = probe.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true
    });
    if (!gl) return false;
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (_e) {}
    return true;
  } catch (_err) {
    return false;
  }
}

class EchidnaLive2DController {
  constructor() {
    this.supported = null;
    this.canvas = null;
    this.stageEl = null;
    this.onFallback = null;
    this.onReady = null;
    this.onStateChange = null;

    this.renderer = null;
    this.physics = null;
    this.manifest = null;
    this.baseManifest = null;
    this.currentOutfitId = 'default';
    this.pendingOutfitId = null;
    this.skinConfigCache = new Map();
    this._outfitSwitchToken = 0;
    this._resolveAssetUrl = (src) => {
      const raw = String(src || '');
      if (!raw) return raw;
      if (raw.startsWith('/live2d/')) {
        return raw.includes('?') ? raw : `${raw}?v=${ASSET_VERSION}`;
      }
      const filename = raw.split('?')[0].split('/').pop();
      return filename ? `/live2d/echidna/parts/${filename}?v=${ASSET_VERSION}` : raw;
    };
    this.physicsConfig = createDefaultPhysicsConfig({
      enabled: true,
      hairStiffness: 0.92,
      hairDamping: 0.78,
      clothIntensity: 1.38,
      bustIntensity: 0.92,
      bustSoftness: 0.72,
      breathEnabled: true,
      breathSpeed: 0.96,
      breathAmp: 1.18,
      autoBlink: true,
      blinkInterval: 3.4,
      ledPulse: false
    });
    this.renderOptions = createDefaultRenderOptions({
      backgroundStyle: 'transparent',
      head9AxisEnabled: true,
      zoom: 1.34,
      panX: 0,
      panY: -0.17
    });

    this.initialized = false;
    this.initializingPromise = null;
    this.enabled = false;
    this.contextLost = false;
    this.pausedByVisibility = false;
    this.playing = false;
    this.rafId = null;
    this.lastFrameMs = null;
    this.elapsedSec = 0;

    // Scene & expression state
    this.sceneMood = 'day';
    this.baseExpressionKey = 'neutral';
    this.tempExpressionKey = null;
    this.tempExpressionTimer = null;
    this.expressionCurrent = { ...CUSTOM_EXPRESSIONS.neutral };
    this.workingParams = createDefaultParams();
    this.tapToggleIndex = 0;

    // Continuous Demo Sway mode
    this.demoMode = false;
    this.demoBlend = 0;
    this.demoPhase = 0;

    // Organic Idle Motion scheduler (every 5-8s)
    this.idleMotion = {
      active: null, // { type, dir, startSec, durationSec }
      nextTriggerSec: 3.4,
      lastType: '',
      blend: 0
    };

    // One-shot reactive gestures (nod, tilt, shy_fidget, surprised_bounce)
    this.gesture = null; // { type, dir, startSec, durationSec }

    // Gaze & pointer tracking state
    this.pointerClient = null;
    this.prevPointerClient = null;
    this.isPointerDown = false;
    this.lastPointerActiveMs = 0;
    this.lastPointerType = 'mouse';
    this.eyeSmooth = { x: 0, y: 0 };
    this.headSmooth = { x: 0, y: 0 };

    // Physics impulse (head tap / shock shake / rapid pointer swoosh)
    this.impulse = { x: 0, y: 0, tilt: 0 };

    // Dual-mode AIUEO Lip-Sync state
    this.lipSync = {
      active: false,
      timeline: null,
      audioEl: null,
      durationScaled: false,
      startPerfMs: 0,
      charOffsetMs: 0,
      mouthCurrent: {
        ParamMouthOpenY: 0,
        ParamMouthForm: 0.28,
        ParamMouthFunnel: 0,
        ParamMouthPucker: 0,
        ParamMouthX: 0
      },
      weight: 0
    };

    // Bound event handlers
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerLeave = this._handlePointerLeave.bind(this);
    this._onTouchMove = this._handleTouchMove.bind(this);
    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onPageHide = this._handlePageHide.bind(this);
    this._onPageShow = this._handlePageShow.bind(this);
    this._onResize = this._handleResize.bind(this);
    this._onContextLost = this._handleContextLost.bind(this);
    this._onContextRestored = this._handleContextRestored.bind(this);
    this._rafTick = this._tick.bind(this);
    this._listenersAttached = false;
    this._resizeObserver = null;
  }

  isSupported(forceRecheck = false) {
    if (forceRecheck || this.supported === null) {
      this.supported = detectWebGL2Support();
    }
    return this.supported;
  }

  getLastError() {
    return this.lastError || '';
  }

  hasOutfit(outfitId) {
    const id = String(outfitId || 'default').trim();
    return LIVE2D_SKIN_IDS.has(id);
  }

  getCurrentOutfit() {
    return this.currentOutfitId;
  }

  async _loadSkinConfig(skinId) {
    if (this.skinConfigCache.has(skinId)) {
      return this.skinConfigCache.get(skinId);
    }
    const url = `/live2d/echidna/skins/${encodeURIComponent(skinId)}/skin.json?v=${ASSET_VERSION}`;
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`Skin config ${skinId} HTTP ${res.status}`);
    }
    const data = await res.json();
    this.skinConfigCache.set(skinId, data);
    return data;
  }

  async _resolveSkinConfig(skinId, seen = new Set()) {
    const id = String(skinId || '').trim();
    if (!id || seen.has(id)) {
      return { parts: {}, extraParts: [], physicsOverrides: null };
    }
    seen.add(id);
    const cfg = await this._loadSkinConfig(id);
    let mergedParts = {};
    let mergedExtra = [];
    let mergedPhysics = null;

    if (cfg && typeof cfg.extends === 'string' && cfg.extends.trim()) {
      const parent = await this._resolveSkinConfig(cfg.extends.trim(), seen);
      mergedParts = { ...parent.parts };
      mergedExtra = Array.isArray(parent.extraParts) ? parent.extraParts.slice() : [];
      if (parent.physicsOverrides && typeof parent.physicsOverrides === 'object') {
        mergedPhysics = { ...parent.physicsOverrides };
      }
    }

    if (cfg && cfg.parts && typeof cfg.parts === 'object') {
      for (const [partId, ov] of Object.entries(cfg.parts)) {
        mergedParts[partId] = { ...(mergedParts[partId] || {}), ...(ov || {}) };
      }
    }
    if (cfg && Array.isArray(cfg.extraParts) && cfg.extraParts.length > 0) {
      const byId = new Map(mergedExtra.map((p) => [p.id, p]));
      for (const ep of cfg.extraParts) {
        if (ep && ep.id) byId.set(ep.id, ep);
      }
      mergedExtra = Array.from(byId.values());
    }
    if (cfg && cfg.physicsOverrides && typeof cfg.physicsOverrides === 'object') {
      mergedPhysics = { ...(mergedPhysics || {}), ...cfg.physicsOverrides };
    }

    return {
      parts: mergedParts,
      extraParts: mergedExtra,
      physicsOverrides: mergedPhysics
    };
  }

  async _buildManifestForOutfit(outfitId) {
    const base = this.baseManifest;
    if (!base) return null;
    if (!outfitId || outfitId === 'default') {
      return { manifest: base, physicsOverrides: null };
    }
    const resolved = await this._resolveSkinConfig(outfitId);
    const overrides = resolved.parts || {};
    const swappedParts = base.parts.map((part) => {
      const ov = overrides[part.id];
      if (!ov) return part; // Reuse all 29 head/face/eye/mouth/brow/hair/butterfly layers untouched
      return {
        ...part,
        src: ov.src || part.src,
        bounds: ov.bounds ? { ...part.bounds, ...ov.bounds } : part.bounds,
        pivot: Array.isArray(ov.pivot) ? ov.pivot.slice() : part.pivot,
        visible: ov.visible !== undefined ? Boolean(ov.visible) : part.visible,
        opacity: ov.opacity !== undefined ? ov.opacity : part.opacity
      };
    });

    const extraParts = Array.isArray(resolved.extraParts) ? resolved.extraParts : [];
    const combinedParts = extraParts.length > 0
      ? [...swappedParts, ...extraParts.map((ep) => ({ ...ep }))].sort(
          (a, b) => (Number(a.zIndex) || 0) - (Number(b.zIndex) || 0)
        )
      : swappedParts;

    return {
      manifest: {
        ...base,
        packId: `${base.packId || 'echidna'}-${outfitId}`,
        parts: combinedParts
      },
      physicsOverrides: resolved.physicsOverrides || null
    };
  }

  async switchOutfit(outfitId = 'default') {
    const targetId = this.hasOutfit(outfitId) ? String(outfitId || 'default').trim() : 'default';
    if (!this.initialized || !this.renderer || !this.baseManifest) {
      this.pendingOutfitId = targetId;
      return true;
    }
    if (this.currentOutfitId === targetId && !this.pendingOutfitId) {
      return true;
    }
    if (!this.basePhysicsConfig) {
      this.basePhysicsConfig = { ...this.physicsConfig };
    }
    const token = ++this._outfitSwitchToken;
    try {
      const built = await this._buildManifestForOutfit(targetId);
      const nextManifest = built && built.manifest;
      if (!nextManifest || token !== this._outfitSwitchToken || !this.renderer) {
        return false;
      }
      await this.renderer.loadRig(nextManifest, ECHIDNA_RENDER_CONFIG, undefined, {
        resolveAssetUrl: this._resolveAssetUrl
      });
      if (token !== this._outfitSwitchToken) return false;

      this.physicsConfig = createDefaultPhysicsConfig({
        ...this.basePhysicsConfig,
        ...(built.physicsOverrides || {})
      });
      this.manifest = nextManifest;
      this.currentOutfitId = targetId;
      this.pendingOutfitId = null;
      this._updateFraming();
      this._applyImpulse(0.42);
      if (!this.contextLost) {
        this._stepAndRender(1 / 60, performance.now() / 1000);
      }
      this._emitStateChange();
      return true;
    } catch (err) {
      console.warn(`Live2D outfit switch to "${targetId}" failed:`, err);
      return false;
    }
  }

  isReady() {
    return this.initialized && !this.contextLost && Boolean(this.renderer && this.manifest);
  }

  isDemoMode() {
    return this.demoMode;
  }

  async init({ canvas, stageEl, initialOutfitId, onFallback, onReady, onStateChange } = {}) {
    if (canvas) this.canvas = canvas;
    if (stageEl) this.stageEl = stageEl;
    if (typeof onFallback === 'function') this.onFallback = onFallback;
    if (typeof onReady === 'function') this.onReady = onReady;
    if (typeof onStateChange === 'function') this.onStateChange = onStateChange;
    if (initialOutfitId && this.hasOutfit(initialOutfitId)) {
      this.pendingOutfitId = initialOutfitId;
    }

    if (this.initialized) {
      if (this.pendingOutfitId && this.pendingOutfitId !== this.currentOutfitId) {
        await this.switchOutfit(this.pendingOutfitId);
      }
      return true;
    }
    if (this.initializingPromise) return this.initializingPromise;

    this.lastError = '';
    this.initializingPromise = (async () => {
      if (!this.canvas || !this.isSupported(true)) {
        this.supported = false;
        this.lastError = 'WEBGL2_UNSUPPORTED';
        this.onFallback?.('WEBGL2_UNSUPPORTED');
        return false;
      }

      try {
        this.renderer = new Live2DWebGLRenderer(this.canvas, {
          releaseContextOnInitFailure: true
        });
      } catch (err) {
        const msg = err?.message || 'WEBGL2_INIT_FAILED';
        console.warn('WebGL2 renderer creation failed, falling back to static sprites:', err);
        this._disposeRendererOnly();
        this.lastError = msg;
        if (typeof WebGL2RenderingContext === 'undefined') {
          this.supported = false;
        }
        this.onFallback?.(msg);
        return false;
      }

      try {
        this.physics = new Live2DPhysicsEngine();

        const baseManifest = await loadRigFromUrl(RIG_URL, {
          characterId: 'echidna',
          resolveAssetUrl: this._resolveAssetUrl
        });
        this.baseManifest = baseManifest;

        if (!this.basePhysicsConfig) {
          this.basePhysicsConfig = { ...this.physicsConfig };
        }
        const targetOutfit =
          this.pendingOutfitId && this.hasOutfit(this.pendingOutfitId)
            ? this.pendingOutfitId
            : 'default';
        const built =
          targetOutfit !== 'default'
            ? await this._buildManifestForOutfit(targetOutfit)
            : { manifest: baseManifest, physicsOverrides: null };
        const activeManifest = (built && built.manifest) || baseManifest;

        await this.renderer.loadRig(activeManifest, ECHIDNA_RENDER_CONFIG, undefined, {
          resolveAssetUrl: this._resolveAssetUrl
        });

        this.physicsConfig = createDefaultPhysicsConfig({
          ...this.basePhysicsConfig,
          ...((built && built.physicsOverrides) || {})
        });
        this.manifest = activeManifest;
        this.currentOutfitId = targetOutfit;
        this.pendingOutfitId = null;
        this.physics.setChains(baseManifest.physics, baseManifest.physicsFps);
        this.physics.setHeadRange(baseManifest.headRange);
        this.physics.reset();

        this._attachListeners();
        this._updateFraming();
        this.initialized = true;
        this.lastError = '';
        this.pausedByVisibility = typeof document !== 'undefined' && document.hidden;

        // Render one initial settled frame immediately so first paint is never blank
        this._stepAndRender(1 / 60, performance.now() / 1000);
        this.onReady?.();

        if (this.enabled && !this.pausedByVisibility && !this.contextLost) {
          this._startLoop();
        }
        return true;
      } catch (err) {
        console.warn('Live2D asset load failed, falling back to static sprites:', err);
        this._disposeRendererOnly();
        this.lastError = err?.message || 'LIVE2D_LOAD_FAILED';
        this.onFallback?.(this.lastError);
        return false;
      } finally {
        this.initializingPromise = null;
      }
    })();

    return this.initializingPromise;
  }

  setEnabled(nextEnabled) {
    this.enabled = Boolean(nextEnabled);
    if (!this.enabled) {
      this._pauseLoop();
      return;
    }
    if (this.initialized && !this.pausedByVisibility && !this.contextLost) {
      this._updateFraming();
      this._startLoop();
    }
  }

  setDemoMode(enabled) {
    const next = Boolean(enabled);
    if (this.demoMode === next) return this.demoMode;
    this.demoMode = next;
    if (this.demoMode) {
      // Cancel pending idle motion so Demo Sway takes full smooth stage control
      this.idleMotion.active = null;
      this._applyImpulse(0.55);
    } else {
      this._scheduleNextIdle(2.5, 4.5);
    }
    this._emitStateChange();
    return this.demoMode;
  }

  toggleDemoMode() {
    return this.setDemoMode(!this.demoMode);
  }

  setSceneMood(sceneKey) {
    this.sceneMood = sceneKey || 'day';
    if (sceneKey === 'study') {
      this.baseExpressionKey = 'study';
    } else if (sceneKey === 'shock') {
      this.baseExpressionKey = 'surprised';
    } else {
      this.baseExpressionKey = 'neutral';
    }
    if (this.initialized && this.enabled && !this.playing && !this.pausedByVisibility) {
      this._stepAndRender(1 / 60, performance.now() / 1000);
    }
    this._emitStateChange();
  }

  triggerExpression(expressionKey, durationMs = 3200, impulseStrength = 0) {
    if (this.tempExpressionTimer) {
      clearTimeout(this.tempExpressionTimer);
      this.tempExpressionTimer = null;
    }
    if (!expressionKey || expressionKey === 'neutral') {
      this.tempExpressionKey = null;
    } else {
      const normalized = expressionKey === 'focused' ? 'study' : expressionKey;
      this.tempExpressionKey = CUSTOM_EXPRESSIONS[normalized] ? normalized : 'smile';
      if (durationMs > 0) {
        this.tempExpressionTimer = setTimeout(() => {
          this.tempExpressionKey = null;
          this.tempExpressionTimer = null;
          this._emitStateChange();
        }, durationMs);
      }
    }
    if (impulseStrength > 0) {
      this._applyImpulse(impulseStrength);
    }
    this._emitStateChange();
  }

  clearTemporaryExpression() {
    if (this.tempExpressionTimer) {
      clearTimeout(this.tempExpressionTimer);
      this.tempExpressionTimer = null;
    }
    this.tempExpressionKey = null;
    this._emitStateChange();
  }

  playGesture(type = 'nod', durationSec = 2.0) {
    if (!this.initialized) return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.gesture = {
      type,
      dir,
      startSec: this.elapsedSec,
      durationSec: clamp(durationSec, 0.8, 4.5)
    };
    if (type === 'surprised_bounce') {
      this._applyImpulse(1.0);
    } else if (type === 'tilt' || type === 'shy_fidget') {
      this._applyImpulse(0.42);
    }
  }

  /**
   * Automatically react to a finished Gemini reply with tone-matched expression & gesture.
   */
  reactToAiReply({ mood = 'auto', jp = '', zh = '' } = {}) {
    if (!this.initialized || !this.enabled) return null;
    const combined = `${jp || ''} ${zh || ''}`;

    if (mood === 'shock' || /きゃ|えっ！？|まさか|驚|大驚|嚇|灑出來/i.test(combined)) {
      this.triggerExpression('surprised', 4200, 0.95);
      this.playGesture('surprised_bounce', 1.8);
      return 'surprised';
    }
    if (/照れ|恥ずかし|赤面|害羞|臉紅|可愛|誇|撒嬌|喜歡|心動/i.test(combined)) {
      this.triggerExpression('shy', 4600, 0.45);
      this.playGesture('shy_fidget', 2.4);
      return 'shy';
    }
    if (mood === 'study' || /書斎|書房|行程|行事曆|看板|任務|進度|確認|分析|資料|整理/i.test(combined)) {
      this.triggerExpression('study', 4200, 0.25);
      this.playGesture('nod', 1.9);
      return 'study';
    }
    if (/嬉しい|楽しい|ありがとう|ふふ|おはよう|お疲れ|微笑|太好|開心|加油|紅茶|喝茶|早安|晚安/i.test(combined)) {
      this.triggerExpression('smile', 4400, 0.35);
      this.playGesture('nod', 2.0);
      return 'smile';
    }
    // Default natural conversational reaction: curious head tilt or soft nod
    const gestureType = Math.random() < 0.5 ? 'tilt' : 'nod';
    this.triggerExpression('smile', 3000, 0.22);
    this.playGesture(gestureType, 2.1);
    return gestureType;
  }

  hitTestHead(clientX, clientY) {
    if (!this.renderer || !this.canvas) return true;
    const facePt = typeof this.renderer.faceClientPoint === 'function'
      ? this.renderer.faceClientPoint()
      : null;
    const rect = this.canvas.getBoundingClientRect();
    if (!facePt || rect.width <= 0 || rect.height <= 0) return true;

    const dx = clientX - facePt.x;
    const dy = clientY - facePt.y;
    const headRadiusX = rect.width * 0.24;
    const headRadiusY = rect.height * 0.14;
    return (dx * dx) / (headRadiusX * headRadiusX) + (dy * dy) / (headRadiusY * headRadiusY) <= 1.25;
  }

  reactToTap(clientX, clientY, mode = 'auto') {
    if (!this.initialized) return { expression: 'surprised', isHeadHit: true };

    const isHeadHit = Number.isFinite(clientX) && Number.isFinite(clientY)
      ? this.hitTestHead(clientX, clientY)
      : true;

    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      this.pointerClient = { x: clientX, y: clientY };
      this.lastPointerActiveMs = performance.now();
      this.lastPointerType = 'touch';
    }

    let expr;
    let strength;
    if (mode === 'shock') {
      expr = 'surprised';
      strength = 1.15;
      this.triggerExpression('surprised', 0, strength);
      this.playGesture('surprised_bounce', 1.6);
    } else if (mode === 'smile') {
      expr = 'smile';
      strength = 0.7;
      this.triggerExpression('smile', 3200, strength);
      this.playGesture('nod', 1.8);
    } else {
      expr = this.tapToggleIndex % 2 === 0 ? 'surprised' : 'smile';
      this.tapToggleIndex += 1;
      strength = expr === 'surprised' ? 1.1 : 0.72;
      this.triggerExpression(expr, 3400, strength);
      this.playGesture(expr === 'surprised' ? 'surprised_bounce' : 'nod', 1.8);
    }

    return { expression: expr, isHeadHit };
  }

  startSpeechLipSync({ text = '', rate = 1.0, audioEl = null } = {}) {
    const clean = String(text || '').trim();
    if (!clean) {
      this.stopSpeechLipSync();
      return;
    }

    let timeline = null;
    try {
      timeline = buildVisemeTimelineSync(clean, { rate, pinyin: null });
    } catch (_err) {
      timeline = null;
    }
    if (!timeline || !timeline.segments || timeline.segments.length === 0) {
      this.stopSpeechLipSync();
      return;
    }

    this.lipSync.active = true;
    this.lipSync.timeline = timeline;
    this.lipSync.audioEl = audioEl || null;
    this.lipSync.durationScaled = false;
    this.lipSync.startPerfMs = performance.now();
    this.lipSync.charOffsetMs = 0;

    // Yield idle motion cleanly while speaking
    if (this.idleMotion.active) {
      this.idleMotion.active = null;
      this._scheduleNextIdle(5.0, 8.0);
    }
  }

  notifySpeechBoundary(charIndex) {
    if (!this.lipSync.active || !this.lipSync.timeline || this.lipSync.audioEl) return;
    if (!Number.isFinite(charIndex)) return;
    const seg = findSegmentByChar(this.lipSync.timeline, charIndex);
    if (!seg) return;
    const elapsed = performance.now() - this.lipSync.startPerfMs;
    const targetOffset = seg.startMs - elapsed;
    this.lipSync.charOffsetMs = lerp(this.lipSync.charOffsetMs, targetOffset, 0.65);
  }

  stopSpeechLipSync() {
    const wasActive = this.lipSync.active;
    this.lipSync.active = false;
    this.lipSync.audioEl = null;
    this.lipSync.timeline = null;
    this.lipSync.durationScaled = false;
    this.lipSync.charOffsetMs = 0;
    if (wasActive && !this.demoMode) {
      this._scheduleNextIdle(3.8, 6.2);
    }
  }

  getDebugStats() {
    const rect = this.canvas ? this.canvas.getBoundingClientRect() : { width: 0, height: 0 };
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const effectiveDpr = rect.width > 0 && this.canvas ? Number((this.canvas.width / rect.width).toFixed(2)) : 0;
    return {
      supported: this.isSupported(),
      initialized: this.initialized,
      enabled: this.enabled,
      playing: this.playing,
      pausedByVisibility: this.pausedByVisibility,
      contextLost: this.contextLost,
      demoMode: this.demoMode,
      idleMotion: this.idleMotion.active ? this.idleMotion.active.type : null,
      gesture: this.gesture ? this.gesture.type : null,
      rawDpr,
      maxDpr: MAX_DPR,
      effectiveDpr,
      canvasWidth: this.canvas ? this.canvas.width : 0,
      canvasHeight: this.canvas ? this.canvas.height : 0,
      cssWidth: Math.round(rect.width),
      cssHeight: Math.round(rect.height),
      zoom: Number(this.renderOptions.zoom.toFixed(3)),
      panY: Number(this.renderOptions.panY.toFixed(3)),
      sceneMood: this.sceneMood,
      outfitId: this.currentOutfitId,
      expression: this.tempExpressionKey || this.baseExpressionKey,
      lipSyncActive: this.lipSync.active,
      hasBustConfig: Boolean(this.manifest && this.manifest.bust),
      facePoint: this.renderer && typeof this.renderer.faceClientPoint === 'function'
        ? this.renderer.faceClientPoint()
        : null
    };
  }

  _emitStateChange() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange({
          demoMode: this.demoMode,
          expression: this.tempExpressionKey || this.baseExpressionKey
        });
      } catch (_e) {}
    }
  }

  _scheduleNextIdle(minDelay = 5.0, maxDelay = 8.0) {
    const delay = minDelay + Math.random() * Math.max(0.5, maxDelay - minDelay);
    this.idleMotion.nextTriggerSec = this.elapsedSec + delay;
  }

  _applyImpulse(strength = 0.85, forcedDir = 0) {
    const dir = forcedDir !== 0 ? Math.sign(forcedDir) : (Math.random() < 0.5 ? -1 : 1);
    this.impulse.x = clamp(this.impulse.x + dir * strength, -1.35, 1.35);
    this.impulse.y = clamp(this.impulse.y - 0.55 * strength, -1.1, 1.1);
    this.impulse.tilt = clamp(this.impulse.tilt + dir * 5.6 * strength, -10, 10);
  }

  _updateFraming() {
    if (!this.canvas || !this.manifest) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const modelAspect = this.manifest.canvasWidth / this.manifest.canvasHeight;
    const viewAspect = rect.width / rect.height;
    const sy = viewAspect > modelAspect ? 1 : viewAspect / modelAspect;

    const zoom = clamp(1.0 / Math.max(sy, 0.52), 1.24, 1.66);
    this.renderOptions.zoom = zoom;
    this.renderOptions.panX = 0;
    this.renderOptions.panY = -0.17;
  }

  _getDprCappedSizeOverride() {
    if (!this.canvas) return undefined;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    const dpr = Math.min(MAX_DPR, Math.max(1, window.devicePixelRatio || 1));
    return {
      width: Math.max(1, Math.round(rect.width * dpr)),
      height: Math.max(1, Math.round(rect.height * dpr))
    };
  }

  _attachListeners() {
    if (this._listenersAttached || typeof window === 'undefined') return;
    this._listenersAttached = true;

    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    window.addEventListener('pointerleave', this._onPointerLeave, { passive: true });
    window.addEventListener('touchmove', this._onTouchMove, { passive: true });
    window.addEventListener('resize', this._onResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    window.addEventListener('pagehide', this._onPageHide);
    window.addEventListener('pageshow', this._onPageShow);

    if (this.canvas) {
      this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
      this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => this._handleResize());
        this._resizeObserver.observe(this.canvas);
      }
    }
  }

  _recordPointerPoint(clientX, clientY, pointerType) {
    const now = performance.now();
    if (this.prevPointerClient && now - this.lastPointerActiveMs < 120) {
      const vx = clientX - this.prevPointerClient.x;
      if (Math.abs(vx) > 8) {
        // Subtle drag velocity impulse for silky responsive hair & skirt sway
        this.impulse.x = clamp(this.impulse.x + clamp(vx / 140, -0.32, 0.32), -1.1, 1.1);
      }
    }
    this.prevPointerClient = { x: clientX, y: clientY };
    this.pointerClient = { x: clientX, y: clientY };
    this.lastPointerActiveMs = now;
    this.lastPointerType = pointerType || 'mouse';
  }

  _handlePointerMove(e) {
    if (!this.enabled || !this.playing) return;
    this._recordPointerPoint(e.clientX, e.clientY, e.pointerType || 'mouse');
  }

  _handlePointerDown(e) {
    if (!this.enabled || !this.playing) return;
    this.isPointerDown = true;
    this._recordPointerPoint(e.clientX, e.clientY, e.pointerType || 'touch');
  }

  _handlePointerUp() {
    this.isPointerDown = false;
  }

  _handleTouchMove(e) {
    if (!this.enabled || !this.playing) return;
    const touch = e.touches && e.touches[0];
    if (!touch) return;
    this.isPointerDown = true;
    this._recordPointerPoint(touch.clientX, touch.clientY, 'touch');
  }

  _handlePointerLeave() {
    this.isPointerDown = false;
    if (this.lastPointerType !== 'touch') {
      this.pointerClient = null;
      this.prevPointerClient = null;
    }
  }

  _handleResize() {
    if (!this.initialized) return;
    this._updateFraming();
    if (this.enabled && !this.playing && !this.pausedByVisibility && !this.contextLost) {
      this._stepAndRender(1 / 60, performance.now() / 1000);
    }
  }

  _handleVisibilityChange() {
    if (document.hidden) {
      this.pausedByVisibility = true;
      this._pauseLoop();
    } else {
      this.pausedByVisibility = false;
      if (this.enabled && this.initialized && !this.contextLost) {
        this._updateFraming();
        this._startLoop();
      }
    }
  }

  _handlePageHide() {
    this.pausedByVisibility = true;
    this._pauseLoop();
  }

  _handlePageShow() {
    this.pausedByVisibility = Boolean(document.hidden);
    if (!this.pausedByVisibility && this.enabled && this.initialized && !this.contextLost) {
      this._updateFraming();
      this._startLoop();
    }
  }

  _handleContextLost(e) {
    e.preventDefault();
    this.contextLost = true;
    this._pauseLoop();
  }

  _handleContextRestored() {
    this.contextLost = false;
    if (this.enabled && this.initialized && !this.pausedByVisibility) {
      this._updateFraming();
      this._startLoop();
    }
  }

  _startLoop() {
    if (this.playing || !this.initialized || !this.enabled || this.pausedByVisibility || this.contextLost) {
      return;
    }
    this.playing = true;
    this.lastFrameMs = null;
    this.rafId = requestAnimationFrame(this._rafTick);
  }

  _pauseLoop() {
    this.playing = false;
    this.lastFrameMs = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _tick(nowMs) {
    if (!this.playing || !this.enabled || this.pausedByVisibility || this.contextLost) {
      this.rafId = null;
      return;
    }
    this.rafId = null;

    const dt = this.lastFrameMs === null ? 1 / 60 : clamp((nowMs - this.lastFrameMs) / 1000, 0.001, 0.05);
    this.lastFrameMs = nowMs;

    try {
      this._stepAndRender(dt, nowMs / 1000);
    } catch (err) {
      console.warn('Live2D frame render error, falling back to static sprites:', err);
      this._pauseLoop();
      this.enabled = false;
      this.onFallback?.(err?.message || 'WEBGL2_RENDER_ERROR');
      return;
    }

    if (this.playing && this.enabled && !this.pausedByVisibility && !this.contextLost) {
      this.rafId = requestAnimationFrame(this._rafTick);
    }
  }

  _computeGazeTargets(nowMs) {
    // Extended 5-second touch gaze hold before gently returning to center
    const idleTimeout = this.lastPointerType === 'touch' ? 5000 : 8500;
    if (!this.pointerClient || (!this.isPointerDown && nowMs - this.lastPointerActiveMs > idleTimeout)) {
      return { eyeX: 0, eyeY: 0, headX: 0, headY: 0, active: false };
    }

    const rect = this.canvas ? this.canvas.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { eyeX: 0, eyeY: 0, headX: 0, headY: 0, active: false };
    }

    const facePt = typeof this.renderer.faceClientPoint === 'function'
      ? this.renderer.faceClientPoint()
      : null;
    const anchorX = facePt ? facePt.x : rect.left + rect.width * 0.5;
    const anchorY = facePt ? facePt.y : rect.top + rect.height * 0.34;
    const radiusX = Math.max(105, rect.width * 0.44);
    const radiusY = Math.max(125, rect.height * 0.32);

    const dx = this.pointerClient.x - anchorX;
    const dy = -(this.pointerClient.y - anchorY);

    return {
      eyeX: Math.tanh((dx / radiusX) * 1.38) || 0,
      eyeY: Math.tanh((dy / radiusY) * 1.28) || 0,
      headX: Math.tanh((dx / (radiusX * 1.22)) * 1.24) || 0,
      headY: Math.tanh((dy / (radiusY * 1.22)) * 1.14) || 0,
      active: true
    };
  }

  _stepIdleMotion(dt, nowMs, working) {
    const im = this.idleMotion;
    const userBusy =
      this.isPointerDown ||
      this.lipSync.active ||
      this.demoMode ||
      Boolean(this.gesture) ||
      (this.pointerClient && nowMs - this.lastPointerActiveMs < 1800);

    if (userBusy) {
      // Smoothly yield to voice playback, Demo Sway, or active pointer interaction
      im.blend = lerp(im.blend, 0, 1 - Math.exp(-9.0 * dt));
      if (im.active && im.blend < 0.04) {
        im.active = null;
        this._scheduleNextIdle(5.0, 8.0);
      }
      return;
    }

    // Trigger a new organic idle motion every 5-8 seconds
    if (!im.active && this.elapsedSec >= im.nextTriggerSec) {
      const pool = IDLE_MOTION_TYPES.filter((t) => t !== im.lastType);
      const chosen = pool[Math.floor(Math.random() * pool.length)] || IDLE_MOTION_TYPES[0];
      const durations = {
        curious_tilt: 3.1,
        look_scenery: 4.1,
        nod_smile: 2.8,
        deep_breath_sway: 3.6
      };
      im.active = {
        type: chosen,
        dir: Math.random() < 0.5 ? -1 : 1,
        startSec: this.elapsedSec,
        durationSec: durations[chosen] || 3.2
      };
      im.lastType = chosen;
    }

    if (!im.active) {
      im.blend = lerp(im.blend, 0, 1 - Math.exp(-6.0 * dt));
      return;
    }

    const elapsed = this.elapsedSec - im.active.startSec;
    const progress = elapsed / im.active.durationSec;
    if (progress >= 1) {
      im.active = null;
      this._scheduleNextIdle(5.0, 8.0);
      return;
    }

    im.blend = lerp(im.blend, 1, 1 - Math.exp(-6.5 * dt));
    const env = smoothBell(progress) * im.blend;
    const d = im.active.dir;

    if (im.active.type === 'curious_tilt') {
      // Curious head tilt + soft lean + playful eye glance
      working.ParamAngleZ += d * 12.5 * env;
      working.ParamAngleX += d * 11.0 * env;
      working.ParamAngleY += 4.5 * env;
      working.ParamBodyAngleZ += d * 5.2 * env;
      working.ParamBodyAngleX += d * 5.5 * env;
      working.ParamEyeBallX += d * 0.42 * env;
      working.ParamEyeBallY += 0.22 * env;
      working.ParamBrowLY += 0.24 * env;
      working.ParamBrowRY += 0.24 * env;
      working.ParamArmL += -d * 0.14 * env;
      working.ParamArmR += d * 0.14 * env;
    } else if (im.active.type === 'look_scenery') {
      // Graceful left-to-right scenery look that drives hair & gothic skirt sway
      const sweep = Math.sin(progress * Math.PI * 2) * env;
      const lift = smoothBell(progress) * im.blend;
      working.ParamAngleX += d * 17.5 * sweep;
      working.ParamAngleY += 5.5 * lift;
      working.ParamAngleZ += -d * 6.5 * sweep;
      working.ParamBodyAngleX += d * 8.5 * sweep;
      working.ParamBodyAngleZ += -d * 4.8 * sweep;
      working.ParamEyeBallX += d * 0.72 * sweep;
      working.ParamEyeBallY += 0.18 * lift;
      working.ParamArmL += -d * 0.16 * sweep;
      working.ParamArmR += d * 0.16 * sweep;
    } else if (im.active.type === 'nod_smile') {
      // Two gentle affectionate nods with warm smile
      const nodWave = -Math.sin(progress * Math.PI * 2.5) * env;
      working.ParamAngleY += nodWave * 11.0 - 2.0 * env;
      working.ParamAngleZ += d * 4.2 * env;
      working.ParamBodyAngleY += nodWave * 3.2;
      working.ParamEyeLSmile = clamp(working.ParamEyeLSmile + 0.52 * env, 0, 1);
      working.ParamEyeRSmile = clamp(working.ParamEyeRSmile + 0.52 * env, 0, 1);
      working.ParamMouthForm = clamp(working.ParamMouthForm + 0.42 * env, -1, 1);
      working.ParamCheek = clamp(working.ParamCheek + 0.24 * env, 0, 1);
    } else if (im.active.type === 'deep_breath_sway') {
      // Deeper calm breath accompanied by flowing torso & hair/skirt rhythm
      const sway = Math.sin(progress * Math.PI * 1.5) * env;
      working.ParamAngleY += 6.5 * env - 3.0 * Math.sin(progress * Math.PI * 2) * env;
      working.ParamAngleX += d * 8.0 * sway;
      working.ParamAngleZ += d * 6.5 * sway;
      working.ParamBodyAngleX += d * 7.2 * sway;
      working.ParamBodyAngleY += 4.5 * env;
      working.ParamBodyAngleZ += d * 5.6 * sway;
      working.ParamArmL += -0.18 * env;
      working.ParamArmR += 0.18 * env;
    }
  }

  _stepDemoSway(dt, working) {
    const target = this.demoMode ? 1 : 0;
    this.demoBlend = lerp(this.demoBlend, target, 1 - Math.exp(-4.5 * dt));
    if (this.demoBlend < 0.004) return;

    this.demoPhase += dt;
    const t = this.demoPhase;
    const b = this.demoBlend;

    // Graceful continuous figure-8 dance-like sway driving full hair & gothic skirt physics
    const swayPrimary = Math.sin(t * 1.45);
    const swayDouble = Math.sin(t * 2.9 + 0.5);
    const swayCos = Math.cos(t * 1.45);

    working.ParamAngleX += swayPrimary * 21.0 * b;
    working.ParamAngleY += swayDouble * 7.5 * b;
    working.ParamAngleZ += -swayPrimary * 10.5 * b;
    working.ParamBodyAngleX += swayPrimary * 13.0 * b;
    working.ParamBodyAngleY += swayDouble * 3.8 * b;
    working.ParamBodyAngleZ += -swayPrimary * 8.2 * b;
    working.ParamEyeBallX += swayCos * 0.45 * b;
    working.ParamEyeBallY += swayDouble * 0.18 * b;
    working.ParamArmL += (-swayPrimary * 0.24 + swayDouble * 0.08) * b;
    working.ParamArmR += (swayPrimary * 0.24 + swayDouble * 0.08) * b;
  }

  _stepGesture(working) {
    if (!this.gesture) return;
    const elapsed = this.elapsedSec - this.gesture.startSec;
    const progress = elapsed / this.gesture.durationSec;
    if (progress >= 1) {
      this.gesture = null;
      return;
    }
    const env = smoothBell(progress);
    const d = this.gesture.dir;

    if (this.gesture.type === 'nod') {
      const nod = -Math.sin(progress * Math.PI * 2.4) * env;
      working.ParamAngleY += nod * 12.0;
      working.ParamBodyAngleY += nod * 3.5;
      working.ParamAngleZ += d * 3.5 * env;
    } else if (this.gesture.type === 'tilt') {
      working.ParamAngleZ += d * 13.5 * env;
      working.ParamAngleX += d * 9.5 * env;
      working.ParamBodyAngleZ += d * 5.0 * env;
    } else if (this.gesture.type === 'shy_fidget') {
      const wiggle = Math.sin(progress * Math.PI * 2) * env;
      working.ParamAngleZ += d * 10.0 * env;
      working.ParamAngleY += -7.5 * env;
      working.ParamAngleX += d * 11.0 * wiggle;
      working.ParamBodyAngleZ += d * 6.0 * wiggle;
      working.ParamEyeBallX += -d * 0.45 * env;
      working.ParamEyeBallY += -0.25 * env;
    } else if (this.gesture.type === 'surprised_bounce') {
      const jolt = Math.sin(progress * Math.PI * 3) * (1 - progress);
      working.ParamAngleY += 9.5 * env;
      working.ParamAngleZ += d * 8.0 * jolt;
      working.ParamBodyAngleY += 5.5 * env;
    }
  }

  _stepLipSync(dt, nowMs, working) {
    const ls = this.lipSync;
    const targetWeight = ls.active ? 1 : 0;
    const wAlpha = 1 - Math.exp(-(ls.active ? 22 : 12) * dt);
    ls.weight = lerp(ls.weight, targetWeight, wAlpha);

    if (ls.active && ls.timeline) {
      let playbackMs = 0;
      if (ls.audioEl) {
        const audio = ls.audioEl;
        if (!ls.durationScaled && Number.isFinite(audio.duration) && audio.duration > 0.1 && ls.timeline.totalMs > 0) {
          ls.timeline = scaleTimeline(ls.timeline, (audio.duration * 1000) / ls.timeline.totalMs);
          ls.durationScaled = true;
        }
        playbackMs = Math.max(0, (audio.currentTime || 0) * 1000);
        if (audio.ended) {
          ls.active = false;
        }
      } else {
        playbackMs = Math.max(0, nowMs - ls.startPerfMs + ls.charOffsetMs);
      }

      const seg = findSegmentAt(ls.timeline, playbackMs);
      let visemeId = 'REST';
      let envelope = 1.0;

      if (seg && playbackMs <= ls.timeline.totalMs + 220) {
        visemeId = seg.viseme || 'REST';
        if (visemeId !== 'REST' && seg.durMs > 20) {
          const localRatio = clamp((playbackMs - seg.startMs) / seg.durMs, 0, 1);
          envelope = 0.58 + 0.42 * Math.sin(localRatio * Math.PI);
        }
      }

      const vowelParams = VOWEL_MAP[visemeId] || VOWEL_MAP.REST || {};
      const mAlpha = 1 - Math.exp(-22 * dt);
      for (const key of MOUTH_PARAM_KEYS) {
        const rawTarget = typeof vowelParams[key] === 'number' ? vowelParams[key] : 0;
        let scaled = rawTarget;
        if (key === 'ParamMouthOpenY') {
          scaled = rawTarget * envelope * 0.48;
        } else if (key === 'ParamMouthFunnel') {
          scaled = rawTarget * 0.44;
        } else if (key === 'ParamMouthPucker') {
          scaled = rawTarget * 0.38;
        } else if (key === 'ParamMouthForm') {
          scaled = clamp(rawTarget * 0.55 + 0.12, -0.25, 0.52);
        } else if (key === 'ParamMouthX') {
          scaled = clamp(rawTarget * 0.35, -0.2, 0.2);
        }
        ls.mouthCurrent[key] = lerp(ls.mouthCurrent[key] || 0, scaled, mAlpha);
      }
    } else if (ls.weight > 0.002) {
      const rest = CUSTOM_EXPRESSIONS.neutral;
      const mAlpha = 1 - Math.exp(-16 * dt);
      for (const key of MOUTH_PARAM_KEYS) {
        const targetVal = typeof rest[key] === 'number' ? rest[key] : 0;
        ls.mouthCurrent[key] = lerp(ls.mouthCurrent[key] || 0, targetVal, mAlpha);
      }
    }

    if (ls.weight > 0.005) {
      for (const key of MOUTH_PARAM_KEYS) {
        const baseVal = typeof working[key] === 'number' ? working[key] : 0;
        working[key] = lerp(baseVal, ls.mouthCurrent[key] || 0, ls.weight);
      }
    }
  }

  _stepAndRender(dt, nowSec) {
    if (!this.renderer || !this.physics || !this.manifest) return;
    this.elapsedSec += dt;
    const nowMs = nowSec * 1000;

    const base = createDefaultParams();
    const working = this.workingParams;
    for (const key of Object.keys(base)) {
      working[key] = base[key];
    }

    // 1. Expression smooth blending first (so idle/gestures can layer delicately on top)
    const activeExprKey = this.tempExpressionKey || this.baseExpressionKey || 'neutral';
    const targetExpr = CUSTOM_EXPRESSIONS[activeExprKey] || CUSTOM_EXPRESSIONS.neutral;
    const exprAlpha = 1 - Math.exp(-9.5 * dt);

    for (const key of Object.keys(targetExpr)) {
      const cur = typeof this.expressionCurrent[key] === 'number'
        ? this.expressionCurrent[key]
        : base[key];
      const next = lerp(cur, targetExpr[key], exprAlpha);
      this.expressionCurrent[key] = next;
      working[key] = next;
    }

    // 2. Baseline living micro-sway (breathing rhythm + subtle organic flow)
    const idleAngleZ = Math.sin(this.elapsedSec * 0.78) * 2.4;
    const idleAngleX = Math.sin(this.elapsedSec * 0.48 + 0.7) * 2.9;
    const idleBodyX = Math.sin(this.elapsedSec * 0.58) * 2.0;
    const idleBodyZ = Math.sin(this.elapsedSec * 0.78 + 0.35) * 1.45;
    working.ParamAngleX += idleAngleX;
    working.ParamAngleZ += idleAngleZ;
    working.ParamBodyAngleX += idleBodyX;
    working.ParamBodyAngleZ += idleBodyZ;

    // 3. Smooth pointer & touch drag gaze follow (face-safe head yaw/pitch prevents cheek/jaw distortion while keeping lively body/hair/skirt turn)
    const targets = this._computeGazeTargets(nowMs);
    const eyeAlpha = 1 - Math.exp(-15.5 * dt);
    const headAlpha = 1 - Math.exp(-7.2 * dt);
    this.eyeSmooth.x = lerp(this.eyeSmooth.x, targets.eyeX, eyeAlpha);
    this.eyeSmooth.y = lerp(this.eyeSmooth.y, targets.eyeY, eyeAlpha);
    this.headSmooth.x = lerp(this.headSmooth.x, targets.headX, headAlpha);
    this.headSmooth.y = lerp(this.headSmooth.y, targets.headY, headAlpha);

    working.ParamEyeBallX = clamp(this.eyeSmooth.x * 0.96, -1, 1);
    working.ParamEyeBallY = clamp(this.eyeSmooth.y * 0.92, -1, 1);
    working.ParamAngleX += this.headSmooth.x * 19.0;
    working.ParamAngleY += this.headSmooth.y * 14.5;
    working.ParamAngleZ += -this.headSmooth.x * 8.5;
    working.ParamBodyAngleX += this.headSmooth.x * 14.0;
    working.ParamBodyAngleY += this.headSmooth.y * 5.2;
    working.ParamBodyAngleZ += -this.headSmooth.x * 9.5;
    working.ParamArmL += -this.headSmooth.x * 0.22 + this.headSmooth.y * 0.1;
    working.ParamArmR += this.headSmooth.x * 0.22 + this.headSmooth.y * 0.1;

    // 4. Scheduled Idle Motions (5-8s, auto-yields to voice/drag/Demo) + Demo Sway + Gestures
    this._stepIdleMotion(dt, nowMs, working);
    this._stepDemoSway(dt, working);
    this._stepGesture(working);

    // 5. Tap/shock/swipe physics impulse decay
    let externalForce = undefined;
    if (Math.abs(this.impulse.x) > 0.004 || Math.abs(this.impulse.y) > 0.004 || Math.abs(this.impulse.tilt) > 0.02) {
      const decay = Math.exp(-5.8 * dt);
      working.ParamAngleZ += this.impulse.tilt;
      externalForce = {
        gravityX: 0,
        gravityY: 0,
        impulseX: this.impulse.x,
        impulseY: this.impulse.y
      };
      this.impulse.x *= decay;
      this.impulse.y *= decay;
      this.impulse.tilt *= decay;
    }

    // Clamp final pose channels within face-safe Live2D rig limits (zero face-outline distortion on turn)
    working.ParamAngleX = clamp(working.ParamAngleX, -19, 19);
    working.ParamAngleY = clamp(working.ParamAngleY, -15, 15);
    working.ParamAngleZ = clamp(working.ParamAngleZ, -22, 22);
    working.ParamBodyAngleX = clamp(working.ParamBodyAngleX, -15, 15);
    working.ParamBodyAngleY = clamp(working.ParamBodyAngleY, -10, 10);
    working.ParamBodyAngleZ = clamp(working.ParamBodyAngleZ, -12, 12);
    working.ParamEyeBallX = clamp(working.ParamEyeBallX, -1, 1);
    working.ParamEyeBallY = clamp(working.ParamEyeBallY, -1, 1);
    working.ParamArmL = clamp(working.ParamArmL, -1, 1);
    working.ParamArmR = clamp(working.ParamArmR, -1, 1);

    // 6. AIUEO Lip-Sync overrides mouth parameters cleanly while speaking
    this._stepLipSync(dt, nowMs, working);

    // Hard safety clamps on mouth & jaw-driving channels to prevent any lip/chin clipping or tearing
    working.ParamMouthOpenY = clamp(working.ParamMouthOpenY, 0, 0.5);
    working.ParamMouthFunnel = clamp(working.ParamMouthFunnel, 0, 0.45);
    working.ParamMouthPucker = clamp(working.ParamMouthPucker, 0, 0.38);
    working.ParamMouthForm = clamp(working.ParamMouthForm, -0.28, 0.62);
    working.ParamMouthX = clamp(working.ParamMouthX, -0.2, 0.2);
    working.ParamCheekPuff = clamp(working.ParamCheekPuff, 0, 0.12);

    // 7. Physics step (breathing, natural blinking, lively hair, 2-tier gothic dress & bust)
    const solved = this.physics.update(
      dt,
      working,
      this.physicsConfig,
      this.physicsConfig.autoBlink,
      externalForce
    );

    // 8. Render with strict DPR <= 2 buffer sizing
    const sizeOverride = this._getDprCappedSizeOverride();
    this.renderer.render(
      solved,
      { ...this.renderOptions, timeSec: nowSec },
      sizeOverride
    );
  }

  _disposeRendererOnly() {
    this._pauseLoop();
    if (this.renderer) {
      try {
        this.renderer.dispose();
      } catch (_e) {}
      this.renderer = null;
    }
    this.physics = null;
    this.manifest = null;
    this.initialized = false;
  }
}

const controller = new EchidnaLive2DController();
window.EchidnaLive2D = controller;
window.dispatchEvent(new CustomEvent('echidna-live2d-ready'));
