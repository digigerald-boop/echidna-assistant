// =========================================================
// Echidna Assistant — Google Calendar Read-Only Module
// Aggregates primary + all active secondary/shared calendars
// =========================================================
(function () {
  'use strict';

  const TAIPEI_TZ = 'Asia/Taipei';
  const WEEKDAYS_ZH = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
  const CALENDAR_LIST_API = 'https://www.googleapis.com/calendar/v3/users/me/calendarList?showHidden=false&maxResults=50';
  const MAX_CALENDARS_TO_SYNC = 15;
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

  const GOOGLE_G_SVG = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style="display:block;width:18px;height:18px;" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
    </svg>
  `;

  let state = {
    status: 'idle', // 'idle' | 'loading' | 'ready' | 'needs_auth' | 'error'
    todayEvents: [],
    upcomingEvents: [],
    syncedCalendars: [],
    lastSyncedAt: 0,
    errorMessage: ''
  };

  let onChangeCallback = null;

  function emitChange() {
    if (typeof onChangeCallback === 'function') {
      try {
        onChangeCallback(getState());
      } catch (err) {
        console.error('EchidnaCalendar onChange error:', err);
      }
    }
  }

  function getTaipeiDateKey(dateObj = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TAIPEI_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(dateObj);
    const map = {};
    parts.forEach((p) => {
      map[p.type] = p.value;
    });
    return `${map.year}-${map.month}-${map.day}`;
  }

  function addDaysToDateKey(dateKey, days) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  function formatDateKeyHeader(dateKey, todayKey) {
    if (dateKey === todayKey) return '今天';
    const tomorrowKey = addDaysToDateKey(todayKey, 1);
    const [y, m, d] = dateKey.split('-').map(Number);
    const weekday = WEEKDAYS_ZH[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    const prefix = dateKey === tomorrowKey ? '明天・' : '';
    return `${prefix}${m}月${d}日（${weekday}）`;
  }

  function formatTimeHHMM(isoStr) {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: TAIPEI_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(dt);
  }

  function sanitizeColor(color) {
    return typeof color === 'string' && HEX_COLOR_RE.test(color.trim())
      ? color.trim()
      : '#243b53';
  }

  function normalizeEvent(raw, todayKey, calendarMeta) {
    const isAllDay = Boolean(raw?.start?.date && !raw?.start?.dateTime);
    const summary = String(raw?.summary || '').trim() || '（無標題行程）';
    const location = String(raw?.location || '').trim();
    const htmlLink = typeof raw?.htmlLink === 'string' && raw.htmlLink.startsWith('https://')
      ? raw.htmlLink
      : '';

    let startDateKey = todayKey;
    let endDateKeyInclusive = todayKey;
    let timeLabel = '全天';
    let startTimestamp = 0;

    if (isAllDay) {
      startDateKey = String(raw.start.date).slice(0, 10);
      // Google Calendar all-day end.date is exclusive
      const rawEnd = String(raw?.end?.date || startDateKey).slice(0, 10);
      endDateKeyInclusive = rawEnd > startDateKey ? addDaysToDateKey(rawEnd, -1) : startDateKey;
      timeLabel = '全天';
      startTimestamp = Date.parse(`${startDateKey}T00:00:00+08:00`) || 0;
    } else if (raw?.start?.dateTime) {
      const startDt = new Date(raw.start.dateTime);
      startDateKey = getTaipeiDateKey(startDt);
      startTimestamp = startDt.getTime() || 0;
      const startTime = formatTimeHHMM(raw.start.dateTime);
      const endTime = raw?.end?.dateTime ? formatTimeHHMM(raw.end.dateTime) : '';
      endDateKeyInclusive = raw?.end?.dateTime
        ? getTaipeiDateKey(new Date(raw.end.dateTime))
        : startDateKey;
      timeLabel = endTime && endTime !== startTime ? `${startTime}–${endTime}` : startTime || '全天';
    }

    const overlapsToday = startDateKey <= todayKey && endDateKeyInclusive >= todayKey;
    const displayDateKey = overlapsToday ? todayKey : startDateKey;
    const rawStartKey = String(raw?.start?.dateTime || raw?.start?.date || startDateKey);

    return {
      id: String(raw?.id || '') || `${startDateKey}-${summary}`,
      dedupKey: raw?.iCalUID
        ? `${raw.iCalUID}::${rawStartKey}`
        : `${calendarMeta.id}::${raw?.id || summary}::${rawStartKey}`,
      summary,
      location,
      htmlLink,
      isAllDay,
      timeLabel,
      startDateKey,
      endDateKeyInclusive,
      displayDateKey,
      overlapsToday,
      startTimestamp,
      calendarId: calendarMeta.id,
      calendarName: calendarMeta.name,
      calendarColor: calendarMeta.color,
      isPrimaryCalendar: calendarMeta.primary
    };
  }

  function compareEvents(a, b) {
    if (a.startDateKey !== b.startDateKey) {
      return a.startDateKey < b.startDateKey ? -1 : 1;
    }
    if (a.isAllDay !== b.isAllDay) {
      return a.isAllDay ? -1 : 1;
    }
    if (a.startTimestamp !== b.startTimestamp) {
      return a.startTimestamp - b.startTimestamp;
    }
    return a.summary.localeCompare(b.summary, 'zh-Hant');
  }

  function formatSyncClock(ts) {
    if (!ts) return '';
    return new Intl.DateTimeFormat('zh-TW', {
      timeZone: TAIPEI_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(ts));
  }

  async function fetchActiveCalendars(cloud) {
    try {
      const listData = await cloud.fetchCalendarApi(CALENDAR_LIST_API);
      const rawItems = Array.isArray(listData?.items) ? listData.items : [];
      const active = rawItems
        .filter((cal) => {
          if (!cal || !cal.id || cal.deleted || cal.hidden) return false;
          // Include primary, any checked/selected calendar, and any user-owned/writable calendar
          return (
            Boolean(cal.primary) ||
            cal.selected === true ||
            cal.accessRole === 'owner' ||
            cal.accessRole === 'writer'
          );
        })
        .sort((a, b) => {
          if (Boolean(a.primary) !== Boolean(b.primary)) return a.primary ? -1 : 1;
          if ((a.selected === true) !== (b.selected === true)) return a.selected ? -1 : 1;
          return String(a.summaryOverride || a.summary || '').localeCompare(
            String(b.summaryOverride || b.summary || ''),
            'zh-Hant'
          );
        })
        .slice(0, MAX_CALENDARS_TO_SYNC)
        .map((cal) => ({
          id: cal.id,
          name: String(cal.summaryOverride || cal.summary || '主行事曆').trim(),
          color: sanitizeColor(cal.backgroundColor),
          primary: Boolean(cal.primary)
        }));

      if (active.length > 0) return active;
    } catch (err) {
      // Bubble up authentication/permission errors immediately
      if (err?.code === 'NEEDS_AUTH' || err?.code === 'TOKEN_EXPIRED' || err?.code === 'FORBIDDEN') {
        throw err;
      }
      console.warn('calendarList fallback to primary:', err?.message || err);
    }

    return [{ id: 'primary', name: '主行事曆', color: '#243b53', primary: true }];
  }

  async function refresh(options = {}) {
    const cloud = window.EchidnaCloud;
    if (!cloud || !cloud.getCurrentUser()) {
      state = {
        status: 'idle',
        todayEvents: [],
        upcomingEvents: [],
        syncedCalendars: [],
        lastSyncedAt: 0,
        errorMessage: ''
      };
      emitChange();
      return { ok: false, reason: 'signed_out' };
    }

    if (!cloud.hasCalendarAccess()) {
      state = {
        status: 'needs_auth',
        todayEvents: [],
        upcomingEvents: [],
        syncedCalendars: [],
        lastSyncedAt: 0,
        errorMessage: ''
      };
      emitChange();
      return { ok: false, reason: 'needs_auth' };
    }

    if (state.status === 'loading' && !options.force) {
      return { ok: false, reason: 'loading' };
    }

    state = { ...state, status: 'loading', errorMessage: '' };
    emitChange();

    const todayKey = getTaipeiDateKey();
    const endKey = addDaysToDateKey(todayKey, 7);
    const params = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      timeMin: `${todayKey}T00:00:00+08:00`,
      timeMax: `${endKey}T23:59:59+08:00`,
      maxResults: '100',
      timeZone: TAIPEI_TZ
    });

    try {
      const calendars = await fetchActiveCalendars(cloud);
      const settled = await Promise.allSettled(
        calendars.map(async (cal) => {
          const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${params.toString()}`;
          const data = await cloud.fetchCalendarApi(url);
          const items = Array.isArray(data?.items) ? data.items : [];
          return { cal, items };
        })
      );

      // If token expired during parallel calls, surface the auth error cleanly
      const authError = settled.find(
        (r) =>
          r.status === 'rejected' &&
          (r.reason?.code === 'NEEDS_AUTH' || r.reason?.code === 'TOKEN_EXPIRED')
      );
      if (authError) {
        throw authError.reason;
      }

      const succeeded = settled.filter((r) => r.status === 'fulfilled');
      if (succeeded.length === 0 && settled.length > 0 && settled[0].status === 'rejected') {
        throw settled[0].reason;
      }

      const dedupMap = new Map();
      const syncedCalendars = [];

      succeeded.forEach(({ value }) => {
        const { cal, items } = value;
        syncedCalendars.push(cal);
        items
          .filter((ev) => ev && ev.status !== 'cancelled')
          .forEach((raw) => {
            const norm = normalizeEvent(raw, todayKey, cal);
            const existing = dedupMap.get(norm.dedupKey);
            if (!existing || (norm.isPrimaryCalendar && !existing.isPrimaryCalendar)) {
              dedupMap.set(norm.dedupKey, norm);
            }
          });
      });

      const allEvents = Array.from(dedupMap.values()).sort(compareEvents);
      const todayEvents = allEvents.filter((ev) => ev.overlapsToday);
      const upcomingEvents = allEvents.filter(
        (ev) => !ev.overlapsToday && ev.startDateKey > todayKey && ev.startDateKey <= endKey
      );

      state = {
        status: 'ready',
        todayEvents,
        upcomingEvents,
        syncedCalendars,
        lastSyncedAt: Date.now(),
        errorMessage: ''
      };
      emitChange();
      return {
        ok: true,
        todayCount: todayEvents.length,
        upcomingCount: upcomingEvents.length,
        calendarCount: syncedCalendars.length
      };
    } catch (err) {
      const code = err?.code || '';
      const msg = err instanceof Error ? err.message : String(err);
      const needsReauth = code === 'NEEDS_AUTH' || code === 'TOKEN_EXPIRED' || code === 'FORBIDDEN';
      state = {
        status: needsReauth ? 'needs_auth' : 'error',
        todayEvents: [],
        upcomingEvents: [],
        syncedCalendars: [],
        lastSyncedAt: 0,
        errorMessage: msg
      };
      emitChange();
      return { ok: false, code, message: msg };
    }
  }

  async function authorizeAndRefresh() {
    const cloud = window.EchidnaCloud;
    if (!cloud) {
      return { ok: false, message: '雲端模組載入中，請稍候再試' };
    }
    state = { ...state, status: 'loading', errorMessage: '' };
    emitChange();

    const authRes = await cloud.authorizeCalendar();
    if (!authRes || !authRes.ok) {
      state = {
        status: 'needs_auth',
        todayEvents: [],
        upcomingEvents: [],
        syncedCalendars: [],
        lastSyncedAt: 0,
        errorMessage: authRes?.message || 'Google 行事曆授權未完成，請再試一次。'
      };
      emitChange();
      return authRes || { ok: false };
    }

    return refresh({ force: true });
  }

  function reset() {
    state = {
      status: 'idle',
      todayEvents: [],
      upcomingEvents: [],
      syncedCalendars: [],
      lastSyncedAt: 0,
      errorMessage: ''
    };
    emitChange();
  }

  function getState() {
    return { ...state };
  }

  function getTodayCount() {
    return state.status === 'ready' ? state.todayEvents.length : 0;
  }

  function getTodaySummaryForPrompt() {
    const cloud = window.EchidnaCloud;
    const user = cloud ? cloud.getCurrentUser() : null;
    if (!user) {
      return '使用者目前尚未登入 Google 帳號，無法讀取 Google 行事曆（若對方問今天行程，可溫柔提醒先點擊上方「登入」或左側「行事曆」）。';
    }
    if (state.status !== 'ready') {
      return '使用者已登入 Google，但本次瀏覽尚未授權或載入 Google 行事曆（若對方問今天行程，請提醒他點開左側「行事曆」面板按「重新授權 Google 行事曆」即可查看）。';
    }

    const lines = [];
    if (state.todayEvents.length === 0) {
      lines.push('今日行程：目前沒有排定行程。');
    } else {
      const todayItems = state.todayEvents.slice(0, 12).map((ev) => {
        const loc = ev.location ? `（地點：${ev.location}）` : '';
        const calTag = !ev.isPrimaryCalendar && ev.calendarName ? `[${ev.calendarName}] ` : '';
        return `${calTag}${ev.timeLabel} ${ev.summary}${loc}`;
      });
      lines.push(`今日行程（共 ${state.todayEvents.length} 項）：${todayItems.join('；')}`);
    }

    if (state.upcomingEvents.length > 0) {
      const todayKey = getTaipeiDateKey();
      const nextPreview = state.upcomingEvents.slice(0, 8).map((ev) => {
        const dayLabel = formatDateKeyHeader(ev.startDateKey, todayKey);
        const calTag = !ev.isPrimaryCalendar && ev.calendarName ? `[${ev.calendarName}] ` : '';
        return `${dayLabel} ${calTag}${ev.timeLabel} ${ev.summary}`;
      });
      lines.push(`未來 7 天重點行程：${nextPreview.join('；')}`);
    }

    return lines.join('\n');
  }

  function renderGoogleAuthButton(id, label) {
    return `
      <button id="${id}" type="button" class="gsi-material-button">
        <div class="gsi-material-button-content-wrapper">
          <div class="gsi-material-button-icon">${GOOGLE_G_SVG}</div>
          <span class="gsi-material-button-contents">${label}</span>
        </div>
      </button>
    `;
  }

  function renderEventCard(ev, escapeHtml) {
    const calBadgeHtml =
      !ev.isPrimaryCalendar && ev.calendarName
        ? `<div class="mt-1 inline-flex items-center gap-1 text-[10px] text-slate-500">
             <span class="w-2 h-2 rounded-full shrink-0" style="background-color:${escapeHtml(ev.calendarColor)}"></span>
             <span class="truncate max-w-[160px]">${escapeHtml(ev.calendarName)}</span>
           </div>`
        : '';
    const locationHtml = ev.location
      ? `<div class="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
           <i data-lucide="map-pin" class="w-3 h-3 shrink-0 text-slate-400"></i>
           <span class="truncate">${escapeHtml(ev.location)}</span>
         </div>`
      : '';
    const linkHtml = ev.htmlLink
      ? `<a href="${escapeHtml(ev.htmlLink)}" target="_blank" rel="noopener noreferrer" aria-label="在 Google 行事曆開啟" class="text-slate-400 hover:text-[#243b53] p-1 shrink-0 transition">
           <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
         </a>`
      : '';

    return `
      <div class="rounded-xl bg-white/95 border border-slate-200/80 px-3 py-2.5 shadow-sm flex items-start gap-2.5">
        <span class="mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 tabular-nums ${
          ev.isAllDay ? 'bg-emerald-100 text-emerald-800' : 'bg-[#243b53]/10 text-[#243b53]'
        }">${escapeHtml(ev.timeLabel)}</span>
        <div class="flex-1 min-w-0">
          <div class="text-xs font-semibold text-slate-800 leading-snug break-words">${escapeHtml(ev.summary)}</div>
          ${locationHtml}
          ${calBadgeHtml}
        </div>
        ${linkHtml}
      </div>
    `;
  }

  function renderPanelHtml(currentUser, escapeHtml) {
    if (!currentUser) {
      return `
        <div class="rounded-xl bg-white/95 border border-slate-200/80 p-4 space-y-3 shadow-sm">
          <div class="flex items-center gap-2 text-xs font-bold text-[#243b53]">
            <i data-lucide="calendar-days" class="w-4 h-4"></i>
            <span>串接 Google 行事曆（唯讀）</span>
          </div>
          <p class="text-[11.5px] text-slate-600 leading-relaxed">
            登入 Google 帳號並授予唯讀權限後，艾姬多娜會顯示你的「今日行程」與「未來 7 天行程」，也可以直接在下方問她「我今天有什麼行程」。
          </p>
          ${renderGoogleAuthButton('calendarSignInBtn', '使用 Google 登入並讀取行事曆')}
        </div>
      `;
    }

    if (state.status === 'loading') {
      return `
        <div class="rounded-xl bg-white/95 border border-slate-200/80 p-5 text-center space-y-2 shadow-sm">
          <div class="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#243b53]/10 text-[#243b53]">
            <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i>
          </div>
          <div class="text-xs font-semibold text-slate-700">正在同步 Google 行事曆...</div>
        </div>
      `;
    }

    const alertHtml = state.errorMessage
      ? `<div role="alert" class="rounded-xl bg-rose-50 border border-rose-200 p-3 text-[11.5px] text-rose-800 leading-relaxed flex items-start gap-2">
           <i data-lucide="alert-circle" class="w-4 h-4 shrink-0 mt-0.5 text-rose-600"></i>
           <span>${escapeHtml(state.errorMessage)}</span>
         </div>`
      : '';

    if (state.status === 'needs_auth' || state.status === 'idle') {
      return `
        ${alertHtml}
        <div class="rounded-xl bg-white/95 border border-slate-200/80 p-4 space-y-3 shadow-sm">
          <div class="text-xs font-bold text-[#243b53]">尚未取得本次瀏覽的行事曆讀取權限</div>
          <p class="text-[11.5px] text-slate-600 leading-relaxed">
            基於隱私安全，Google 行事曆權杖僅暫存於記憶體、不會寫入本機儲存空間。點擊下方按鈕即可一鍵授權查看你的今日與未來 7 天行程。
          </p>
          ${renderGoogleAuthButton('calendarAuthBtn', '重新授權 Google 行事曆')}
        </div>
      `;
    }

    if (state.status === 'error') {
      return `
        ${alertHtml}
        <div class="grid grid-cols-2 gap-2">
          <button id="calendarRefreshBtn" type="button" class="rounded-xl bg-[#243b53] hover:bg-[#1b2e42] text-white py-2 text-xs font-semibold flex items-center justify-center gap-1.5 transition">
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>重新嘗試
          </button>
          <button id="calendarAuthBtn" type="button" class="rounded-xl bg-white hover:bg-slate-50 text-[#243b53] border border-slate-300 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 transition">
            <i data-lucide="key-round" class="w-3.5 h-3.5"></i>重新授權
          </button>
        </div>
      `;
    }

    // status === 'ready'
    const todayKey = getTaipeiDateKey();
    const syncTime = formatSyncClock(state.lastSyncedAt);
    const calCount = state.syncedCalendars.length || 1;

    // Group upcoming events by startDateKey
    const groupedUpcoming = new Map();
    state.upcomingEvents.forEach((ev) => {
      if (!groupedUpcoming.has(ev.startDateKey)) {
        groupedUpcoming.set(ev.startDateKey, []);
      }
      groupedUpcoming.get(ev.startDateKey).push(ev);
    });

    const todayHtml = state.todayEvents.length
      ? state.todayEvents.map((ev) => renderEventCard(ev, escapeHtml)).join('')
      : `<div class="rounded-xl bg-white/80 border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-slate-500">
           今天沒有排定行程，適合專心推進看板任務或悠閒喝杯紅茶。
         </div>`;

    let upcomingHtml = '';
    if (groupedUpcoming.size === 0) {
      upcomingHtml = `<div class="rounded-xl bg-white/80 border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-slate-500">
        未來 7 天內暫無其他行程。
      </div>`;
    } else {
      const blocks = [];
      groupedUpcoming.forEach((events, dateKey) => {
        const header = formatDateKeyHeader(dateKey, todayKey);
        blocks.push(`
          <div class="space-y-1.5">
            <div class="text-[11px] font-bold text-slate-600 px-1">${escapeHtml(header)}</div>
            ${events.map((ev) => renderEventCard(ev, escapeHtml)).join('')}
          </div>
        `);
      });
      upcomingHtml = blocks.join('');
    }

    return `
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] text-slate-500 truncate">
          已同步 ${calCount} 個行事曆${syncTime ? `・${escapeHtml(syncTime)}` : ''}
        </span>
        <div class="flex items-center gap-1.5 shrink-0">
          <button id="calendarRefreshBtn" type="button" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#243b53] hover:bg-[#1b2e42] text-white text-[11px] font-semibold transition">
            <i data-lucide="refresh-cw" class="w-3 h-3"></i>重新整理
          </button>
          <button id="calendarAuthBtn" type="button" title="重新授權 Google 行事曆" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-medium transition">
            重新授權
          </button>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">今日行程 (${state.todayEvents.length})</span>
        </div>
        <div class="space-y-2">${todayHtml}</div>
      </div>

      <div class="space-y-2 pt-1">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700">未來 7 天行程 (${state.upcomingEvents.length})</span>
        </div>
        <div class="space-y-2.5">${upcomingHtml}</div>
      </div>
    `;
  }

  window.EchidnaCalendar = {
    init({ onChange } = {}) {
      onChangeCallback = onChange || null;
    },
    refresh,
    authorizeAndRefresh,
    reset,
    getState,
    getTodayCount,
    getTodaySummaryForPrompt,
    renderPanelHtml
  };
})();
