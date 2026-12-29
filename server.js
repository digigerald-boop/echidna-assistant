const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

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
const ALLOWED_TTS_VOICES = new Set([
  'Leda',
  'Vindemiatrix',
  'Aoede',
  'Zephyr',
  'Sulafat',
  'Despina',
  'Kore'
]);
const MODEL_ID_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;
const MAX_BODY_BYTES = 256 * 1024;

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let firebaseConfig = {};
try {
  firebaseConfig = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'firebase-applet-config.json'), 'utf8')
  );
} catch (err) {
  console.warn('Warning: firebase-applet-config.json not loaded:', err.message);
}

const FIREBASE_PROJECT_ID =
  process.env.GOOGLE_CLOUD_PROJECT || firebaseConfig.projectId || '';

const PUBLIC_FIREBASE_CONFIG = {
  apiKey: firebaseConfig.apiKey || '',
  authDomain: firebaseConfig.authDomain || '',
  projectId: firebaseConfig.projectId || '',
  storageBucket: firebaseConfig.storageBucket || '',
  messagingSenderId: firebaseConfig.messagingSenderId || '',
  appId: firebaseConfig.appId || '',
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || ''
};

// Cached Google public X.509 certificates for Firebase ID Token RS256 verification
let cachedCerts = null;
let cachedCertsExpiresAt = 0;

