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

  // 名稱照「字」算長度（罕見字在 JavaScript 裡佔兩格，照格數切會切出半個字）
  const chars = (s) => Array.from(String(s));
  // 有沒有半個字（切壞的罕見字）：有的話 encodeURIComponent 會丟錯，景點之後點不開
  const wellFormed = (s) => !/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/.test(s);
  const inRange = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

  // 貼進來的字 → 位置。座標：兩個數字，用逗號（半形、全形）或空白隔開。
  // 回傳 { ok: true, lat, lng, input: 'coords' }，讀不到是 { ok: false, reason: 'bad' }
  function parsePosition(text) {
    const s = String(text == null ? '' : text).trim();
    const m = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:[,，]\s*|\s+)(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (inRange(lat, lng)) return { ok: true, lat, lng, input: 'coords' };
    }
    return { ok: false, reason: 'bad' };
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
      name: chars(String(name).trim()).slice(0, NAME_MAX).join(''),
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
    STORAGE_KEY, MAX, NAME_MAX, STORAGE_FAIL_TEXT, FULL_TEXT, BAD_TEXT, OUTSIDE_TEXT,
    parsePosition, locate, foundText, dupText, load, save, add, remove, makeRecord, toSpot, gaParams,
  };
})(globalThis);
