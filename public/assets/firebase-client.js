import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

const MODEL_ID_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

let app = null;
let db = null;
let auth = null;
let unsubscribeDoc = null;
let saveDebounceTimer = null;
let lastWrittenTimestamp = 0;
let serverConfig = { serverGeminiEnabled: false, googleClientId: '' };

// Strictly in-memory Google Workspace OAuth access token (never persisted to storage)
let cachedAccessToken = null;
let tokenExpiryTime = 0;
let gsiTokenClient = null;
let gsiClientIdInitialized = '';
let inFlightGsiRequest = null;

let callbacks = {
  getLocalState: () => ({}),
  onAuthChange: () => {},
  onCloudData: () => {},
  onSyncStatus: () => {},
  onServerConfig: () => {},
  onCalendarAuthChange: () => {}
};

function notifyCalendarAuthChange() {
  try {
    callbacks.onCalendarAuthChange(hasValidAccessToken());
  } catch (err) {
    console.error('onCalendarAuthChange callback error:', err);
  }
}

function setAccessToken(token, expiresInSeconds = 3600) {
  if (typeof token !== 'string' || !token.trim()) return false;
  const ttlSec = Math.max(60, Number(expiresInSeconds || 3600) - 300);
  cachedAccessToken = token.trim();
  tokenExpiryTime = Date.now() + ttlSec * 1000;
  notifyCalendarAuthChange();
  return true;
}

function hasValidAccessToken() {
  return Boolean(cachedAccessToken && Date.now() < tokenExpiryTime);
}

function clearAccessToken() {
  const hadToken = Boolean(cachedAccessToken);
  cachedAccessToken = null;
  tokenExpiryTime = 0;
  if (hadToken) {
    notifyCalendarAuthChange();
  }
}

function ensureGsiTokenClient() {
  const clientId = (serverConfig.googleClientId || '').trim();
  if (!clientId) return null;
  if (!window.google?.accounts?.oauth2?.initTokenClient) return null;
  if (gsiTokenClient && gsiClientIdInitialized === clientId) return gsiTokenClient;
  gsiTokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: CALENDAR_SCOPE,
    callback: () => {}
  });
  gsiClientIdInitialized = clientId;
  return gsiTokenClient;
}

function requestGsiAccessToken({ prompt = 'consent', hint = '' } = {}) {
  const client = ensureGsiTokenClient();
  if (!client) {
    return Promise.reject(new Error('GSI token client unavailable'));
  }
  if (inFlightGsiRequest) return inFlightGsiRequest;

  inFlightGsiRequest = new Promise((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      inFlightGsiRequest = null;
      reject(Object.assign(new Error('Google 行事曆授權逾時，請再試一次。'), { code: 'timeout' }));
    }, 60000);

    client.callback = (resp) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      inFlightGsiRequest = null;
      if (resp?.error) {
        reject(
          Object.assign(new Error(resp.error_description || resp.error), {
            code: resp.error
          })
        );
        return;
      }
      if (!resp?.access_token) {
        reject(Object.assign(new Error('未取得 Google 行事曆存取權杖'), { code: 'missing_token' }));
        return;
      }
      setAccessToken(resp.access_token, Number(resp.expires_in) || 3600);
      resolve(cachedAccessToken);
    };

    client.error_callback = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      inFlightGsiRequest = null;
      reject(
        Object.assign(new Error(err?.message || err?.type || '使用者取消授權'), {
          code: err?.type || 'popup_closed'
        })
      );
    };

    const reqOpts = { prompt };
    if (hint) reqOpts.hint = hint;
    client.requestAccessToken(reqOpts);
  });

  return inFlightGsiRequest;
}

function handleFirestoreError(error, operationType, path) {
  const u = auth ? auth.currentUser : null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid ?? null,
      email: u?.email ?? null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
      tenantId: u?.tenantId ?? null,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email
        })) || []
    }
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function sanitizeArray(arr, maxLen, mapper) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, maxLen).map(mapper).filter(Boolean);
}