async function getFirebasePublicCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public certificates (HTTP ${res.status})`);
  }
  const certs = await res.json();
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 86400) : 3600;
  cachedCerts = certs;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlToBuffer(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(idToken) {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project ID is not configured on the server.');
  }
  const segments = String(idToken || '').split('.');
  if (segments.length !== 3) {
    throw new Error('Malformed JWT.');
  }

  const [headerB64, payloadB64, signatureB64] = segments;
  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64UrlToBuffer(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(payloadB64).toString('utf8'));
  } catch (_err) {
    throw new Error('Invalid JWT encoding.');
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported JWT header or missing kid.');
  }

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Matching Google public certificate not found.');
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const signatureBuf = decodeBase64UrlToBuffer(signatureB64);
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  if (!verifier.verify(certPem, signatureBuf)) {
    throw new Error('JWT signature verification failed.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('ID token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid iat claim.');
  }
  if (typeof payload.auth_time !== 'number' || payload.auth_time > nowSec + 300) {
    throw new Error('Invalid auth_time claim.');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid aud claim.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Invalid iss claim.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Invalid sub claim.');
  }

  return payload;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_err) {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function serveStaticFile(req, res, baseDir, relPath, cacheControl, extraHeaders = {}) {
  let decoded;
  try {
    decoded = decodeURIComponent(relPath);
  } catch (_err) {
    sendJson(res, 400, { error: 'BAD_PATH' });
    return;
  }
  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(baseDir, normalized);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    sendJson(res, 403, { error: 'FORBIDDEN' });
    return;
  }
  // Never serve dotfiles (e.g. .gitkeep)
  if (path.basename(fullPath).startsWith('.')) {
    sendJson(res, 404, { error: 'NOT_FOUND' });
    return;
  }
  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      sendJson(res, 404, { error: 'NOT_FOUND' });
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const fileSize = stats.size;
    const isHead = req.method === 'HEAD';
    const rangeHeader = req.headers && typeof req.headers.range === 'string' ? req.headers.range : '';

    if (rangeHeader && fileSize > 0) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        res.end();
        return;
      }
      let start;
      let end;
      if (match[1] === '' && match[2] !== '') {
        // Suffix byte range: bytes=-N
        const suffixLen = Number(match[2]);
        start = Math.max(0, fileSize - suffixLen);
        end = fileSize - 1;
      } else {
        start = match[1] === '' ? 0 : Number(match[1]);
        end = match[2] === '' ? fileSize - 1 : Math.min(Number(match[2]), fileSize - 1);
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= fileSize) {
        res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
        res.end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Type': contentType,
        'Content-Length': chunkSize,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': cacheControl,
        ...extraHeaders
      });
      if (isHead) {
        res.end();
        return;
      }
      fs.createReadStream(fullPath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheControl,
      ...extraHeaders
    });
    if (isHead) {
      res.end();
      return;
    }
    fs.createReadStream(fullPath).pipe(res);
  });
}

function cacheControlForPublicPath(pathname) {
  if (pathname.startsWith('/images/') || pathname.startsWith('/live2d/echidna/parts/')) {
    return 'public, max-age=604800';
  }
  if (pathname.startsWith('/data/') || pathname.startsWith('/live2d/')) return 'no-cache';
  if (pathname.startsWith('/css/') || pathname.startsWith('/js/') || pathname.startsWith('/assets/')) {
    return 'no-cache';
  }
  return 'no-cache';
}

async function handleApiChat(req, res) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return sendJson(res, 503, {
      error: 'SERVER_GEMINI_KEY_NOT_CONFIGURED',
      message: '伺服器尚未設定 GEMINI_API_KEY 環境變數，請使用本機 API Key 或於 Cloud Run 設定環境變數。'
    });
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return sendJson(res, 401, {
      error: 'UNAUTHENTICATED',
      message: '請先登入 Google 帳號後再使用伺服器代理。'
    });
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return sendJson(res, 401, {
      error: 'UNAUTHENTICATED',
      message: '缺少有效的登入憑證。'
    });
  }

  try {
    await verifyFirebaseIdToken(idToken);
  } catch (_err) {
    return sendJson(res, 401, {
      error: 'INVALID_TOKEN',
      message: '登入憑證已失效，請重新登入後再試。'
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      error: 'BAD_REQUEST',
      message: err.message
    });
  }

  const requestedModel =
    typeof body.model === 'string' && MODEL_ID_REGEX.test(body.model.trim())
      ? body.model.trim()
      : FALLBACK_MODELS[0];
  const isTestMode = Boolean(body.testMode);

  let payloadObj;
  if (isTestMode) {
    payloadObj = {
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
      generationConfig: { maxOutputTokens: 256 }
    };
  } else {
    if (!Array.isArray(body.contents) || body.contents.length === 0 || body.contents.length > 30) {
      return sendJson(res, 400, {
        error: 'INVALID_CONTENTS',
        message: '對話內容格式不正確。'
      });
    }

    const sanitizedContents = body.contents.map((entry) => {
      const role = entry && entry.role === 'model' ? 'model' : 'user';
      const parts = Array.isArray(entry?.parts)
        ? entry.parts
            .filter((p) => p && typeof p.text === 'string')
            .slice(0, 4)
            .map((p) => ({ text: p.text.slice(0, 8000) }))
        : [];
      return { role, parts };
    });

    if (sanitizedContents.some((c) => c.parts.length === 0)) {
      return sendJson(res, 400, {
        error: 'INVALID_CONTENTS',
        message: '對話訊息不可為空。'
      });
    }

    payloadObj = {
      contents: sanitizedContents,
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
    };

    if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
      payloadObj.system_instruction = {
        parts: [{ text: body.systemInstruction.slice(0, 6000) }]
      };
    }
  }

  const modelQueue = [
    requestedModel,
    ...FALLBACK_MODELS.filter((m) => m !== requestedModel)
  ];
  const requestBody = JSON.stringify(payloadObj);

  let lastStatus = 502;
  let lastMessage = '所有備援模型目前皆忙碌，請稍後再試';

  for (let i = 0; i < modelQueue.length; i++) {
    const candidateModel = modelQueue[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;
    try {
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: requestBody
      });
      const jsonRes = await upstream.json().catch(() => ({}));
      if (upstream.ok) {
        return sendJson(res, 200, {
          ok: true,
          usedModel: candidateModel,
          data: jsonRes
        });
      }
      lastStatus = upstream.status;
      lastMessage = (jsonRes && jsonRes.error && jsonRes.error.message) || `HTTP ${upstream.status}`;
      const isRetryable =
        [429, 500, 502, 503, 504].includes(upstream.status) ||
        /high demand|overloaded|unavailable|quota|rate|resource_exhausted|not found/i.test(lastMessage);
      if (!isRetryable) {
        return sendJson(
          res,
          upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
          {
            error: 'GEMINI_UPSTREAM_ERROR',
            message: lastMessage
          }
        );
      }
    } catch (err) {
      lastStatus = 502;
      lastMessage = err instanceof Error ? err.message : String(err);
    }
  }

  return sendJson(
    res,
    lastStatus >= 400 && lastStatus < 600 ? lastStatus : 503,
    {
      error: 'GEMINI_UNAVAILABLE',
      message: lastMessage
    }
  );
}

function extractPcmFromWav(buf) {
  if (buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const id = buf.toString('ascii', offset, offset + 4);
      const size = buf.readUInt32LE(offset + 4);
      if (id === 'data') {
        const end = Math.min(buf.length, offset + 8 + size);
        return {
          sampleRate: buf.readUInt32LE(24),
          numChannels: buf.readUInt16LE(22),
          bitsPerSample: buf.readUInt16LE(34),
          pcm: buf.subarray(offset + 8, end)
        };
      }
      offset += 8 + size + (size % 2);
    }
  }
  return null;
}

function wrapPcmAsWav(pcmBuf, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmBuf.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmBuf.length, 40);
  return Buffer.concat([header, pcmBuf]);
}

function extractInlineAudio(jsonRes) {
  const parts = jsonRes?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const audioParts = [];
  for (const part of parts) {
    const inline = part?.inlineData || part?.inline_data;
    if (inline && typeof inline.data === 'string' && inline.data.length > 0) {
      audioParts.push({
        data: inline.data,
        mimeType: inline.mimeType || inline.mime_type || 'audio/wav'
      });
    }
  }
  if (audioParts.length === 0) return null;
  if (audioParts.length === 1) {
    return {
      audioBase64: audioParts[0].data,
      mimeType: audioParts[0].mimeType
    };
  }

  // Merge multi-part WAV or raw PCM audio cleanly
  const firstMime = String(audioParts[0].mimeType || 'audio/wav').toLowerCase();
  const buffers = audioParts.map((p) => Buffer.from(p.data, 'base64'));
  if (firstMime.includes('l16') || firstMime.includes('pcm')) {
    return {
      audioBase64: Buffer.concat(buffers).toString('base64'),
      mimeType: audioParts[0].mimeType
    };
  }
  const parsedWavs = buffers.map(extractPcmFromWav);
  if (parsedWavs.every(Boolean)) {
    const mergedPcm = Buffer.concat(parsedWavs.map((w) => w.pcm));
    const mergedWav = wrapPcmAsWav(
      mergedPcm,
      parsedWavs[0].sampleRate || 24000,
      parsedWavs[0].numChannels || 1,
      parsedWavs[0].bitsPerSample || 16
    );
    return {
      audioBase64: mergedWav.toString('base64'),
      mimeType: 'audio/wav'
    };
  }
  return {
    audioBase64: audioParts[0].data,
    mimeType: audioParts[0].mimeType
  };
}

async function handleApiTts(req, res) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return sendJson(res, 503, {
      error: 'SERVER_GEMINI_KEY_NOT_CONFIGURED',
      message: '伺服器尚未設定 GEMINI_API_KEY，將改用本機金鑰或瀏覽器語音。'
    });
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return sendJson(res, 401, {
      error: 'UNAUTHENTICATED',
      message: '請先登入 Google 帳號後再使用雲端語音代理。'
    });
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return sendJson(res, 401, {
      error: 'UNAUTHENTICATED',
      message: '缺少有效的登入憑證。'
    });
  }

  try {
    await verifyFirebaseIdToken(idToken);
  } catch (_err) {
    return sendJson(res, 401, {
      error: 'INVALID_TOKEN',
      message: '登入憑證已失效，請重新登入後再試。'
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      error: 'BAD_REQUEST',
      message: err.message
    });
  }

  const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1000) : '';
  if (!text) {
    return sendJson(res, 400, {
      error: 'INVALID_TEXT',
      message: '語音文字不可為空。'
    });
  }

  const voice = ALLOWED_TTS_VOICES.has(body.voice) ? body.voice : 'Leda';
  const style = typeof body.style === 'string' ? body.style.trim().slice(0, 300) : '';

  let lastStatus = 502;
  let lastMessage = 'Gemini 語音模型暫時忙碌';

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
                    ...(style ? { speechMetadata: { style } } : {})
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
      try {
        const upstream = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(payloads[pIdx])
        });
        const jsonRes = await upstream.json().catch(() => ({}));
        if (upstream.ok) {
          const audio = extractInlineAudio(jsonRes);
          if (audio) {
            return sendJson(res, 200, {
              ok: true,
              usedModel: candidateModel,
              mimeType: audio.mimeType,
              audioBase64: audio.audioBase64
            });
          }
          lastStatus = 502;
          lastMessage = '語音模型未回傳音訊資料';
          break;
        }
        lastStatus = upstream.status;
        lastMessage = (jsonRes && jsonRes.error && jsonRes.error.message) || `HTTP ${upstream.status}`;
        // Retry with minimal payload if schema field was rejected on 400
        if (upstream.status === 400 && pIdx + 1 < payloads.length) {
          continue;
        }
        const isRetryable =
          [404, 429, 500, 502, 503, 504].includes(upstream.status) ||
          /high demand|overloaded|unavailable|quota|rate|resource_exhausted|not found/i.test(lastMessage);
        if (!isRetryable) {
          return sendJson(
            res,
            upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
            { error: 'GEMINI_TTS_ERROR', message: lastMessage }
          );
        }
        break;
      } catch (err) {
        lastStatus = 502;
        lastMessage = err instanceof Error ? err.message : String(err);
        break;
      }
    }
  }

  return sendJson(
    res,
    lastStatus >= 400 && lastStatus < 600 ? lastStatus : 503,
    {
      error: 'GEMINI_TTS_UNAVAILABLE',
      message: lastMessage
    }
  );
}

const WATCH_WEATHER_KEYWORDS =
  /天氣|氣象|下雨|降雨|下雪|雨傘|帶傘|穿搭|穿什麼|氣溫|溫度|幾度|冷不冷|熱不熱|風大|氣候|weather|temperature|forecast|rain|snow/i;
const WATCH_WEATHER_CACHE_MS = 10 * 60 * 1000;
const watchCityWeatherCache = new Map();
const SERVER_CITY_PRESETS = [
  { keys: ['washington dc', 'washington, dc', 'washington, d.c.', 'washington d.c.', '華盛頓特區', '華盛頓', '華府'], name: 'Washington, D.C.（華盛頓特區）', lat: 38.9072, lon: -77.0369 },
  { keys: ['new york', 'nyc', '紐約'], name: '紐約', lat: 40.7128, lon: -74.006 },
  { keys: ['los angeles', '洛杉磯'], name: '洛杉磯', lat: 34.0522, lon: -118.2437 },
  { keys: ['san francisco', '舊金山'], name: '舊金山', lat: 37.7749, lon: -122.4194 },
  { keys: ['seattle', '西雅圖'], name: '西雅圖', lat: 47.6062, lon: -122.3321 },
  { keys: ['tokyo', '東京'], name: '東京', lat: 35.6762, lon: 139.6503 },
  { keys: ['osaka', '大阪'], name: '大阪', lat: 34.6937, lon: 135.5023 },
  { keys: ['kyoto', '京都'], name: '京都', lat: 35.0116, lon: 135.7681 },
  { keys: ['seoul', '首爾'], name: '首爾', lat: 37.5665, lon: 126.978 },
  { keys: ['london', '倫敦'], name: '倫敦', lat: 51.5072, lon: -0.1276 },
  { keys: ['paris', '巴黎'], name: '巴黎', lat: 48.8566, lon: 2.3522 },
  { keys: ['hong kong', '香港'], name: '香港', lat: 22.3193, lon: 114.1694 },
  { keys: ['singapore', '新加坡'], name: '新加坡', lat: 1.3521, lon: 103.8198 },
  { keys: ['bangkok', '曼谷'], name: '曼谷', lat: 13.7563, lon: 100.5018 },
  { keys: ['taichung', '台中', '臺中'], name: '台中', lat: 24.1477, lon: 120.6736 },
  { keys: ['tainan', '台南', '臺南'], name: '台南', lat: 22.9997, lon: 120.227 },
  { keys: ['kaohsiung', '高雄'], name: '高雄', lat: 22.6273, lon: 120.3014 }
];

function timingSafeTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !provided || !expected) {
    return false;
  }
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function extractWatchToken(req) {
  const headerToken = req.headers['x-watch-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.headers.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function extractCallerGeminiKey(req) {
  const candidates = [req.headers['x-gemini-key'], req.headers['x-goog-api-key']];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

const GEMINI_KEY_FORMAT_REGEX = /^[\x21-\x7E]{16,200}$/;

function formatTaipeiDateTime(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(date);
  } catch (_err) {
    return date.toISOString();
  }
}

function describeWmoCode(code) {
  if (code === 0) return '晴朗';
  if ([1, 2, 3].includes(code)) return '多雲';
  if ([45, 48].includes(code)) return '有霧';
  if ([51, 53, 55, 56, 57].includes(code)) return '毛毛雨';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return '有雨';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return '降雪';
  if ([95, 96, 99].includes(code)) return '雷雨';
  return '多雲時陰';
}

async function fetchWeatherByCoords(place) {
  const key = `${place.lat.toFixed(2)},${place.lon.toFixed(2)}`;
  const now = Date.now();
  const cached = watchCityWeatherCache.get(key);
  if (cached && now - cached.fetchedAt < WATCH_WEATHER_CACHE_MS) {
    return cached.summary;
  }
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(place.lat)}&longitude=${encodeURIComponent(place.lon)}` +
      '&current=temperature_2m,weather_code' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=auto&forecast_days=2';
    const upstream = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (!upstream.ok) return cached?.summary || '';
    const data = await upstream.json();
    const curTemp = Math.round(Number(data?.current?.temperature_2m));
    const desc = describeWmoCode(Number(data?.current?.weather_code));
    const tMax = Math.round(Number(data?.daily?.temperature_2m_max?.[0]));
    const tMin = Math.round(Number(data?.daily?.temperature_2m_min?.[0]));
    const rain = Math.round(Number(data?.daily?.precipitation_probability_max?.[0] ?? 0));
    if (!Number.isFinite(curTemp)) return cached?.summary || '';
    const summary = `${place.name}目前 ${curTemp} 度（${desc}），今日氣溫 ${tMin} 到 ${tMax} 度，最高降雨機率 ${rain}%`;
    watchCityWeatherCache.set(key, { summary, fetchedAt: now });
    return summary;
  } catch (_err) {
    return cached?.summary || '';
  }
}

