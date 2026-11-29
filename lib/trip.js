// 我的行程（卡片 k05gtbMQ）：把景點排成 1～3 天，存在這台瀏覽器，可以用網址分享，每天一鍵送到 Google 地圖。
// 只算、只組字，不碰畫面。行程只存在瀏覽器（localStorage）和分享網址裡，不送到任何伺服器。
// 景點一律用觀光署的景點編號（AttractionID）存，不用陣列位置或名稱。
// 這是一般的 <script>（不是 module），直接雙擊打開 index.html 也能用；測試用 node:vm 載入。
// 「這天的路線」的地點寫法用 SpotView.placeOf（lib/spot-view.js 要先載入）。
(function (root) {
  const DAYS = 3;
  const MAX_PER_DAY = 10;
  const STORAGE_KEY = 'trip';
  const SHARE_BASE = 'https://weatherway.good-picks.com/';
  const STORAGE_FAIL_TEXT = '這個瀏覽器存不了行程';
  const SHARE_FAIL_TEXT = '這個分享連結打不開';
  const GONE_TEXT = '這個景點已下架';
  // 自訂景點（卡片 NF37Vm6d）只存在加的人的瀏覽器：分享網址只帶編號，朋友那邊找不到時說清楚，不說「已下架」
  const CUSTOM_HIDDEN_TEXT = '分享者自訂的景點，你這邊看不到';
  const missingText = (id) => (/^Custom_/.test(String(id)) ? CUSTOM_HIDDEN_TEXT : GONE_TEXT);
  const MAX_PARAM = 2000; // 分享網址的 trip 參數最長幾個字（3 天各 10 個約 600 字）
  const DAY_MS = 86400 * 1000;

  // 真的有這一天（2026-13-99 這種不算；Date 讀不出來時 toISOString 會丟錯，先看是不是 NaN）
  const isDate = (d) => {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const ms = Date.parse(d + 'T00:00:00Z');
    return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === d;
  };
  const ID_RE = /^[A-Za-z0-9_]+$/;
  const copy = (t) => ({ start: t.start, days: t.days.map((d) => d.slice()) });

  function empty(start) {
    return { start, days: Array.from({ length: DAYS }, () => []) };
  }
  // 這個景點在第幾天（0 起算）；不在行程裡是 -1
  function dayOf(trip, id) {
    return trip.days.findIndex((d) => d.includes(id));
  }
  const count = (trip) => trip.days.reduce((n, d) => n + d.length, 0);
  const isFull = (trip, day) => trip.days[day].length >= MAX_PER_DAY;
  const fullText = (day) => `第 ${day + 1} 天已經有 ${MAX_PER_DAY} 個景點，先移掉一個再加。`;
  // 行程有幾天：最後一個有景點的是第幾天
  function length(trip) {
    for (let i = trip.days.length - 1; i >= 0; i--) if (trip.days[i].length) return i + 1;
    return 0;
  }

  // 下面這幾個都回傳新的行程，不改原本的
  function add(trip, id, day) {
    if (dayOf(trip, id) >= 0) return { trip, error: 'exists' };
    if (isFull(trip, day)) return { trip, error: 'full' };
    const t = copy(trip);
    t.days[day].push(id);
    return { trip: t };
  }
  function remove(trip, id) {
    const t = copy(trip);
    t.days = t.days.map((d) => d.filter((x) => x !== id));
    return t;
  }
  function moveToDay(trip, id, day) {
    const from = dayOf(trip, id);
    if (from < 0 || from === day) return { trip };
    if (isFull(trip, day)) return { trip, error: 'full' };
    const t = remove(trip, id);
    t.days[day].push(id);
    return { trip: t };
  }
  // 同一天裡把第 from 個移到第 to 個
  function reorder(trip, day, from, to) {
    const d = trip.days[day];
    if (!d || from < 0 || to < 0 || from >= d.length || to >= d.length || from === to) return trip;
    const t = copy(trip);
    const [x] = t.days[day].splice(from, 1);
    t.days[day].splice(to, 0, x);
    return t;
  }

  // 第 i 天的日期（第 1 天是出發日）
  function dayDate(start, i) {
    return new Date(Date.parse(start + 'T00:00:00Z') + i * DAY_MS).toISOString().slice(0, 10);
  }
  // 出發日只能選今天、明天、後天
  function startChoices(today) {
    return ['今天', '明天', '後天'].map((label, i) => ({ date: dayDate(today, i), label }));
  }
  // 這個景點在這個日期的天氣顏色；規則跟地圖一樣（顏色是 build 算好的）。
  // 日期超出預報範圍是灰色「還沒有預報」；比預報的第一天還早（存的出發日已經過了）是灰色「這天已經過了」。
  function weather(spot, date, forecastDays) {
    const i = forecastDays.indexOf(date);
    if (i < 0) return { color: 'gray', text: forecastDays.length && date < forecastDays[0] ? '這天已經過了' : '還沒有預報' };
    const day = spot && spot.forecast ? spot.forecast[i] : null;
    // 文字跟地圖資訊框同一套（SpotView.verdict），改一處兩邊一起變
    return { color: day ? day.color || 'gray' : 'gray', text: root.SpotView.verdict(day) };
  }
  // 編號 → 景點；找不到的（停業被拿掉）spot 是 null，畫面標「已下架」
  function resolve(trip, byId) {
    return trip.days.map((d) => d.map((id) => ({ id, spot: byId.get(id) || null })));
  }

  // 讀進來的資料長得對不對（存檔和分享網址都要過這關）
  function valid(t) {
    if (!t || typeof t !== 'object' || !isDate(t.start) || !Array.isArray(t.days) || t.days.length !== DAYS) return false;
    const seen = new Set();
    for (const d of t.days) {
      if (!Array.isArray(d) || d.length > MAX_PER_DAY) return false;
      for (const id of d) {
        if (typeof id !== 'string' || !ID_RE.test(id) || seen.has(id)) return false;
        seen.add(id);
      }
    }
    return true;
  }

  // localStorage：讀寫都包保護。不能用（無痕、存滿、被擋）或資料壞掉都回報 ok: false，網頁照常運作。
  function load(storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw === null || raw === undefined) return { ok: true, trip: null };
      const t = JSON.parse(raw);
      return valid(t) ? { ok: true, trip: { start: t.start, days: t.days } } : { ok: false, trip: null };
    } catch (e) {
      return { ok: false, trip: null };
    }
  }
  function save(storage, trip) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ start: trip.start, days: trip.days }));
      return true;
    } catch (e) {
      return false;
    }
  }

  // 分享網址的 trip 參數：「出發日.第1天.第2天.第3天」，同一天的景點用 ~ 隔開。
  // 觀光署編號開頭的「Attraction_」拿掉省長度；其他編號（例如 Top190_008）前面加 - 分辨。
  // 全部是英數字、_、-、~、.，網址上不用編碼。後面沒有景點的天不寫。
  const PREFIX = 'Attraction_';
  const enc = (id) => (id.startsWith(PREFIX) ? id.slice(PREFIX.length) : '-' + id);
  const dec = (tok) => (tok.startsWith('-') ? tok.slice(1) : PREFIX + tok);
  function encode(trip) {
    const n = Math.max(1, length(trip));
    return [trip.start.replace(/-/g, ''), ...trip.days.slice(0, n).map((d) => d.map(enc).join('~'))].join('.');
  }
  function decode(param) {
    if (typeof param !== 'string' || !param || param.length > MAX_PARAM) return null;
    const parts = param.split('.');
    if (parts.length < 2 || parts.length > DAYS + 1 || !/^\d{8}$/.test(parts[0])) return null;
    const start = `${parts[0].slice(0, 4)}-${parts[0].slice(4, 6)}-${parts[0].slice(6, 8)}`;
    const days = Array.from({ length: DAYS }, (_, i) => (parts[i + 1] ? parts[i + 1].split('~').map(dec) : []));
    const t = { start, days };
    return valid(t) && count(t) > 0 ? t : null;
  }
  function shareUrl(trip) {
    return SHARE_BASE + '?trip=' + encode(trip);
  }
  // location.search → 沒有 trip 參數是 null；壞掉是 { error: 'bad' }；對的是 { trip }
  function parseShare(search) {
    // 自己拆（不用 URLSearchParams：舊瀏覽器和測試的 node:vm 都不一定有）
    const pair = String(search || '').replace(/^\?/, '').split('&').find((x) => x === 'trip' || x.startsWith('trip='));
    if (pair === undefined) return null;
    let param;
    try { param = decodeURIComponent(pair.slice(5).replace(/\+/g, ' ')); } catch (e) { return { error: 'bad' }; }
    const t = decode(param);
    return t ? { trip: t } : { error: 'bad' };
  }

  // 這天的路線（Google Maps URLs 的 directions）：不放 origin，Google 用使用者現在的位置當起點。
  // 照行程順序，最後一個是 destination，前面的依序是 waypoints。已下架（null）的不放。
  // 官方限制：手機瀏覽器最多 3 個中途點，其他最多 9 個（一天最多 10 個景點 = 1 終點 + 9 中途點）。
  // 手機瀏覽器超過 3 個中途點：給提示和分段連結（每段最多 4 個景點，一個都不丟）；整天的連結照給，
  // 因為裝了 Google 地圖 App 的手機會用 App 打開（App 能帶幾個要實測），網頁分不出有沒有裝 App。
  const MOBILE_WAYPOINTS = 3;
  const dirUrl = (places) => {
    const dest = places[places.length - 1];
    const way = places.slice(0, -1);
    return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(dest) +
      (way.length ? '&waypoints=' + way.map(encodeURIComponent).join('%7C') : '') + '&travelmode=driving';
  };
  function routeLinks(spots, opts) {
    const o = opts || {};
    const stops = spots.filter(Boolean);
    if (!stops.length) return null;
    const places = stops.map((s) => root.SpotView.placeOf(s, { ambiguous: o.ambiguous ? o.ambiguous(s) : false }));
    const out = { url: dirUrl(places), count: places.length, hint: null, segments: [] };
    if (o.mobile && places.length - 1 > MOBILE_WAYPOINTS) {
      const size = MOBILE_WAYPOINTS + 1;
      const chunks = [];
      for (let i = 0; i < places.length; i += size) chunks.push(places.slice(i, i + size));
      out.hint = `這天景點較多，手機瀏覽器只能帶前 ${size} 個，其餘請分段`;
      out.segments = chunks.map((c, i) => ({
        label: chunks.length === 2 ? ['前半段', '後半段'][i] : `第 ${i + 1} 段`,
        url: dirUrl(c),
        count: c.length,
      }));
    }
    return out;
  }
  // 是不是手機瀏覽器：判斷不出來就當不是（照 9 個中途點處理）
  function isMobileBrowser(nav) {
    if (!nav) return false;
    if (nav.userAgentData && nav.userAgentData.mobile === true) return true;
    return /Android|iPhone|iPod|iPad|Mobile/i.test(String(nav.userAgent || ''));
  }

  // GA4 事件的參數（照現有事件的寫法，第幾天從 1 算）
  const ga = {
    // 自訂景點：名稱照送（Ray 2026-11-29 決定），多帶 custom: true
    addToTrip: (spot, day) => ({ spot_name: spot.name, day: day + 1, ...(spot.custom ? { custom: true } : {}) }),
    shareTrip: (trip) => ({ days: length(trip), spot_count: count(trip) }),
    openSharedTrip: (trip, saved) => ({ days: length(trip), spot_count: count(trip), saved: Boolean(saved) }),
    tripRoute: (day, n) => ({ day: day + 1, spot_count: n }),
  };

  root.Trip = {
    DAYS, MAX_PER_DAY, STORAGE_KEY, SHARE_BASE, STORAGE_FAIL_TEXT, SHARE_FAIL_TEXT, GONE_TEXT, CUSTOM_HIDDEN_TEXT, missingText,
    empty, dayOf, count, isFull, fullText, length, add, remove, moveToDay, reorder,
    dayDate, startChoices, weather, resolve, load, save, encode, decode, shareUrl, parseShare,
    routeLinks, isMobileBrowser, ga,
  };
})(globalThis);
