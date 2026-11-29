// 測試共用：在 node:vm 裡跑 index.html 最後那段程式，Leaflet 和 DOM 用假的。
// 假的 Leaflet 只有網頁真的用到的方法，名字打錯會直接丟錯，不會默默通過。
// 這支沒有測試，只給 publish.test.js 和 view.test.js 用。

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// 回傳 { els, rec }：els 是畫面上各個 id 的假元素，rec 記下畫了哪些標記、呼叫過哪些地圖動作
// drive：{ index, times } 假的車程檔（沒給就當作 drive/ 還沒產出）；storage：瀏覽器裡已經記住的東西
export const tick = () => new Promise((r) => setTimeout(r, 0));

// 舊的測試資料是「每個景點各帶一份預報」（data.spots[i].forecast）。網頁現在讀按鄉鎮存的預報＋景點檔，
// 這裡把舊格式換成新格式再餵給網頁。同一個鄉鎮給了不同的預報就丟錯，免得測試默默測錯東西。
function toTownFormat(data) {
  if (!data || !Array.isArray(data.spots)) return { forecast: data, attractions: [] };
  const towns = {};
  const norm = (s) => String(s ?? '').trim().replace(/台/g, '臺');
  for (const s of data.spots) {
    if (!s.forecast) continue;
    const k = norm(s.county) + '|' + norm(s.town);
    if (k in towns && JSON.stringify(towns[k]) !== JSON.stringify(s.forecast)) throw new Error(`測試資料裡 ${k} 有兩份不同的預報`);
    towns[k] = s.forecast;
  }
  const { spots, ...rest } = data;
  return { forecast: { ...rest, towns }, attractions: spots.map(({ forecast, ...a }) => ({ layer: 1, ...a })) };
}