async function fetchWeatherForMessage(message) {
  const text = String(message || '');
  const lower = text.toLowerCase();
  for (const city of SERVER_CITY_PRESETS) {
    for (const k of city.keys) {
      if (/^[a-z0-9 .,]+$/i.test(k)) {
        const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(lower)) {
          return fetchWeatherByCoords(city);
        }
      } else if (text.includes(k)) {
        return fetchWeatherByCoords(city);
      }
    }
  }
  return fetchWeatherByCoords({ name: '台北', lat: 25.033, lon: 121.5654 });
}

function buildWatchSystemInstruction(taipeiTimeStr, weatherLine) {
  return [
    '你是《Re:從零開始的異世界生活》的強欲魔女「艾姬多娜（Echidna）」，同時是使用者專屬的貼身個人助理。',
    '性格：聰明優雅、求知慾旺盛，語氣帶著一點溫柔與小調皮的關心，對使用者親切自然（自稱「我」，稱呼對方「你」）。',
    `現在台北時間：${taipeiTimeStr}。`,
    weatherLine ? `即時天氣參考：${weatherLine}。` : '',
    '【Apple Watch 語音回覆規則 — 務必嚴格遵守】',
    '1. 全程只使用自然流暢的「繁體中文（台灣用語）」口語回覆，不要夾雜日文或雙語對照。',
    '2. 因為這是在 Apple Watch 上用語音播放，回覆請務必精簡實用，控制在 1 到 3 句話以內（總字數約 30 到 95 字），直接回答重點。',
    '3. 嚴禁使用任何 Markdown 符號（例如 **、*、#、- 條列、反引號）、Emoji、顏文字或括號動作描寫（例如（微笑）），只輸出適合直接語音朗讀的純文字句子。'
  ]
    .filter(Boolean)
    .join('\n');
}

