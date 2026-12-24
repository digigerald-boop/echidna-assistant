// =========================================================
// Echidna Assistant — Standalone Live2D WebGL2 Controller
// Renders the 34-layer rigged Echidna model locally with:
// - Automatic breathing, natural blinking & hair/gown physics
// - Desktop mouse & mobile touch smooth head/eye gaze tracking
// - Japanese AIUEO lip-sync (both Gemini TTS <audio> & speechSynthesis)
// - Head/face tap expressions + physics shake reactions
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
} from '/live2d/engine/banana-live2d-bundle.js';

const RIG_URL = '/live2d/echidna/rig.json';
const MAX_DPR = 2;

// Exact Echidna render tuning from langcore-live2d-studio/src/characters/echidna/pack.json
// Intentionally omits `sampling` so TextureSampler enforces Math.min(2, devicePixelRatio).
const ECHIDNA_RENDER_CONFIG = Object.freeze({
  bangsShadow: {
    alpha: 0.12,
    offsetY: 6
  },
  eyeGaze: {
    irisX: 2.8,
    irisUpY: 1.6,
    irisDownY: 1.8,
    pupilX: 3.2,
    pupilUpY: 1.8,
    pupilDownY: 2.0,
    highlightMainX: 3.4,
    highlightMainY: 2.0,
    highlightSubX: 2.2,
    highlightSubY: 1.4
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

// Gentle resting smile & custom expressive states tuned for Echidna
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
    ParamMouthForm: 0.28,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamMouthX: 0,
    ParamCheek: 0.24
  },
  study: {
    ...(PRESET_MAP.focused || {}),
    ParamEyeLOpen: 0.9,
    ParamEyeROpen: 0.9,
    ParamEyeLSmile: 0.08,
    ParamEyeRSmile: 0.08,
    ParamBrowLY: -0.12,
    ParamBrowRY: -0.12,
    ParamBrowLAngle: -0.16,
    ParamBrowRAngle: -0.16,
    ParamMouthOpenY: 0,
    ParamMouthForm: 0.12,
    ParamMouthFunnel: 0,
    ParamMouthPucker: 0,
    ParamCheek: 0.16
  },
  smile: {
    ...(PRESET_MAP.happy || {}),
    ParamEyeLOpen: 0.88,
    ParamEyeROpen: 0.88,
    ParamEyeLSmile: 0.86,
    ParamEyeRSmile: 0.86,
    ParamEyeStarry: 0.4,
    ParamBrowLY: 0.42,
    ParamBrowRY: 0.42,
    ParamMouthOpenY: 0.22,
    ParamMouthForm: 0.95,
    ParamCheek: 0.78
  },
  surprised: {
    ...(PRESET_MAP.surprised || {}),
    ParamEyeLOpen: 1.2,
    ParamEyeROpen: 1.2,
    ParamEyeLSmile: 0.12,
    ParamEyeRSmile: 0.12,
    ParamEyeStarry: 0.85,
    ParamBrowLY: 0.85,
    ParamBrowRY: 0.85,
    ParamMouthOpenY: 0.76,
    ParamMouthForm: -0.18,
    ParamMouthFunnel: 0.82,
    ParamMouthPucker: 0.35,
    ParamCheek: 0.65
  },
  amused: {
    ...(PRESET_MAP.amused || {}),
    ParamMouthOpenY: 0.18,
    ParamMouthForm: 0.88,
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

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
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

    this.renderer = null;
    this.physics = null;
    this.manifest = null;
    this.physicsConfig = createDefaultPhysicsConfig({
      enabled: true,
      hairStiffness: 1.0,
      hairDamping: 0.9,
      clothIntensity: 1.08,
      breathEnabled: true,
      breathSpeed: 0.95,
      breathAmp: 1.0,
      autoBlink: true,
      blinkInterval: 3.5,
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

    // Gaze & pointer tracking state
    this.pointerClient = null;
    this.lastPointerActiveMs = 0;
    this.lastPointerType = 'mouse';
    this.eyeSmooth = { x: 0, y: 0 };
    this.headSmooth = { x: 0, y: 0 };

    // Physics impulse (head tap / shock shake)
    this.impulse = { x: 0, y: 0, vx: 0, vy: 0, tilt: 0, decayUntilMs: 0 };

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
    this._onPointerLeave = this._handlePointerLeave.bind(this);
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

  isSupported() {
    if (this.supported === null) {
      this.supported = detectWebGL2Support();
    }
    return this.supported;
  }

  isReady() {
    return this.initialized && !this.contextLost && Boolean(this.renderer && this.manifest);
  }

  async init({ canvas, stageEl, onFallback, onReady } = {}) {
    if (canvas) this.canvas = canvas;
    if (stageEl) this.stageEl = stageEl;
    if (typeof onFallback === 'function') this.onFallback = onFallback;
    if (typeof onReady === 'function') this.onReady = onReady;

    if (this.initialized) return true;
    if (this.initializingPromise) return this.initializingPromise;

    this.initializingPromise = (async () => {
      if (!this.canvas || !this.isSupported()) {
        this.supported = false;
        this.onFallback?.('WEBGL2_UNSUPPORTED');
        return false;
      }

      try {
        this.renderer = new Live2DWebGLRenderer(this.canvas, {
          releaseContextOnInitFailure: true
        });
      } catch (err) {
        console.warn('WebGL2 renderer creation failed, falling back to static sprites:', err);
        this._disposeRendererOnly();
        this.supported = false;
        this.onFallback?.(err?.message || 'WEBGL2_INIT_FAILED');
        return false;
      }

      try {
        this.physics = new Live2DPhysicsEngine();

        const manifest = await loadRigFromUrl(RIG_URL, {
          characterId: 'echidna',
          resolveAssetUrl: (src) => {
            const filename = String(src || '').split('/').pop();
            return filename ? `/live2d/echidna/parts/${filename}` : src;
          }
        });
        await this.renderer.loadRig(manifest, ECHIDNA_RENDER_CONFIG);

        this.manifest = manifest;
        this.physics.setChains(manifest.physics, manifest.physicsFps);
        this.physics.setHeadRange(manifest.headRange);
        this.physics.reset();

        this._attachListeners();
        this._updateFraming();
        this.initialized = true;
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
        this.onFallback?.(err?.message || 'LIVE2D_LOAD_FAILED');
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
  }

  triggerExpression(expressionKey, durationMs = 2600, impulseStrength = 0) {
    if (this.tempExpressionTimer) {
      clearTimeout(this.tempExpressionTimer);
      this.tempExpressionTimer = null;
    }
    if (!expressionKey || expressionKey === 'neutral') {
      this.tempExpressionKey = null;
    } else {
      this.tempExpressionKey = CUSTOM_EXPRESSIONS[expressionKey] ? expressionKey : 'smile';
      if (durationMs > 0) {
        this.tempExpressionTimer = setTimeout(() => {
          this.tempExpressionKey = null;
          this.tempExpressionTimer = null;
        }, durationMs);
      }
    }
    if (impulseStrength > 0) {
      this._applyImpulse(impulseStrength);
    }
  }

  clearTemporaryExpression() {
    if (this.tempExpressionTimer) {
      clearTimeout(this.tempExpressionTimer);
      this.tempExpressionTimer = null;
    }
    this.tempExpressionKey = null;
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

    // Look directly toward the tap briefly
    if (Number.isFinite(clientX) && Number.isFinite(clientY)) {
      this.pointerClient = { x: clientX, y: clientY };
      this.lastPointerActiveMs = performance.now();
      this.lastPointerType = 'touch';
    }

    let expr;
    let strength;
    if (mode === 'shock') {
      expr = 'surprised';
      strength = 1.05;
      // Duration controlled by shock recovery / setSceneMood
      this.triggerExpression('surprised', 0, strength);
    } else if (mode === 'smile') {
      expr = 'smile';
      strength = 0.6;
      this.triggerExpression('smile', 2800, strength);
    } else {
      // Alternate naturally between surprised and warm smile on head taps
      expr = this.tapToggleIndex % 2 === 0 ? 'surprised' : 'smile';
      this.tapToggleIndex += 1;
      strength = expr === 'surprised' ? 0.95 : 0.65;
      this.triggerExpression(expr, 3200, strength);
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
  }

  notifySpeechBoundary(charIndex) {
    if (!this.lipSync.active || !this.lipSync.timeline || this.lipSync.audioEl) return;
    if (!Number.isFinite(charIndex)) return;
    const seg = findSegmentByChar(this.lipSync.timeline, charIndex);
    if (!seg) return;
    const elapsed = performance.now() - this.lipSync.startPerfMs;
    const targetOffset = seg.startMs - elapsed;
    // Blend correction gently so lips stay aligned without snapping abruptly
    this.lipSync.charOffsetMs = lerp(this.lipSync.charOffsetMs, targetOffset, 0.65);
  }

  stopSpeechLipSync() {
    this.lipSync.active = false;
    this.lipSync.audioEl = null;
    this.lipSync.timeline = null;
    this.lipSync.durationScaled = false;
    this.lipSync.charOffsetMs = 0;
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
      expression: this.tempExpressionKey || this.baseExpressionKey,
      lipSyncActive: this.lipSync.active,
      facePoint: this.renderer && typeof this.renderer.faceClientPoint === 'function'
        ? this.renderer.faceClientPoint()
        : null
    };
  }

  _applyImpulse(strength = 0.85) {
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.impulse.x = clamp(dir * strength, -1.2, 1.2);
    this.impulse.y = clamp(-0.55 * strength, -1.0, 1.0);
    this.impulse.tilt = dir * 5.2 * strength;
    this.impulse.decayUntilMs = performance.now() + 520;
  }

  _updateFraming() {
    if (!this.canvas || !this.manifest) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const modelAspect = this.manifest.canvasWidth / this.manifest.canvasHeight; // 0.75
    const viewAspect = rect.width / rect.height;
    const sy = viewAspect > modelAspect ? 1 : viewAspect / modelAspect;

    // Keep sy * zoom ~ 1.00 across 9:19.5 iPhones, 9:16 mobile, and desktop stages
    // so Echidna's face & upper body sit cleanly between top header and bottom dialogue box.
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
    window.addEventListener('pointerleave', this._onPointerLeave, { passive: true });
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

  _handlePointerMove(e) {
    if (!this.enabled || !this.playing) return;
    this.pointerClient = { x: e.clientX, y: e.clientY };
    this.lastPointerActiveMs = performance.now();
    this.lastPointerType = e.pointerType || 'mouse';
  }

  _handlePointerDown(e) {
    if (!this.enabled || !this.playing) return;
    this.pointerClient = { x: e.clientX, y: e.clientY };
    this.lastPointerActiveMs = performance.now();
    this.lastPointerType = e.pointerType || 'touch';
  }

  _handlePointerLeave() {
    this.pointerClient = null;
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
    // On touch devices, gently return gaze to center after 3.2s of inactivity
    const idleTimeout = this.lastPointerType === 'touch' ? 3200 : 8000;
    if (!this.pointerClient || nowMs - this.lastPointerActiveMs > idleTimeout) {
      return { eyeX: 0, eyeY: 0, headX: 0, headY: 0 };
    }

    const rect = this.canvas ? this.canvas.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { eyeX: 0, eyeY: 0, headX: 0, headY: 0 };
    }

    const facePt = typeof this.renderer.faceClientPoint === 'function'
      ? this.renderer.faceClientPoint()
      : null;
    const anchorX = facePt ? facePt.x : rect.left + rect.width * 0.5;
    const anchorY = facePt ? facePt.y : rect.top + rect.height * 0.34;
    const radiusX = Math.max(120, rect.width * 0.52);
    const radiusY = Math.max(140, rect.height * 0.36);

    const dx = this.pointerClient.x - anchorX;
    const dy = -(this.pointerClient.y - anchorY);

    return {
      eyeX: Math.tanh((dx / radiusX) * 1.25) || 0,
      eyeY: Math.tanh((dy / radiusY) * 1.15) || 0,
      headX: Math.tanh((dx / (radiusX * 1.45)) * 1.05) || 0,
      headY: Math.tanh((dy / (radiusY * 1.45)) * 0.95) || 0
    };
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
          // Natural syllable opening arc so repeated vowels visibly articulate
          envelope = 0.58 + 0.42 * Math.sin(localRatio * Math.PI);
        }
      }

      const vowelParams = VOWEL_MAP[visemeId] || VOWEL_MAP.REST || {};
      const mAlpha = 1 - Math.exp(-26 * dt);
      for (const key of MOUTH_PARAM_KEYS) {
        const rawTarget = typeof vowelParams[key] === 'number' ? vowelParams[key] : 0;
        const scaled = key === 'ParamMouthOpenY' ? rawTarget * envelope : rawTarget;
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

    // 1. Subtle idle organic motion (breathing body sway + gentle head micro-drift)
    const idleAngleZ = Math.sin(this.elapsedSec * 0.68) * 1.45;
    const idleAngleX = Math.sin(this.elapsedSec * 0.42 + 0.7) * 1.8;
    const idleBodyX = Math.sin(this.elapsedSec * 0.52) * 1.1;
    working.ParamAngleX += idleAngleX;
    working.ParamAngleZ += idleAngleZ;
    working.ParamBodyAngleX += idleBodyX;

    // 2. Smooth gaze & head tracking
    const targets = this._computeGazeTargets(nowMs);
    const eyeAlpha = 1 - Math.exp(-14.5 * dt);
    const headAlpha = 1 - Math.exp(-6.2 * dt);
    this.eyeSmooth.x = lerp(this.eyeSmooth.x, targets.eyeX, eyeAlpha);
    this.eyeSmooth.y = lerp(this.eyeSmooth.y, targets.eyeY, eyeAlpha);
    this.headSmooth.x = lerp(this.headSmooth.x, targets.headX, headAlpha);
    this.headSmooth.y = lerp(this.headSmooth.y, targets.headY, headAlpha);

    working.ParamEyeBallX = clamp(this.eyeSmooth.x * 0.94, -1, 1);
    working.ParamEyeBallY = clamp(this.eyeSmooth.y * 0.88, -1, 1);
    working.ParamAngleX = clamp(working.ParamAngleX + this.headSmooth.x * 20, -30, 30);
    working.ParamAngleY = clamp(working.ParamAngleY + this.headSmooth.y * 14, -30, 30);
    working.ParamAngleZ = clamp(working.ParamAngleZ + this.headSmooth.x * -5.8, -30, 30);
    working.ParamBodyAngleX = clamp(working.ParamBodyAngleX + this.headSmooth.x * 7.5, -15, 15);
    working.ParamBodyAngleY = clamp(working.ParamBodyAngleY + this.headSmooth.y * 3.5, -10, 10);
    working.ParamBodyAngleZ = clamp(working.ParamBodyAngleZ + this.headSmooth.x * -4.0, -12, 12);

    // 3. Expression smooth blending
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

    // 4. Tap/shock physics impulse decay
    let externalForce = undefined;
    if (Math.abs(this.impulse.x) > 0.004 || Math.abs(this.impulse.y) > 0.004 || Math.abs(this.impulse.tilt) > 0.02) {
      const decay = Math.exp(-6.5 * dt);
      working.ParamAngleZ = clamp(working.ParamAngleZ + this.impulse.tilt, -30, 30);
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

    // 5. AIUEO Lip-Sync overrides mouth parameters cleanly while speaking
    this._stepLipSync(dt, nowMs, working);

    // 6. Physics step (breathing, natural blinking, hair & 2-tier gothic dress pendulums)
    const solved = this.physics.update(
      dt,
      working,
      this.physicsConfig,
      this.physicsConfig.autoBlink,
      externalForce
    );

    // 7. Render with strict DPR <= 2 buffer sizing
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