function sanitizeStateForCloud(uid, rawState) {
  const needs = sanitizeArray(rawState?.needs, 200, (item) => {
    if (!item || typeof item !== 'object') return null;
    return {
      id: String(item.id || '').slice(0, 64),
      text: String(item.text || '').slice(0, 500),
      tag: String(item.tag || '待處理').slice(0, 40),
      done: Boolean(item.done)
    };
  });

  const topics = sanitizeArray(rawState?.topics, 200, (item) => {
    if (!item || typeof item !== 'object') return null;
    return {
      id: String(item.id || '').slice(0, 64),
      title: String(item.title || '').slice(0, 500),
      status: String(item.status || '靈感').slice(0, 40),
      starred: Boolean(item.starred)
    };
  });

  const threads = sanitizeArray(rawState?.threads, 200, (item) => {
    if (!item || typeof item !== 'object') return null;
    return {
      id: String(item.id || '').slice(0, 64),
      text: String(item.text || '').slice(0, 2000),
      time: String(item.time || '剛剛草擬').slice(0, 40)
    };
  });

  const xTrends = sanitizeArray(rawState?.xTrends, 100, (item) => {
    if (!item || typeof item !== 'object') return null;
    return {
      id: String(item.id || '').slice(0, 64),
      cat: String(item.cat || 'AI').slice(0, 40),
      tag: String(item.tag || '').slice(0, 80),
      title: String(item.title || '').slice(0, 500),
      heat: String(item.heat || '').slice(0, 60),
      saved: Boolean(item.saved)
    };
  });

  const kanban = sanitizeArray(rawState?.kanban, 200, (item) => {
    if (!item || typeof item !== 'object') return null;
    const validCols = ['todo', 'doing', 'done'];
    const col = validCols.includes(item.col) ? item.col : 'todo';
    return {
      id: String(item.id || '').slice(0, 64),
      title: String(item.title || '').slice(0, 500),
      col
    };
  });

  const chatHistory = sanitizeArray(rawState?.chatHistory, 40, (item) => {
    if (!item || typeof item !== 'object') return null;
    return {
      role: item.role === 'model' ? 'model' : 'user',
      raw: String(item.raw || '').slice(0, 4000),
      display: String(item.display || '').slice(0, 2000)
    };
  });

  const rawModel = String(rawState?.aiPreferences?.model || 'gemini-3.5-flash-lite').trim();
  const model = MODEL_ID_REGEX.test(rawModel) ? rawModel : 'gemini-3.5-flash-lite';

  const rawWardrobeId =
    typeof rawState?.activeWardrobeId === 'string' ? rawState.activeWardrobeId.trim() : '';
  const activeWardrobeId = /^[a-zA-Z0-9_-]{1,64}$/.test(rawWardrobeId) ? rawWardrobeId : null;

  return {
    ownerId: uid,
    needs,
    topics,
    threads,
    xTrends,
    kanban,
    chatHistory,
    aiPreferences: {
      model,
      autoSpeak: rawState?.aiPreferences?.autoSpeak !== false,
      shareContext: rawState?.aiPreferences?.shareContext !== false
    },
    activeWardrobeId,
    updatedAt: Date.now()
  };
}

function userStatePath(uid) {
  return `users/${uid}/state/appData`;
}

function userStateRef(uid) {
  return doc(db, 'users', uid, 'state', 'appData');
}

function setSyncStatus(status, detail = '') {
  try {
    callbacks.onSyncStatus({ status, detail, at: Date.now() });
  } catch (err) {
    console.error('onSyncStatus callback error:', err);
  }
}

async function writeCloudState(uid, localState) {
  if (!db) return null;
  const docPath = userStatePath(uid);
  const payload = sanitizeStateForCloud(uid, localState);
  lastWrittenTimestamp = payload.updatedAt;
  setSyncStatus('syncing', '正在同步至雲端...');
  try {
    await setDoc(userStateRef(uid), payload);
    setSyncStatus('synced', '已同步');
    return payload;
  } catch (err) {
    setSyncStatus('error', '同步失敗');
    handleFirestoreError(err, OperationType.WRITE, docPath);
  }
}