// geo：假的 navigator.geolocation.getCurrentPosition（沒給就當瀏覽器不支援定位）
// zoom：假地圖的縮放級數；mapConfig：網頁的 MAP_CONFIG（沒給就不設上限、不合併，舊的測試照舊數得到每一個點）
// details：點開才載入的景點詳細資料（public/attraction-details.js）；preload 為 false 時等網頁自己載入
// boundsZoom：假地圖 fitBounds 會拉到第幾級（getBoundsZoom 的回傳值）；沒給就是比現在大 2 級
// mapSize：假地圖的大小（像素）
// skipLibs：不載入的 lib 檔（模擬網站少放了某個檔）
// libSource(檔名, 原始碼)：換掉 lib 的內容（例如模擬瀏覽器快取到舊版的 lib）
export async function runPage(input, { narrow = false, drive = null, storage = {}, geo = null, attractions: given, zoom = 8, mapConfig = { cap: Infinity, clusterPx: 0 }, details = {}, preload = true, boundsZoom = null, mapSize = { x: 1280, y: 800 }, panelSize = null, gtag, url = 'https://weatherway.good-picks.com/', userAgent = '', skipLibs = [], writeFails = false, libSource = (f, src) => src } = {}) {
  const converted = given ? { forecast: input, attractions: given } : toTownFormat(input);
  const data = converted.forecast;
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const els = {};
  const el = () => ({
    textContent: '', innerHTML: '', value: '', checked: false, hidden: false, disabled: false, open: false, children: [], onclick: null, onchange: null, scrollTop: 0,
    offsetHeight: 0, offsetWidth: 0, parentNode: panelSize ? { offsetHeight: panelSize.y, offsetWidth: panelSize.x } : { offsetHeight: 0, offsetWidth: 0 },
    attrs: {}, listeners: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
    appendChild(c) { this.children.push(c); },
    replaceChildren(...c) { this.children = c; },
  });
  const rec = { markers: [], calls: [], popupHtml: null, mapOn: {}, docOn: {}, winOn: {}, timers: [] };
  // 假的計時器：網頁的 setTimeout 不會自己跑，測試呼叫 rec.runTimers() 才跑（模擬時間過去）
  let timerId = 0;
  rec.runTimers = () => { const due = rec.timers; rec.timers = []; due.forEach((t) => t.fn()); };
  // 測試可以改 rec.map.zoom 再呼叫 rec.mapOn.moveend()，模擬使用者縮放地圖
  const map = {
    zoom,
    on(ev, fn) { rec.mapOn[ev] = fn; return map; },
    closePopup() { rec.calls.push('closePopup'); },
    panInside() { rec.calls.push('panInside'); },
    fitBounds(b, o) { rec.calls.push('fitBounds'); rec.lastFit = b; rec.lastFitOpts = o; map.loaded = true; },
    setView(c, z) { rec.calls.push('setView'); map.zoom = z; map.loaded = true; },
    // 跟真的 Leaflet 一樣：以目前中心拉近一級（卡片 5JksitI8）
    zoomIn() { rec.calls.push('zoomIn'); map.zoom += 1; },
    getZoom: () => map.zoom,
    getMaxZoom: () => 18,
    getBoundsZoom: () => (boundsZoom === null ? map.zoom + 2 : boundsZoom),
    getSize: () => mapSize,
    // 假地圖：整個台灣都在畫面裡；投影用簡單的等距，1 度 ≈ 256 × 2^zoom / 360 像素
    // 跟真的 Leaflet 一樣：還沒設定中心和縮放就問範圍會丟錯
    // 畫面範圍：預設整個台灣都在畫面裡；測試可以換掉 rec.map.inView([lat, lng]) 模擬拉近、拖走
    inView: () => true,
    getBounds() { if (!map.loaded) throw new Error('Set map center and zoom first.'); return { contains: (ll) => map.inView(ll) }; },
    latLngToContainerPoint([lat, lng]) { const k = 256 * 2 ** map.zoom / 360; return { x: lng * k, y: -lat * k }; },
  };
  rec.map = map;
  // 跟真的 Leaflet 一樣：從地圖拿掉的標記收不到點擊
  const layer = { addTo: () => layer, clearLayers() { rec.markers.forEach((m) => { m.removed = true; }); rec.markers = []; } };
  const L = {
    map: (id, opts) => { rec.mapOpts = opts; map.loaded = Boolean(opts && opts.center && opts.zoom !== undefined); return map; },
    control: { zoom: () => ({ addTo() {} }) },
    tileLayer: () => ({ addTo() {} }),
    layerGroup: () => layer,
    divIcon: (o) => o,
    point: (x, y) => ({ x, y }),
    latLngBounds: (b) => b,
    marker(latlng, opts) {
      const m = { latlng, opts, handlers: {}, on(ev, fn) { m.handlers[ev] = (...a) => (m.removed ? undefined : fn(...a)); return m; }, addTo() { rec.markers.push(m); return m; } };
      return m;
    },
    popup() {
      const p = { options: {}, setLatLng: () => p, setContent(h) { rec.popupHtml = h; rec.popupAutoPan = p.options.autoPan; return p; }, openOn() { rec.calls.push('openPopup'); return p; }, isOpen: () => true };
      return p;
    },
  };
  const ctx = {
    window: {
      FORECAST_DATA: data, ATTRACTIONS_DATA: converted.attractions, MAP_CONFIG: mapConfig, ATTRACTION_DETAILS: preload ? details : undefined, matchMedia: () => ({ matches: narrow, addEventListener() {} }),
      DRIVE_INDEX: drive ? drive.index : undefined,
      // storage 給 'broken'：瀏覽器不讓用 localStorage（無痕模式、存滿），讀寫都丟錯
      localStorage: storage === 'broken'
        ? { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } }
        // writeFails：讀得到、寫的時候丟錯（例如存滿了）
        : { getItem: (k) => storage[k] ?? null, setItem(k, v) { if (writeFails) throw new Error('QuotaExceededError'); storage[k] = String(v); } },
      navigator: { ...(geo ? { geolocation: { getCurrentPosition: geo } } : {}), userAgent },
      // url：打開網頁的網址（分享行程的 ?trip= 在這裡）；網頁用 history.replaceState 拿掉參數時記下來
      location: new URL(url),
      // 網頁在 window 上掛的事件（例如 pagehide）；測試呼叫 rec.winOn.pagehide() 模擬離開網頁
      // 同一個事件可以掛好幾個（例如行程和自訂景點都聽 storage），rec.winOn[ev](e) 會全部叫一次
      addEventListener(ev, fn) {
        const prev = rec.winOn[ev];
        rec.winOn[ev] = prev ? (e) => { prev(e); fn(e); } : fn;
      },
      history: { replaceState(st, t, u) { rec.replacedUrl = u; } },
      // gtag：GA4 的函式（測試給一個會記下呼叫的假函式；沒給就當 GA 沒載入，例如被擋廣告擋掉）
      gtag,
    },
    setTimeout: (fn, ms) => { const id = ++timerId; rec.timers.push({ id, fn, ms }); return id; },
    clearTimeout: (id) => { rec.timers = rec.timers.filter((t) => t.id !== id); },
    document: {
      // 網頁在 document 上用捕獲階段接點擊（資訊框裡的按鈕）；測試呼叫 rec.docOn.click(事件)
      addEventListener(ev, fn) { rec.docOn[ev] = fn; },
      getElementById: (id) => (els[id] ??= el()),
      createElement: () => el(),
      documentElement: { style: { setProperty() {} } },
      // 網頁用 <script> 載入一個縣市的車程檔：這裡直接把假資料放進 window，再通知載入完成
      head: { appendChild(s) {
        rec.scripts = [...(rec.scripts || []), s.src];
        if (s.src === 'public/attraction-details.js') {
          // details 給 'fail'：檔案載入失敗（onerror）；給 null：檔案載入了但沒有定義資料（例如內容壞掉）
          if (details === 'fail') { Promise.resolve().then(() => s.onerror()); return; }
          if (details) ctx.window.ATTRACTION_DETAILS = details;
          Promise.resolve().then(() => s.onload());
          return;
        }
        const county = drive.index.counties.find((c) => s.src === 'drive/' + c.file);
        if (drive.times[county.name]) (ctx.window.DRIVE_TIMES ??= {})[county.name] = drive.times[county.name];
        // 假資料裡沒有這個縣市的車程：當成檔案載入失敗
        Promise.resolve().then(() => (drive.times[county.name] ? s.onload() : s.onerror()));
      } },
    },
    L,
    fetch: async () => { throw new Error('不該用到 fetch'); },
    Date, Number, String,
  };
  for (const f of ['day-labels.js', 'spot-view.js', 'drive-time.js', 'spot-join.js', 'map-layers.js', 'trip.js', 'custom-spots.js'].filter((f) => !skipLibs.includes(f))) vm.runInNewContext(libSource(f, fs.readFileSync(path.join(root, 'lib', f), 'utf8')), ctx);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  vm.runInNewContext(scripts[scripts.length - 1][1], ctx);
  await tick();
  return { els, rec, storage };
}