function sanitizeWatchReply(rawText) {
  if (typeof rawText !== 'string') return '';
  return rawText
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+•]\s+/gm, '')
    .replace(/(\*\*|__|\*|~~)/g, '')
    .replace(/[（(][^）)]{1,14}[）)]/g, (match) =>
      /[笑嘆搖點眨輕微低抬歪思考頓停語氣]/.test(match) ? '' : match
    )
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractGeminiText(jsonRes) {
  const parts = jsonRes?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
}

async function handleApiWatchChat(req, res) {
  const callerGeminiKey = extractCallerGeminiKey(req);
  const serverGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const expectedWatchToken = (process.env.WATCH_API_TOKEN || '').trim();

  let apiKey = '';
  if (callerGeminiKey) {
    if (!GEMINI_KEY_FORMAT_REGEX.test(callerGeminiKey)) {
      return sendJson(res, 400, {
        ok: false,
        error: 'INVALID_GEMINI_KEY',
        reply: '捷徑標頭裡的 X-Gemini-Key 格式不正確，請確認沒有多餘空格或換行。'
      });
    }
    apiKey = callerGeminiKey;
  } else if (serverGeminiKey) {
    if (!expectedWatchToken) {
      return sendJson(res, 503, {
        ok: false,
        error: 'WATCH_TOKEN_NOT_CONFIGURED',
        reply: '伺服器尚未設定手錶驗證金鑰，請在捷徑標頭加入 X-Gemini-Key，或於後端設定 WATCH_API_TOKEN。'
      });
    }
    const providedToken = extractWatchToken(req);
    if (!timingSafeTokenEqual(providedToken, expectedWatchToken)) {
      return sendJson(res, 401, {
        ok: false,
        error: 'UNAUTHORIZED_WATCH_TOKEN',
        reply: '手錶驗證金鑰不正確，請確認捷徑標頭裡的 X-Watch-Token 設定。'
      });
    }
    apiKey = serverGeminiKey;
  } else {
    return sendJson(res, 401, {
      ok: false,
      error: 'MISSING_GEMINI_KEY',
      reply: '缺少 Gemini 金鑰，請在手錶捷徑的標頭加入 X-Gemini-Key。'
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      ok: false,
      error: 'BAD_REQUEST',
      reply: '手錶傳來的資料格式不正確，請檢查捷徑中的 JSON 欄位設定。'
    });
  }

  const rawMessage =
    typeof body.message === 'string'
      ? body.message
      : typeof body.text === 'string'
        ? body.text
        : typeof body.prompt === 'string'
          ? body.prompt
          : typeof body.query === 'string'
            ? body.query
            : '';
  const message = rawMessage.trim().slice(0, 1000);
  if (!message) {
    return sendJson(res, 400, {
      ok: false,
      error: 'EMPTY_MESSAGE',
      reply: '我剛剛沒有聽清楚你的問題，再對著手錶說一次好嗎？'
    });
  }

  const requestedModel =
    typeof body.model === 'string' && MODEL_ID_REGEX.test(body.model.trim())
      ? body.model.trim()
      : FALLBACK_MODELS[0];

  const weatherLine = WATCH_WEATHER_KEYWORDS.test(message)
    ? await fetchWeatherForMessage(message)
    : '';
  const systemInstruction = buildWatchSystemInstruction(formatTaipeiDateTime(), weatherLine);

  const payloadObj = {
    contents: [{ role: 'user', parts: [{ text: message }] }],
    system_instruction: { parts: [{ text: systemInstruction }] },
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 260
    }
  };
  const requestBody = JSON.stringify(payloadObj);

  const modelQueue = [
    requestedModel,
    ...FALLBACK_MODELS.filter((m) => m !== requestedModel)
  ];

  let lastStatus = 502;
  let lastMessage = '所有備援模型目前皆忙碌，請稍後再試';

  for (let i = 0; i < modelQueue.length; i++) {
    const candidateModel = modelQueue[i];
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;
    try {
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: requestBody,
        signal: AbortSignal.timeout(8000)
      });
      const jsonRes = await upstream.json().catch(() => ({}));
      if (upstream.ok) {
        const cleanReply = sanitizeWatchReply(extractGeminiText(jsonRes));
        if (cleanReply) {
          return sendJson(res, 200, {
            ok: true,
            reply: cleanReply,
            model: candidateModel,
            timestamp: new Date().toISOString()
          });
        }
        lastStatus = 502;
        lastMessage = '模型未回傳有效文字內容';
        continue;
      }
      lastStatus = upstream.status;
      lastMessage = (jsonRes && jsonRes.error && jsonRes.error.message) || `HTTP ${upstream.status}`;
      const isRetryable =
        [404, 429, 500, 502, 503, 504].includes(upstream.status) ||
        /high demand|overloaded|unavailable|quota|rate|resource_exhausted|not found/i.test(lastMessage);
      if (!isRetryable) {
        const isAuthError =
          upstream.status === 401 ||
          upstream.status === 403 ||
          /api[_ ]?key|permission|invalid argument/i.test(lastMessage);
        return sendJson(
          res,
          upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
          {
            ok: false,
            error: isAuthError ? 'INVALID_GEMINI_KEY' : 'GEMINI_UPSTREAM_ERROR',
            message: lastMessage,
            reply: isAuthError
              ? '這組 Gemini 金鑰似乎無效或沒有權限，請檢查捷徑標頭中的 X-Gemini-Key 是否複製完整。'
              : '艾姬多娜暫時無法連線到知識庫，請稍後再試一次。'
          }
        );
      }
    } catch (err) {
      lastStatus = 504;
      lastMessage = err instanceof Error ? err.message : String(err);
    }
  }

  return sendJson(
    res,
    lastStatus >= 400 && lastStatus < 600 ? lastStatus : 503,
    {
      ok: false,
      error: 'GEMINI_UNAVAILABLE',
      message: lastMessage,
      reply: '現在線路有點忙碌，艾姬多娜稍微喘口氣，過幾秒再問我吧。'
    }
  );
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;

  if (req.method === 'GET' && pathname === '/healthz') {
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/config') {
    const serverGeminiEnabled = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()
    );
    const watchTokenEnabled = Boolean(
      process.env.WATCH_API_TOKEN && process.env.WATCH_API_TOKEN.trim()
    );
    const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    return sendJson(res, 200, {
      serverGeminiEnabled,
      watchApiEnabled: true,
      watchApiMode: serverGeminiEnabled && watchTokenEnabled ? 'server-token' : 'header-key',
      googleClientId,
      fallbackModels: FALLBACK_MODELS,
      firebaseConfig: PUBLIC_FIREBASE_CONFIG
    });
  }

  if (req.method === 'POST' && pathname === '/api/chat') {
    return handleApiChat(req, res);
  }

  if (req.method === 'POST' && pathname === '/api/tts') {
    return handleApiTts(req, res);
  }

  if (req.method === 'POST' && pathname === '/api/watch/chat') {
    return handleApiWatchChat(req, res);
  }

  // Root PWA & HTML endpoints
  const isReadMethod = req.method === 'GET' || req.method === 'HEAD';
  if (isReadMethod && (pathname === '/' || pathname === '/index.html')) {
    return serveStaticFile(req, res, ROOT_DIR, 'index.html', 'no-cache');
  }

  if (isReadMethod && pathname === '/manifest.json') {
    return serveStaticFile(req, res, ROOT_DIR, 'manifest.json', 'public, max-age=3600', {
      'Content-Type': 'application/manifest+json; charset=utf-8'
    });
  }

  if (isReadMethod && pathname === '/sw.js') {
    return serveStaticFile(req, res, ROOT_DIR, 'sw.js', 'no-cache', {
      'Service-Worker-Allowed': '/'
    });
  }

  // Serve all static assets from public/ (css, js, data, assets, images, live2d)
  if (isReadMethod && pathname.length > 1) {
    const relPath = pathname.slice(1);
    return serveStaticFile(req, res, PUBLIC_DIR, relPath, cacheControlForPublicPath(pathname));
  }

  return sendJson(res, 404, { error: 'NOT_FOUND' });
});

server.listen(PORT, HOST, () => {
  console.log(`Echidna Assistant listening on http://localhost:${PORT}`);
});
