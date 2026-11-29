// 自訂景點（卡片 8KzHDkxS，規格 docs/specs/2026-11-29-custom-spots-design.md）：
// 使用者從 Google 地圖把清單沒有的地點帶進來。只存在這台瀏覽器（localStorage），不送到任何伺服器，不連 Google。
// 只算、只組字，不碰畫面。對鄉鎮用 DriveTime.nearestTown（lib/drive-time.js 要先載入）。
// 這是一般的 <script>（不是 module），直接雙擊打開 index.html 也能用；測試用 node:vm 載入。
(function (root) {
  const STORAGE_KEY = 'customSpots';
  const MAX = 50;
  const NAME_MAX = 40;
  const FITS = ['好天氣才去', '雨天備案', '不分']; // 跟 lib/map-layers.js 的 FITS 一樣
  const ID_RE = /^Custom_\d+$/;
  const STORAGE_FAIL_TEXT = '這個瀏覽器存不了自訂景點';
  const FULL_TEXT = `最多 ${MAX} 個自訂景點，先刪掉一個再加`;
  const BAD_TEXT = '讀不到位置，請貼座標或電腦版 Google 地圖網址';
  const OUTSIDE_TEXT = '這個座標不在台灣';
  const SHORT_TEXT = '這是手機分享的短網址，讀不到位置，請改用長按複製座標';

  // 名稱照「字」算長度（罕見字在 JavaScript 裡佔兩格，照格數切會切出半個字）
  const chars = (s) => Array.from(String(s));
  // 有沒有半個字（切壞的罕見字）：有的話 encodeURIComponent 會丟錯，景點之後點不開
  const wellFormed = (s) => !/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/.test(s);
  const inRange = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

  const COORDS_RE = /^(-?\d+(?:\.\d+)?)\s*(?:[,，]\s*|\s+)(-?\d+(?:\.\d+)?)$/;
  function coords(s) {
    const m = String(s).trim().match(COORDS_RE);
    if (!m) return null;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    return inRange(lat, lng) ? { lat, lng } : null;
  }
  // 網址解碼，壞掉的編碼回 null（不丟錯）
  const decode = (s) => { try { return decodeURIComponent(s); } catch (e) { return null; } };

  // 電腦版 Google 地圖長網址（卡片 csFi7kV4）：www.google.com/maps、google.com.tw/maps、maps.google.com。
  // 只認真的 Google 網域（google.com、google.com.xx、google.co.xx、google.xx），網址 # 後面不管。
  // 座標優先用 !3d<緯度>!4d<經度>（地點本身），沒有才用路徑裡的 /@<緯度>,<經度>（畫面中心），再沒有看 ?q= / ?query=。
  // 名稱用 /maps/place/<名稱>/（+ 換空白再解碼）。不連 Google。
  const HOST_RE = /^(www\.|maps\.)?google\.(?:com|com\.[a-z]{2}|co\.[a-z]{2}|[a-z]{2})$/i;
  function parseGoogleUrl(raw) {
    const s = raw.replace(/#.*$/, '');
    const m = s.match(/^(?:https?:\/\/)?([^/?\s]+)([/?][^\s]*)?$/i);
    if (!m) return null;
    const host = HOST_RE.exec(m[1]);
    if (!host) return null;
    const rest = m[2] || '';
    const path = rest.split('?')[0];
    const onMaps = /^\/maps(?:[/?]|$)/.test(rest);
    // www.google.com 只認 /maps 底下；maps.google.com 認首頁和 /maps 底下（/url、/search 之類不是地圖）
    if (!(onMaps || ((host[1] || '').toLowerCase() === 'maps.' && (path === '' || path === '/')))) return null;
    // 路線網址（/maps/dir/A/B/@…）的 @ 是兩地中間的畫面中心，不是任何一個地點
    if (/^\/maps\/dir\//.test(path)) return null;
    const d = rest.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    const a = path.match(/\/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    const q = rest.match(/[?&](?:q|query)=([^&]+)/);
    // 照順序試，前面的超出範圍就退到下一個
    const tries = [d && { lat: Number(d[1]), lng: Number(d[2]) }, a && { lat: Number(a[1]), lng: Number(a[2]) }, q && coords(decode(q[1].replace(/\+/g, ' ')) || '')];
    const at = tries.find((t) => t && inRange(t.lat, t.lng));
    if (!at) return null;
    const out = { ok: true, lat: at.lat, lng: at.lng, input: 'url' };
    const p = path.match(/^\/maps\/place\/([^/]+)/);
    const name = cleanName(p ? decode(p[1].replace(/\+/g, ' ')) : null);
    if (name) out.name = name;
    return out;
  }
  // 網址裡的地點名稱能不能拿來用：拿掉看不見的字（控制字元、零寬空白）；
  // 大頭針的度分秒（23°52'48.4"N …）、@ 開頭的（其實是座標）不算名稱
  function cleanName(name) {
    if (!name || !wellFormed(name)) return null;
    const n = name.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]/g, '').trim();
    if (!n || n.startsWith('@') || /\d°/.test(n)) return null;
    return n;
  }

  // 貼進來的字 → 位置。座標：兩個數字，用逗號（半形、全形）或空白隔開；或電腦版 Google 地圖長網址
  // （前後夾了別的字也沒關係，例如手機複製時帶了店名）。
  // 回傳 { ok: true, lat, lng, input: 'coords' | 'url', name? }；
  // 讀不到是 { ok: false, reason: 'short' }（手機分享的短網址）或 { ok: false, reason: 'bad' }
  function parsePosition(text) {
    const s = String(text == null ? '' : text).trim();
    const c = coords(s);
    if (c) return { ok: true, lat: c.lat, lng: c.lng, input: 'coords' };
    if (/(?:^|[\s/])(?:maps\.app\.goo\.gl|goo\.gl\/maps)(?:[/\s]|$)/i.test(' ' + s)) return { ok: false, reason: 'short' };
    // 照空白切開，每一段試一次：
    //  - 有 http:// 或 https:// 的，從那裡開始（前面黏著中文或英文字都可以）；沒有的，去掉開頭的標點、中文（例如「（」「看這裡：」）
    //  - 網址本身的括號、頓號不當結尾（店名「星巴克 (花蓮門市)」的括號在網址列是原樣）；讀不到才把結尾多出來的 ) 」。 之類一個一個去掉再試
    //  - 網域照樣整段檢查，notgoogle.com 不收
    for (const tok of s.split(/\s+/)) {
      if (!/google\./i.test(tok)) continue;
      const i = tok.search(/https?:\/\//i);
      let cand = i >= 0 ? tok.slice(i) : tok.replace(/^[^a-z0-9]+/i, '');
      for (let k = 0; k < 4 && cand; k++) {
        const r = parseGoogleUrl(cand);
        if (r) return r;
        const shorter = cand.replace(/[)\]）」』。，、.!?！？]$/, '');
        if (shorter === cand) break;
        cand = shorter;
      }
    }
    return { ok: false, reason: 'bad' };
  }

  // 名稱截到 NAME_MAX 個「字」（不切在罕見字、emoji 中間）
  const clipName = (name) => chars(String(name == null ? '' : name).trim()).slice(0, NAME_MAX).join('');

  // 「開 Google 地圖找」：用名稱搜尋（只是連結，網站不連 Google）。名稱有半個字時編碼會丟錯，改開首頁。
  function searchUrl(name) {
    const q = String(name == null ? '' : name).trim();
    if (!q) return 'https://www.google.com/maps';
    try { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q); } catch (e) { return 'https://www.google.com/maps'; }
  }
  // 手機還是電腦（「怎麼拿？」先展開哪一段）；判斷不出來當電腦
  function isMobile(nav) {
    if (!nav) return false;
    if (nav.userAgentData && nav.userAgentData.mobile === true) return true;
    return /Android|iPhone|iPod|iPad|Mobile/i.test(String(nav.userAgent || ''));
  }

  // 座標 → { county, town }；離台灣的鄉鎮太遠（30 公里外）或沒有車程索引是 null
  function locate(index, lat, lng) {
    if (!index || !root.DriveTime) return null;
    return root.DriveTime.nearestTown(index, lat, lng);
  }
  const foundText = (loc, lat, lng) => `已讀到：${loc.county}${loc.town}（${lat}, ${lng}）`;
  const dupText = (existing) => `這個位置已經加過了：${existing.name}`;

  function valid(r) {
    return Boolean(r) && typeof r === 'object' && typeof r.id === 'string' && ID_RE.test(r.id)
      && typeof r.name === 'string' && r.name.trim() !== '' && chars(r.name).length <= NAME_MAX && wellFormed(r.name)
      && inRange(r.lat, r.lng) && typeof r.county === 'string' && typeof r.town === 'string'
      && FITS.includes(r.weatherFit);
  }

  // localStorage：讀寫都包保護。整份讀不到或壞掉回報 ok: false；壞掉的單筆跳過，不讓整份不見。
  function load(storage) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw === null || raw === undefined) return { ok: true, spots: [] };
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return { ok: false, spots: [] };
      const seen = new Set();
      const spots = list.filter((r) => valid(r) && !seen.has(r.id) && seen.add(r.id)).slice(0, MAX);
      return { ok: true, spots };
    } catch (e) {
      return { ok: false, spots: [] };
    }
  }
  function save(storage, list) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      return false;
    }
  }

  // 同一個位置：小數點後 4 位一樣（約 10 公尺內）
  const samePlace = (a, b) => a.lat.toFixed(4) === b.lat.toFixed(4) && a.lng.toFixed(4) === b.lng.toFixed(4);
  // 下面兩個都回傳新的陣列，不改原本的
  function add(list, r) {
    const existing = list.find((x) => samePlace(x, r));
    if (existing) return { list, error: 'dup', existing };
    if (list.length >= MAX) return { list, error: 'full' };
    return { list: [...list, r] };
  }
  const remove = (list, id) => list.filter((x) => x.id !== id);

  function makeRecord({ name, lat, lng, county, town, weatherFit, now }) {
    return {
      id: 'Custom_' + now,
      name: clipName(name),
      lat, lng, county, town,
      weatherFit: FITS.includes(weatherFit) ? weatherFit : '好天氣才去',
      addedAt: new Date(now).toISOString(),
    };
  }

  // 地圖用的景點：第 1 層（縮到全台也畫得出來）、沒有類型、標 custom。
  // setting 給「只留自然戶外景點」和方形標記用（跟熱門景點的室內戶外欄位一樣）。
  // forecastFor(county, town) 回傳那個鄉鎮的預報（對不到是 null）。
  function toSpot(r, forecastFor) {
    return {
      id: r.id, name: r.name, county: r.county, town: r.town, lat: r.lat, lng: r.lng,
      layer: 1, types: [], weatherFit: r.weatherFit, setting: r.weatherFit === '雨天備案' ? '室內' : '戶外',
      custom: true, forecast: forecastFor(r.county, r.town) || null,
    };
  }

  // GA4 add_custom_spot：名稱照送（Ray 2026-11-29 決定），不送座標
  const gaParams = (r, input) => ({ spot_name: r.name, county: r.county, town: r.town, weather_fit: r.weatherFit, input });

  root.CustomSpots = {
    STORAGE_KEY, MAX, NAME_MAX, STORAGE_FAIL_TEXT, FULL_TEXT, BAD_TEXT, OUTSIDE_TEXT, SHORT_TEXT,
    parsePosition, searchUrl, isMobile, clipName, locate, foundText, dupText, load, save, add, remove, makeRecord, toSpot, gaParams,
  };
})(globalThis);