async function attachUserSync(user) {
  if (!db) return;
  if (unsubscribeDoc) {
    unsubscribeDoc();
    unsubscribeDoc = null;
  }

  const docPath = userStatePath(user.uid);
  const ref = userStateRef(user.uid);
  setSyncStatus('syncing', '正在檢查雲端資料...');

  try {
    const initialSnap = await getDoc(ref);
    if (!initialSnap.exists()) {
      const localState = callbacks.getLocalState();
      await writeCloudState(user.uid, localState);
      callbacks.onCloudData(null, { firstUpload: true });
    } else {
      const cloudData = initialSnap.data();
      callbacks.onCloudData(cloudData, { initialLoad: true });
      setSyncStatus('synced', '已同步');
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('the client is offline')) {
      console.warn('Firestore offline hint: verify network connectivity and firestoreDatabaseId.');
    }
    setSyncStatus('error', '讀取雲端資料失敗');
    try {
      handleFirestoreError(err, OperationType.GET, docPath);
    } catch (_ignored) {
      // Structured JSON already logged by handleFirestoreError
    }
    return;
  }

  unsubscribeDoc = onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      if (snap.metadata.hasPendingWrites) return;
      const data = snap.data();
      if (data && typeof data.updatedAt === 'number' && data.updatedAt === lastWrittenTimestamp) {
        setSyncStatus('synced', '已同步');
        return;
      }
      callbacks.onCloudData(data, { realtimeUpdate: true });
      setSyncStatus('synced', '已同步');
    },
    (err) => {
      setSyncStatus('error', '即時監聽中斷');
      try {
        handleFirestoreError(err, OperationType.GET, docPath);
      } catch (_ignored) {
        // Structured JSON already logged by handleFirestoreError
      }
    }
  );
}

