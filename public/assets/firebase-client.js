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

let app = null;
let db = null;
let auth = null;
let unsubscribeDoc = null;
let saveDebounceTimer = null;
let lastWrittenTimestamp = 0;
let serverConfig = { serverGeminiEnabled: false };

let callbacks = {
  getLocalState: () => ({}),
  onAuthChange: () => {},
  onCloudData: () => {},
  onSyncStatus: () => {},
  onServerConfig: () => {}
};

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
    callbacks.onServerConfig({ serverGeminiEnabled: false });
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
      return { ok: false, message: 'Firebase 尚未初始化完成' };
    }

    const standaloneUrl = new URL(window.location.href);
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost';
      window.location.replace(standaloneUrl.toString());
      return { redirected: true };
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      const result = await signInWithPopup(auth, provider);
      return { ok: true, user: result.user };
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

  async signOutUser() {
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