function getStandaloneUrl() {
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

let initializedPromise = null;

async function ensureFirebaseInitialized() {
  if (initializedPromise) return initializedPromise;
  initializedPromise = (async () => {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Failed to load runtime config (HTTP ${res.status})`);
    }
    const cfg = await res.json();
    serverConfig = {
      serverGeminiEnabled: Boolean(cfg.serverGeminiEnabled),
      googleClientId: typeof cfg.googleClientId === 'string' ? cfg.googleClientId.trim() : '',
      fallbackModels: cfg.fallbackModels || []
    };
    callbacks.onServerConfig(serverConfig);

    const fbCfg = cfg.firebaseConfig;
    if (!fbCfg || !fbCfg.apiKey || !fbCfg.projectId) {
      throw new Error('Firebase web configuration is missing.');
    }

    app = initializeApp(fbCfg);
    db = fbCfg.firestoreDatabaseId
      ? getFirestore(app, fbCfg.firestoreDatabaseId)
      : getFirestore(app);
    auth = getAuth(app);

    onAuthStateChanged(auth, (user) => {
      if (saveDebounceTimer) {
        clearTimeout(saveDebounceTimer);
        saveDebounceTimer = null;
      }

      if (!user) {
        clearAccessToken();
        if (unsubscribeDoc) {
          unsubscribeDoc();
          unsubscribeDoc = null;
        }
        setSyncStatus('local', '本機模式');
        callbacks.onAuthChange(null);
        return;
      }

      callbacks.onAuthChange({
        uid: user.uid,
        displayName: user.displayName || '使用者',
        email: user.email || '',
        photoURL: user.photoURL || ''
      });
      attachUserSync(user);
    });
  })().catch((err) => {
    console.warn('Cloud sync initialization skipped (local mode):', err.message);
    callbacks.onServerConfig({ serverGeminiEnabled: false, googleClientId: '' });
    setSyncStatus('local', '本機模式');
  });
  return initializedPromise;
}

const EchidnaCloud = {
  init(userCallbacks) {
    callbacks = { ...callbacks, ...userCallbacks };
    ensureFirebaseInitialized();
  },

  async signInWithGoogle() {
    await ensureFirebaseInitialized();
    if (!auth) {
      return { ok: false, message: '登入服務尚未初始化完成' };
    }

    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
      window.location.replace(standaloneUrl.toString());
      return { redirected: true };
    }

    const provider = new GoogleAuthProvider();
    provider.addScope(CALENDAR_SCOPE);
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      const result = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        setAccessToken(cred.accessToken, 3600);
      }
      return {
        ok: true,
        user: result.user,
        hasCalendarToken: hasValidAccessToken()
      };
    } catch (err) {
      const code = err?.code || '';
      const popupIssueCodes = [
        'auth/popup-blocked',
        'auth/popup-closed-by-user',
        'auth/cancelled-popup-request',
        'auth/unauthorized-domain'
      ];
      return {
        ok: false,
        code,
        message: err instanceof Error ? err.message : String(err),
        needsStandaloneWindow:
          window.self !== window.top || popupIssueCodes.includes(code),
        standaloneUrl: getStandaloneUrl()
      };
    }
  },

  // Must only be called directly from a user click handler
  async authorizeCalendar() {
    await ensureFirebaseInitialized();
    const userEmail = auth?.currentUser?.email || '';

    // Prefer GSI Token Client when a public OAuth Client ID is explicitly configured
    if (ensureGsiTokenClient()) {
      try {
        await requestGsiAccessToken({ prompt: 'consent', hint: userEmail });
        return { ok: true, hasCalendarToken: hasValidAccessToken() };
      } catch (err) {
        return {
          ok: false,
          code: err?.code || 'gsi_error',
          message: err instanceof Error ? err.message : String(err)
        };
      }
    }

    if (!auth) {
      return { ok: false, message: '登入服務尚未初始化完成' };
    }

    const provider = new GoogleAuthProvider();
    provider.addScope(CALENDAR_SCOPE);
    const customParams = { prompt: 'consent' };
    if (userEmail) {
      customParams.login_hint = userEmail;
    }
    provider.setCustomParameters(customParams);

    try {
      const result = await signInWithPopup(auth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        setAccessToken(cred.accessToken, 3600);
      }
      if (!hasValidAccessToken()) {
        return {
          ok: false,
          code: 'missing_token',
          message: '授權完成但未取得 Google 行事曆權杖，請再試一次。'
        };
      }
      return { ok: true, hasCalendarToken: true };
    } catch (err) {
      const code = err?.code || '';
      const popupIssueCodes = [
        'auth/popup-blocked',
        'auth/popup-closed-by-user',
        'auth/cancelled-popup-request',
        'auth/unauthorized-domain'
      ];
      return {
        ok: false,
        code,
        message: err instanceof Error ? err.message : String(err),
        needsStandaloneWindow:
          window.self !== window.top || popupIssueCodes.includes(code),
        standaloneUrl: getStandaloneUrl()
      };
    }
  },

  hasCalendarAccess() {
    return hasValidAccessToken();
  },

  clearCalendarAccess() {
    clearAccessToken();
  },

  async fetchCalendarApi(url) {
    if (!hasValidAccessToken()) {
      const err = new Error('尚未授權讀取 Google 行事曆，請點擊按鈕完成授權。');
      err.code = 'NEEDS_AUTH';
      err.status = 401;
      throw err;
    }

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${cachedAccessToken}`
      }
    });

    if (res.status === 401) {
      clearAccessToken();
      const err = new Error('Google 行事曆授權已過期，請重新授權。');
      err.code = 'TOKEN_EXPIRED';
      err.status = 401;
      throw err;
    }

    if (res.status === 403) {
      const errJson = await res.json().catch(() => ({}));
      const upstreamMsg = errJson?.error?.message || '';
      const isScopeIssue = /insufficient|scope|permission/i.test(upstreamMsg);
      if (isScopeIssue) {
        clearAccessToken();
      }
      const err = new Error(
        isScopeIssue
          ? '尚未勾選「查看 Google 行事曆」唯讀權限，請點擊下方按鈕重新授權。'
          : upstreamMsg || '無法存取 Google 行事曆（權限不足或 API 受限）。'
      );
      err.code = 'FORBIDDEN';
      err.status = 403;
      throw err;
    }

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const err = new Error(errJson?.error?.message || `Google 行事曆連線失敗 (HTTP ${res.status})`);
      err.code = 'API_ERROR';
      err.status = res.status;
      throw err;
    }

    return res.json();
  },

  async signOutUser() {
    clearAccessToken();
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    if (unsubscribeDoc) {
      unsubscribeDoc();
      unsubscribeDoc = null;
    }
    if (auth) {
      await signOut(auth);
    }
  },

  scheduleSave(localState, immediate = false) {
    const user = auth ? auth.currentUser : null;
    if (!user) return;

    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }

    const run = () => {
      writeCloudState(user.uid, localState).catch(() => {
        // Error already logged in structured JSON format
      });
    };

    if (immediate) {
      run();
    } else {
      setSyncStatus('syncing', '準備同步...');
      saveDebounceTimer = setTimeout(run, 450);
    }
  },

  async forceSyncNow(localState) {
    const user = auth ? auth.currentUser : null;
    if (!user) return false;
    await writeCloudState(user.uid, localState);
    return true;
  },

  async getIdToken() {
    const user = auth ? auth.currentUser : null;
    if (!user) return null;
    return user.getIdToken();
  },

  getCurrentUser() {
    return auth ? auth.currentUser : null;
  },

  getServerConfig() {
    return serverConfig;
  },

  isEmbeddedIframe() {
    return window.self !== window.top;
  },

  getStandaloneUrl
};

window.EchidnaCloud = EchidnaCloud;
window.dispatchEvent(new CustomEvent('echidna-cloud-ready', { detail: EchidnaCloud }));
