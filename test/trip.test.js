// 旅遊天氣景點地圖：我的行程（卡片 k05gtbMQ，含 2026-11-29 11:35 產品 PM 留言追加的「這天的路線」）
// 跑法：在 travel-weather-map 資料夾裡跑 `node --test`
// 前半段測 lib/trip.js（只算、只組字）；後半段用 _page.js 跑整個網頁，測 localStorage、分享網址、GA 事件。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runPage } from './_page.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadTrip() {
  const ctx = {};
  for (const f of ['spot-view.js', 'trip.js']) vm.runInNewContext(fs.readFileSync(path.join(root, 'lib', f), 'utf8'), ctx);
  return ctx.Trip;
}
const T = loadTrip();
const ids = (n, p = 'Attraction_379000000A_') => Array.from({ length: n }, (_, i) => p + String(i + 1).padStart(6, '0'));
const json = (x) => JSON.parse(JSON.stringify(x));

// ---------- 加入、移除、換天、調整順序 ----------

test('TR-1 add：加到指定的那一天；同一個景點已經在行程裡就不重複加', () => {
  let t = T.empty('2026-11-29');
  assert.deepEqual(json(t), { start: '2026-11-29', days: [[], [], []] });
  t = T.add(t, 'A', 0).trip;
  t = T.add(t, 'B', 0).trip;
  t = T.add(t, 'C', 2).trip;
  assert.deepEqual(json(t.days), [['A', 'B'], [], ['C']]);
  const again = T.add(t, 'A', 1);
  assert.equal(again.error, 'exists');
  assert.deepEqual(json(again.trip.days), [['A', 'B'], [], ['C']]);
  assert.equal(T.dayOf(t, 'C'), 2);
  assert.equal(T.dayOf(t, 'Z'), -1);
  assert.equal(T.count(t), 3);
});

test('TR-2 add 不改原本的物件（存檔前後才比得出來）', () => {
  const t = T.empty('2026-11-29');
  T.add(t, 'A', 0);
  assert.deepEqual(json(t.days), [[], [], []]);
});

test('TR-3 remove：從行程拿掉；不在行程裡的不出錯', () => {
  let t = { start: '2026-11-29', days: [['A', 'B'], ['C'], []] };
  t = T.remove(t, 'A');
  assert.deepEqual(json(t.days), [['B'], ['C'], []]);
  t = T.remove(t, 'nope');
  assert.deepEqual(json(t.days), [['B'], ['C'], []]);
});

test('TR-4 moveToDay：換到別天，排在那天最後', () => {
  const t = { start: '2026-11-29', days: [['A', 'B'], ['C'], []] };
  const r = T.moveToDay(t, 'A', 1);
  assert.equal(r.error, undefined);
  assert.deepEqual(json(r.trip.days), [['B'], ['C', 'A'], []]);
  // 換到同一天：不動
  assert.deepEqual(json(T.moveToDay(t, 'A', 0).trip.days), [['A', 'B'], ['C'], []]);
});

test('TR-5 reorder：同一天裡調整順序（拖曳和上移、下移都用這個）', () => {
  const t = { start: '2026-11-29', days: [['A', 'B', 'C', 'D'], [], []] };
  assert.deepEqual(json(T.reorder(t, 0, 0, 2).days[0]), ['B', 'C', 'A', 'D']);
  assert.deepEqual(json(T.reorder(t, 0, 3, 0).days[0]), ['D', 'A', 'B', 'C']);
  // 超出範圍：不動
  assert.deepEqual(json(T.reorder(t, 0, 0, 9).days[0]), ['A', 'B', 'C', 'D']);
  assert.deepEqual(json(T.reorder(t, 0, -1, 1).days[0]), ['A', 'B', 'C', 'D']);
});

// ---------- 每天上限 10 個 ----------

test('TR-6 每天最多 10 個：第 11 個加不進去，換天到滿的那天也不行', () => {
  let t = T.empty('2026-11-29');
  for (const id of ids(10)) t = T.add(t, id, 0).trip;
  assert.equal(T.MAX_PER_DAY, 10);
  const r = T.add(t, 'X', 0);
  assert.equal(r.error, 'full');
  assert.equal(r.trip.days[0].length, 10);
  assert.equal(T.isFull(t, 0), true);
  assert.equal(T.isFull(t, 1), false);
  t = T.add(t, 'Y', 1).trip;
  const m = T.moveToDay(t, 'Y', 0);
  assert.equal(m.error, 'full');
  assert.deepEqual(json(m.trip.days[1]), ['Y']);
  assert.match(T.fullText(0), /第 1 天已經有 10 個景點/);
});

// ---------- 出發日、天氣 ----------

test('TR-7 dayDate：第 1 天是出發日，第 2、3 天往後推（跨月也對）', () => {
  assert.equal(T.dayDate('2026-11-29', 0), '2026-11-29');
  assert.equal(T.dayDate('2026-11-29', 1), '2026-11-30');
  assert.equal(T.dayDate('2026-11-29', 2), '2026-12-01');
});

test('TR-8 startChoices：出發日只能選今天、明天、後天', () => {
  assert.deepEqual(json(T.startChoices('2026-11-29')), [
    { date: '2026-11-29', label: '今天' }, { date: '2026-11-30', label: '明天' }, { date: '2026-12-01', label: '後天' },
  ]);
});

test('TR-9 出發日選明天時，第 3 天超出預報範圍：灰色、「還沒有預報」', () => {
  const days = ['2026-11-29', '2026-11-30', '2026-12-01'];
  const spot = { id: 'A', forecast: [{ color: 'red' }, { color: 'green', maxPop: 10 }, { color: 'yellow', maxPop: 40 }] };
  const start = T.startChoices('2026-11-29')[1].date; // 明天
  assert.deepEqual(json(T.weather(spot, T.dayDate(start, 0), days)), { color: 'green', text: '不太會下雨 · 最高 10%' });
  assert.deepEqual(json(T.weather(spot, T.dayDate(start, 1), days)), { color: 'yellow', text: '可能會下雨 · 最高 40%' });
  assert.deepEqual(json(T.weather(spot, T.dayDate(start, 2), days)), { color: 'gray', text: '還沒有預報' });
  // 已經過去的日期：灰色，寫「這天已經過了」（不是還沒有預報）
  assert.deepEqual(json(T.weather(spot, '2026-11-28', days)), { color: 'gray', text: '這天已經過了' });
  // 預報範圍內、但這個景點對不到鄉鎮預報：灰色，寫沒有天氣資料
  assert.equal(T.weather({ id: 'B', forecast: null }, '2026-11-29', days).text, '沒有天氣資料');
});

// ---------- 已下架 ----------

test('TR-10 resolve：存的編號在景點資料裡找不到時標「已下架」，不直接消失', () => {
  const byId = new Map([['A', { id: 'A', name: '甲' }], ['C', { id: 'C', name: '丙' }]]);
  const r = T.resolve({ start: '2026-11-29', days: [['A', 'GONE'], ['C'], []] }, byId);
  assert.equal(r[0].length, 2);
  assert.equal(r[0][0].spot.name, '甲');
  assert.equal(r[0][1].id, 'GONE');
  assert.equal(r[0][1].spot, null);
  assert.equal(T.GONE_TEXT, '這個景點已下架');
});

// ---------- 存在瀏覽器 ----------

test('TR-11 save / load：存了再讀回來一樣；用景點編號存', () => {
  const store = {};
  const ls = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  const t = { start: '2026-11-29', days: [['Attraction_379000000A_001572'], [], ['Top190_008']] };
  assert.equal(T.save(ls, t), true);
  assert.match(store[T.STORAGE_KEY], /Attraction_379000000A_001572/);
  assert.deepEqual(json(T.load(ls)), { ok: true, trip: t });
  // 沒存過：空行程，不算壞掉
  assert.deepEqual(json(T.load({ getItem: () => null })), { ok: true, trip: null });
});

test('TR-12 localStorage 不能用（丟錯、不存在）或資料壞掉：不丟錯，回報存不了', () => {
  const boom = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };
  assert.deepEqual(json(T.load(boom)), { ok: false, trip: null });
  assert.equal(T.save(boom, T.empty('2026-11-29')), false);
  assert.deepEqual(json(T.load(undefined)), { ok: false, trip: null });
  assert.equal(T.save(undefined, T.empty('2026-11-29')), false);
  for (const bad of ['{壞掉', '"字串"', '{"start":"2026-11-29","days":"x"}', '{"start":"昨天","days":[[],[],[]]}', '{"start":"2026-11-29","days":[[1,2],[],[]]}']) {
    assert.deepEqual(json(T.load({ getItem: () => bad })), { ok: false, trip: null }, bad);
  }
  assert.equal(T.STORAGE_FAIL_TEXT, '這個瀏覽器存不了行程');
});

// ---------- 分享網址 ----------

test('TR-13 分享網址：產生之後再解回來，內容一樣；用正式網址；只放編號、不放名稱', () => {
  const t = { start: '2026-11-30', days: [['Attraction_379000000A_001572', 'Top190_008'], [], ['Attraction_C10000000A_000123']] };
  const url = T.shareUrl(t);
  assert.ok(url.startsWith('https://weatherway.good-picks.com/?trip='), url);
  const u = new URL(url);
  assert.deepEqual(json(T.parseShare(u.search)), { trip: t });
  assert.doesNotMatch(url, /%E|名稱/);
  // 編號不會在網址被改寫：網址上的字元都不用編碼
  assert.equal(u.searchParams.get('trip'), T.encode(t));
  assert.equal(encodeURIComponent(T.encode(t)), T.encode(t));
});

test('TR-14 3 天各 10 個景點：網址解回來一樣，長度在 1000 字以內', () => {
  const t = { start: '2026-11-29', days: [ids(10), ids(10, 'Attraction_C10000000A_'), ids(10, 'Top190_')] };
  const url = T.shareUrl(t);
  assert.deepEqual(json(T.parseShare(new URL(url).search).trip), t);
  assert.ok(url.length < 1000, String(url.length));
});

test('TR-15 壞掉的分享網址：回報打不開，不丟錯', () => {
  assert.equal(T.parseShare(''), null);
  assert.equal(T.parseShare('?foo=1'), null);
  const bad = [
    '?trip=', '?trip=abc', '?trip=20261399.379000000A_001572', '?trip=20261129.<script>',
    '?trip=20261129.a.b.c.d', // 超過 3 天
    '?trip=20261129.' + ids(11).map((x) => x.replace('Attraction_', '')).join('~'), // 一天超過 10 個
    '?trip=20261129.' + 'x'.repeat(3000), // 太長
    '?trip=20261129.A~A', // 重複
    '?trip=20261129..', // 沒有景點
    '?trip=%E0%A4%A', // 編碼壞掉
  ];
  for (const s of bad) assert.deepEqual(json(T.parseShare(s)), { error: 'bad' }, s);
  assert.equal(T.SHARE_FAIL_TEXT, '這個分享連結打不開');
});

// ---------- 這天的路線（11:35 留言） ----------

const S = (id, name, extra = {}) => ({ id, name, county: '台北市', town: '中正區', lat: 25, lng: 121.5, ...extra });

test('TR-16 路線網址：照順序、最後一個是 destination、沒有 origin', () => {
  const r = T.routeLinks([S('A', '甲'), S('B', '乙'), S('C', '丙')]);
  const u = new URL(r.url);
  assert.equal(u.origin + u.pathname, 'https://www.google.com/maps/dir/');
  assert.equal(u.searchParams.get('api'), '1');
  assert.equal(u.searchParams.get('origin'), null);
  assert.equal(u.searchParams.get('destination'), '丙 台北市中正區');
  assert.equal(u.searchParams.get('waypoints'), '甲 台北市中正區|乙 台北市中正區');
  assert.equal(u.searchParams.get('travelmode'), 'driving');
  assert.deepEqual(json(r.segments), []);
});

test('TR-17 路線網址：同名景點用座標；已下架的不放', () => {
  const ambiguous = (s) => s.id === 'B';
  const r = T.routeLinks([S('A', '甲'), S('B', '乙', { lat: 24.5, lng: 121.25 }), null, S('C', '丙')], { ambiguous });
  const u = new URL(r.url);
  assert.equal(u.searchParams.get('waypoints'), '甲 台北市中正區|24.5,121.25');
  assert.equal(u.searchParams.get('destination'), '丙 台北市中正區');
  assert.equal(r.count, 3);
  // 全部都下架：沒有路線
  assert.equal(T.routeLinks([null, null]), null);
});

test('TR-18 10 個景點時 waypoints 剛好 9 個', () => {
  const r = T.routeLinks(ids(10).map((id, i) => S(id, '點' + i)));
  assert.equal(new URL(r.url).searchParams.get('waypoints').split('|').length, 9);
  assert.equal(new URL(r.url).searchParams.get('destination'), '點9 台北市中正區');
});

test('TR-19 1 個景點時只有 destination、沒有 waypoints', () => {
  const u = new URL(T.routeLinks([S('A', '甲')]).url);
  assert.equal(u.searchParams.get('destination'), '甲 台北市中正區');
  assert.equal(u.searchParams.has('waypoints'), false);
});

test('TR-20 手機瀏覽器、5 個景點：有分段提示和「前半段」「後半段」兩個連結，每段最多 4 個', () => {
  const stops = ['甲', '乙', '丙', '丁', '戊'].map((n, i) => S('ID' + i, n));
  const r = T.routeLinks(stops, { mobile: true });
  assert.equal(r.hint, '這天景點較多，手機瀏覽器只能帶前 4 個，其餘請分段');
  assert.deepEqual(json(r.segments.map((x) => x.label)), ['前半段', '後半段']);
  const dest = (x) => new URL(x.url).searchParams.get('destination');
  const way = (x) => new URL(x.url).searchParams.get('waypoints');
  assert.equal(dest(r.segments[0]), '丁 台北市中正區');
  assert.equal(way(r.segments[0]), '甲 台北市中正區|乙 台北市中正區|丙 台北市中正區');
  assert.equal(dest(r.segments[1]), '戊 台北市中正區');
  assert.equal(new URL(r.segments[1].url).searchParams.has('waypoints'), false);
  // 整天的路線照樣給（有裝 Google 地圖 App 的手機帶得進去）
  assert.equal(new URL(r.url).searchParams.get('waypoints').split('|').length, 4);
  // 4 個以內不用分段；不是手機瀏覽器（或判斷不出來）照 9 個處理
  assert.equal(T.routeLinks(stops.slice(0, 4), { mobile: true }).hint, null);
  assert.equal(T.routeLinks(stops).hint, null);
});

test('TR-21 手機瀏覽器、10 個景點：每段最多 4 個，兩段放不下就分成第 1、2、3 段，一個都不丟', () => {
  const stops = ids(10).map((id, i) => S(id, '點' + i));
  const r = T.routeLinks(stops, { mobile: true });
  assert.deepEqual(json(r.segments.map((x) => x.label)), ['第 1 段', '第 2 段', '第 3 段']);
  const all = r.segments.flatMap((x) => {
    const p = new URL(x.url).searchParams;
    const w = p.get('waypoints');
    assert.ok(!w || w.split('|').length <= 3);
    return [...(w ? w.split('|') : []), p.get('destination')];
  });
  assert.deepEqual(json(all), stops.map((s) => s.name + ' 台北市中正區'));
});

test('TR-22 isMobileBrowser：Android、iPhone 是手機；電腦、判斷不出來都不是（照 9 個處理）', () => {
  assert.equal(T.isMobileBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1' }), true);
  assert.equal(T.isMobileBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36' }), true);
  assert.equal(T.isMobileBrowser({ userAgentData: { mobile: true }, userAgent: '' }), true);
  assert.equal(T.isMobileBrowser({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15' }), false);
  assert.equal(T.isMobileBrowser({}), false);
  assert.equal(T.isMobileBrowser(undefined), false);
});

// ---------- GA 事件的參數 ----------

test('TR-23 GA 參數：add_to_trip、share_trip、open_shared_trip、click_trip_route', () => {
  const t = { start: '2026-11-29', days: [['A', 'B'], [], ['C']] };
  assert.deepEqual(json(T.ga.addToTrip({ name: '台北101' }, 1)), { spot_name: '台北101', day: 2 });
  // 天數：最後一個有景點的是第幾天
  assert.deepEqual(json(T.ga.shareTrip(t)), { days: 3, spot_count: 3 });
  assert.deepEqual(json(T.ga.shareTrip({ start: '2026-11-29', days: [['A'], [], []] })), { days: 1, spot_count: 1 });
  assert.deepEqual(json(T.ga.openSharedTrip(t, true)), { days: 3, spot_count: 3, saved: true });
  assert.deepEqual(json(T.ga.openSharedTrip(t, false)), { days: 3, spot_count: 3, saved: false });
  assert.deepEqual(json(T.ga.tripRoute(0, 4)), { day: 1, spot_count: 4 });
});

// ---------- 整個網頁 ----------

const day = (color, maxPop) => ({ date: null, color, maxPop, slots: [], minAT: 15, cold: false });
function pageData() {
  const days = ['2026-11-19', '2026-11-20', '2026-11-21'];
  const f = (c) => days.map((d, i) => ({ ...day(c[i], 10), date: d }));
  return {
    generatedAt: '2026-11-19T00:00:00Z', source: 'fixture', days,
    spots: [
      { id: 'Attraction_379000000A_000001', name: '甲公園', county: '台北市', town: '中正區', lat: 25.03, lng: 121.52, forecast: f(['green', 'yellow', 'red']) },
      { id: 'Attraction_379000000A_000002', name: '乙老街', county: '新北市', town: '板橋區', lat: 25.01, lng: 121.46, forecast: f(['red', 'green', 'green']) },
      { id: 'Top190_008', name: '丙海灘', county: '宜蘭縣', town: '頭城鎮', lat: 24.86, lng: 121.82, forecast: f(['yellow', 'red', 'green']) },
    ],
  };
}
const gaSpy = () => { const calls = []; const f = (...a) => calls.push(a); f.calls = calls; return f; };
const click = (rec, attr, value, extra = {}) => rec.docOn.click({ target: { closest: (sel) => (sel === `[${attr}]` ? { dataset: { ...extra, ...value } } : null) } });

test('TR-24 網頁：localStorage 不能用時網頁照常運作，行程面板提示「這個瀏覽器存不了行程」', async () => {
  const { els, rec } = await runPage(pageData(), { storage: 'broken' });
  assert.ok(rec.markers.length > 0, '地圖照樣有景點');
  assert.match(els.tripPanel.innerHTML, /這個瀏覽器存不了行程/);
  // 照樣可以加入（只是存不了）
  rec.markers[0].handlers.click();
  click(rec, 'data-trip-add', { tripAdd: '0' });
  assert.equal(els.tripCount.textContent, '1');
});

test('TR-25 網頁：存的行程重新打開還在；編號找不到的標「已下架」；天氣色點跟地圖同一套顏色', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000001', 'Attraction_GONE_000009'], ['Top190_008'], []] }) };
  const { els } = await runPage(pageData(), { storage });
  const h = els.tripPanel.innerHTML;
  assert.match(h, /甲公園/);
  assert.match(h, /這個景點已下架/);
  assert.match(h, /丙海灘/);
  assert.match(h, /c-green/); // 甲公園第 1 天綠色
  assert.equal(els.tripCount.textContent, '3');
});

test('TR-26 網頁：出發日選明天，第 3 天寫「還沒有預報」、灰色', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-20', days: [[], [], ['Attraction_379000000A_000001']] }) };
  const { els } = await runPage(pageData(), { storage });
  assert.match(els.tripPanel.innerHTML, /還沒有預報/);
  assert.match(els.tripPanel.innerHTML, /c-gray/);
});

test('TR-27 網頁：加入行程送 add_to_trip（景點名稱、第幾天），並存進 localStorage', async () => {
  const gtag = gaSpy();
  const { rec, storage } = await runPage(pageData(), { gtag });
  const m = rec.markers.find((x) => x.opts.title.startsWith('乙老街'));
  m.handlers.click();
  assert.match(rec.popupHtml, /加入行程/);
  click(rec, 'data-trip-add', { tripAdd: '1' });
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'add_to_trip')), ['event', 'add_to_trip', { spot_name: '乙老街', day: 2 }]);
  assert.deepEqual(JSON.parse(storage.trip).days, [[], ['Attraction_379000000A_000002'], []]);
  // 已經在行程裡：資訊框的按鈕寫「已在第 2 天」
  assert.match(rec.popupHtml, /已在第 2 天/);
});

test('TR-28 網頁：打開分享網址看到分享的行程；壞掉的網址提示打不開、網頁照常', async () => {
  const shared = '?trip=20261119.379000000A_000001~-Top190_008';
  const { els } = await runPage(pageData(), { url: 'https://weatherway.good-picks.com/' + shared });
  assert.match(els.tripPanel.innerHTML, /這是別人分享的行程（1 天、2 個景點）/);
  assert.match(els.tripPanel.innerHTML, /存成我的行程/);
  assert.match(els.tripPanel.innerHTML, /只看看/);
  const bad = await runPage(pageData(), { url: 'https://weatherway.good-picks.com/?trip=亂碼' });
  assert.ok(bad.rec.markers.length > 0);
  assert.match(bad.els.tripPanel.innerHTML, /這個分享連結打不開/);
});

test('TR-29 網頁：自己已經有行程時，存成我的行程要先確認才蓋掉；送 open_shared_trip', async () => {
  const gtag = gaSpy();
  const mine = JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000002'], [], []] });
  const storage = { trip: mine };
  const { els, rec } = await runPage(pageData(), { storage, gtag, url: 'https://weatherway.good-picks.com/?trip=20261119.379000000A_000001' });
  click(rec, 'data-trip-act', { tripAct: 'save-shared' });
  assert.equal(storage.trip, mine, '還沒確認，不能蓋掉');
  assert.match(els.tripPanel.innerHTML, /要用分享的行程蓋掉/);
  click(rec, 'data-trip-act', { tripAct: 'confirm-overwrite' });
  assert.deepEqual(JSON.parse(storage.trip).days, [['Attraction_379000000A_000001'], [], []]);
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'open_shared_trip')), ['event', 'open_shared_trip', { days: 1, spot_count: 1, saved: true }]);
  assert.doesNotMatch(els.tripPanel.innerHTML, /這是別人分享的行程/);
});

test('TR-30 網頁：自己沒有行程時直接存；按「只看看」送 saved=false、不改自己的行程', async () => {
  const gtag = gaSpy();
  const storage = {};
  const r = await runPage(pageData(), { storage, gtag, url: 'https://weatherway.good-picks.com/?trip=20261119.379000000A_000001' });
  click(r.rec, 'data-trip-act', { tripAct: 'save-shared' });
  assert.deepEqual(JSON.parse(storage.trip).days, [['Attraction_379000000A_000001'], [], []]);
  const g2 = gaSpy();
  const s2 = {};
  const r2 = await runPage(pageData(), { storage: s2, gtag: g2, url: 'https://weatherway.good-picks.com/?trip=20261119.379000000A_000001' });
  click(r2.rec, 'data-trip-act', { tripAct: 'view-only' });
  assert.equal(s2.trip, undefined);
  // 只看看還可能改存：離開網頁時才送 saved=false
  assert.equal(g2.calls.filter((c) => c[1] === 'open_shared_trip').length, 0);
  r2.rec.winOn.pagehide();
  assert.deepEqual(json(g2.calls.filter((c) => c[1] === 'open_shared_trip')), [['event', 'open_shared_trip', { days: 1, spot_count: 1, saved: false }]]);
});

test('TR-31 網頁：分享送 share_trip，網址用正式網址；這天的路線送 click_trip_route', async () => {
  const gtag = gaSpy();
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000001', 'Top190_008'], [], ['Attraction_379000000A_000002']] }) };
  const { els, rec } = await runPage(pageData(), { storage, gtag });
  click(rec, 'data-trip-act', { tripAct: 'share' });
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'share_trip')), ['event', 'share_trip', { days: 3, spot_count: 3 }]);
  assert.match(els.tripPanel.innerHTML, /https:\/\/weatherway\.good-picks\.com\/\?trip=20261119\.379000000A_000001~-Top190_008\.\.379000000A_000002/);
  assert.match(els.tripPanel.innerHTML, /這天的路線/);
  click(rec, 'data-trip-route', { tripRoute: '0' });
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'click_trip_route')), ['event', 'click_trip_route', { day: 1, spot_count: 2 }]);
});

test('TR-32 網頁：清空行程要在面板裡按確認，不用瀏覽器跳窗', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000001'], [], []] }) };
  const { els, rec } = await runPage(pageData(), { storage });
  click(rec, 'data-trip-act', { tripAct: 'clear' });
  assert.match(els.tripPanel.innerHTML, /確定清空/);
  assert.equal(JSON.parse(storage.trip).days[0].length, 1, '還沒確認');
  click(rec, 'data-trip-act', { tripAct: 'confirm-clear' });
  assert.deepEqual(JSON.parse(storage.trip).days, [[], [], []]);
  assert.equal(els.tripCount.textContent, '0');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /confirm\(/);
});

test('TR-33 網頁：行程面板裡上移、換天、刪除', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000001', 'Attraction_379000000A_000002'], [], []] }) };
  const { rec } = await runPage(pageData(), { storage });
  click(rec, 'data-trip-item', { tripItem: 'Attraction_379000000A_000002', tripOp: 'up' });
  assert.deepEqual(JSON.parse(storage.trip).days[0], ['Attraction_379000000A_000002', 'Attraction_379000000A_000001']);
  click(rec, 'data-trip-item', { tripItem: 'Attraction_379000000A_000001', tripOp: 'day2' });
  assert.deepEqual(JSON.parse(storage.trip).days, [['Attraction_379000000A_000002'], [], ['Attraction_379000000A_000001']]);
  click(rec, 'data-trip-item', { tripItem: 'Attraction_379000000A_000002', tripOp: 'remove' });
  assert.deepEqual(JSON.parse(storage.trip).days, [[], [], ['Attraction_379000000A_000001']]);
});

test('TR-34 網頁：點行程裡的景點，地圖移過去並打開資訊框', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Top190_008'], [], []] }) };
  const { rec } = await runPage(pageData(), { storage });
  rec.calls.length = 0;
  click(rec, 'data-trip-goto', { tripGoto: 'Top190_008' });
  assert.ok(rec.calls.includes('setView'));
  assert.match(rec.popupHtml, /丙海灘/);
});

test('TR-35 網頁：lib/trip.js 沒載到時（VM 同步程式還沒更新），地圖照常運作，「我的行程」不出現', async () => {
  const { els, rec } = await runPage(pageData(), { skipLibs: ['trip.js'] });
  assert.ok(rec.markers.length > 0);
  assert.equal(els.tripToggle.hidden, true);
  rec.markers[0].handlers.click();
  assert.doesNotMatch(rec.popupHtml, /加入行程/);
  assert.match(rec.popupHtml, /用 Google 地圖規劃路線/);
});

test('TR-36 網站要放 lib/trip.js：GitHub Pages（build-site.sh）和 VM（sync.sh）都有複製', () => {
  for (const f of ['scripts/build-site.sh', 'deploy/vm/sync.sh']) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /lib\/trip\.js/, f);
});

test('TR-37 網頁：行程的按鈕處理完要擋住點擊往下傳（不然 Leaflet 會把換過內容的資訊框當成點地圖而關掉）', async () => {
  const { rec } = await runPage(pageData());
  rec.markers[0].handlers.click();
  let stopped = 0;
  const ev = (attr, ds) => ({ stopPropagation() { stopped++; }, target: { closest: (sel) => (sel === `[${attr}]` ? { dataset: ds } : null) } });
  rec.docOn.click(ev('data-trip-pick', { tripPick: 'x' }));
  rec.docOn.click(ev('data-trip-add', { tripAdd: '0' }));
  assert.equal(stopped, 2);
  // 不是行程的按鈕（例如規劃路線）照舊往下傳
  rec.docOn.click({ stopPropagation() { stopped++; }, target: { closest: (sel) => (sel === 'a.route' ? {} : null) } });
  assert.equal(stopped, 2);
});

// ---------- 檢查 agent 找到、主 agent 重現過的問題 ----------

test('TR-38 按過分享以後再改行程：面板上的分享網址跟著更新（不然複製到舊行程）', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000001', 'Attraction_379000000A_000002'], [], []] }) };
  const { els, rec } = await runPage(pageData(), { storage });
  click(rec, 'data-trip-act', { tripAct: 'share' });
  click(rec, 'data-trip-item', { tripItem: 'Attraction_379000000A_000001', tripOp: 'remove' });
  assert.match(els.tripPanel.innerHTML, /\?trip=20261119\.379000000A_000002"/);
  assert.doesNotMatch(els.tripPanel.innerHTML, /379000000A_000001/);
});

test('TR-39 存的出發日已經過了：過去的天寫「這天已經過了」，面板寫出目前的出發日', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-17', days: [['Attraction_379000000A_000001'], [], ['Top190_008']] }) };
  const { els } = await runPage(pageData(), { storage });
  const h = els.tripPanel.innerHTML;
  assert.match(h, /這天已經過了/);
  assert.match(h, /目前的出發日 11\/17（二）已經過了/);
  assert.match(h, /可能會下雨/); // 第 3 天 = 11/19 在預報裡
});

test('TR-40 手機：行程面板開著時點地圖上的景點，行程面板收起、底部景點資訊看得到', async () => {
  const { els, rec } = await runPage(pageData(), { narrow: true });
  els.tripToggle.onclick();
  assert.equal(els.tripPanel.hidden, false);
  rec.markers[0].handlers.click();
  assert.equal(els.sheet.hidden, false);
  assert.equal(els.tripPanel.hidden, true);
});

test('TR-41 open_shared_trip 一次造訪只送一筆：只看看再存送 saved=true；沒按任何按鈕就離開送 saved=false', async () => {
  const url = 'https://weatherway.good-picks.com/?trip=20261119.379000000A_000001';
  const g = gaSpy();
  const r = await runPage(pageData(), { storage: {}, gtag: g, url });
  click(r.rec, 'data-trip-act', { tripAct: 'view-only' });
  click(r.rec, 'data-trip-act', { tripAct: 'save-shared' });
  r.rec.winOn.pagehide();
  assert.deepEqual(json(g.calls.filter((c) => c[1] === 'open_shared_trip')), [['event', 'open_shared_trip', { days: 1, spot_count: 1, saved: true }]]);
  const g2 = gaSpy();
  const r2 = await runPage(pageData(), { storage: {}, gtag: g2, url });
  r2.rec.winOn.pagehide();
  assert.deepEqual(json(g2.calls.filter((c) => c[1] === 'open_shared_trip')), [['event', 'open_shared_trip', { days: 1, spot_count: 1, saved: false }]]);
  // 沒有打開分享網址：離開時不送
  const g3 = gaSpy();
  const r3 = await runPage(pageData(), { storage: {}, gtag: g3 });
  if (r3.rec.winOn.pagehide) r3.rec.winOn.pagehide();
  assert.equal(g3.calls.filter((c) => c[1] === 'open_shared_trip').length, 0);
});

test('TR-42 存檔原本壞掉、但瀏覽器存得進去：改過行程存成功以後，「存不了」的提示拿掉', async () => {
  const storage = { trip: '{壞掉' };
  const { els, rec } = await runPage(pageData(), { storage });
  assert.match(els.tripPanel.innerHTML, /這個瀏覽器存不了行程/);
  rec.markers[0].handlers.click();
  click(rec, 'data-trip-add', { tripAdd: '0' });
  assert.equal(JSON.parse(storage.trip).days[0].length, 1);
  assert.doesNotMatch(els.tripPanel.innerHTML, /這個瀏覽器存不了行程/);
});

test('TR-43 分段連結的 click_trip_route 送的是那一段的景點數', async () => {
  const gtag = gaSpy();
  const ids5 = ['Attraction_379000000A_000001', 'Attraction_379000000A_000002', 'Top190_008'];
  const data = pageData();
  for (let i = 4; i <= 5; i++) data.spots.push({ ...data.spots[0], id: 'Attraction_379000000A_00000' + i, name: '點' + i, lat: 25 + i / 100 });
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [[...ids5, 'Attraction_379000000A_000004', 'Attraction_379000000A_000005'], [], []] }) };
  const { els, rec } = await runPage(data, { storage, gtag, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148' });
  assert.match(els.tripPanel.innerHTML, /data-trip-route="0" data-trip-count="1"[^>]*>後半段/);
  click(rec, 'data-trip-route', { tripRoute: '0', tripCount: '1' });
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'click_trip_route')), ['event', 'click_trip_route', { day: 1, spot_count: 1 }]);
});

// ---------- 第 2 輪檢查找到、主 agent 重現過的問題 ----------

test('TR-44 兩個分頁：另一個分頁存了行程（storage 事件），這個分頁跟著換，再改也不會蓋掉', async () => {
  const storage = {};
  const { els, rec } = await runPage(pageData(), { storage });
  storage.trip = JSON.stringify({ start: '2026-11-19', days: [['Top190_008'], [], []] });
  rec.winOn.storage({ key: 'trip' });
  assert.equal(els.tripCount.textContent, '1');
  rec.markers.find((m) => m.opts.title.startsWith('甲公園')).handlers.click();
  click(rec, 'data-trip-add', { tripAdd: '0' });
  assert.deepEqual(JSON.parse(storage.trip).days[0], ['Top190_008', 'Attraction_379000000A_000001']);
});

test('TR-45 看別人分享的行程時，資訊框不出現「加入行程」（不然改到看不到的自己的行程）', async () => {
  const storage = {};
  const { rec } = await runPage(pageData(), { storage, url: 'https://weatherway.good-picks.com/?trip=20261119.379000000A_000001' });
  rec.markers[0].handlers.click();
  assert.doesNotMatch(rec.popupHtml, /加入行程|已在第/);
  // 就算硬送一個加入的點擊，也不會改到自己的行程
  const before = JSON.stringify(storage);
  click(rec, 'data-trip-add', { tripAdd: '0' });
  assert.equal(JSON.stringify(storage), before);
  // 存成自己的行程以後就有了
  click(rec, 'data-trip-act', { tripAct: 'save-shared' });
  assert.match(rec.popupHtml, /加入行程|已在第/);
});

test('TR-46 按了清空但沒確認，行程改過以後確認就收掉', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000001'], [], []] }) };
  const { els, rec } = await runPage(pageData(), { storage });
  click(rec, 'data-trip-act', { tripAct: 'clear' });
  click(rec, 'data-trip-item', { tripItem: 'Attraction_379000000A_000001', tripOp: 'remove' });
  rec.markers.find((m) => m.opts.title.startsWith('乙老街')).handlers.click();
  click(rec, 'data-trip-add', { tripAdd: '0' });
  assert.doesNotMatch(els.tripPanel.innerHTML, /確定清空/);
  assert.match(els.tripPanel.innerHTML, /分享行程/);
});

test('TR-47 離開網頁又按上一頁回來（bfcache）再存：算新的一次造訪，送 saved=true', async () => {
  const g = gaSpy();
  const r = await runPage(pageData(), { storage: {}, gtag: g, url: 'https://weatherway.good-picks.com/?trip=20261119.379000000A_000001' });
  r.rec.winOn.pagehide();
  r.rec.winOn.pageshow({ persisted: true });
  click(r.rec, 'data-trip-act', { tripAct: 'save-shared' });
  assert.deepEqual(json(g.calls.filter((c) => c[1] === 'open_shared_trip').map((c) => c[2].saved)), [false, true]);
});

test('TR-48 空的行程不留過期的出發日：打開時、清空後、刪到 0 個再加，都從今天開始', async () => {
  const storage = { trip: JSON.stringify({ start: '2026-11-12', days: [[], [], []] }) };
  const { rec } = await runPage(pageData(), { storage });
  rec.markers[0].handlers.click();
  click(rec, 'data-trip-add', { tripAdd: '0' });
  assert.equal(JSON.parse(storage.trip).start, '2026-11-19');
  const s2 = { trip: JSON.stringify({ start: '2026-11-12', days: [['Attraction_379000000A_000001'], [], []] }) };
  const r2 = await runPage(pageData(), { storage: s2 });
  click(r2.rec, 'data-trip-item', { tripItem: 'Attraction_379000000A_000001', tripOp: 'remove' });
  r2.rec.markers[0].handlers.click();
  click(r2.rec, 'data-trip-add', { tripAdd: '0' });
  assert.equal(JSON.parse(s2.trip).start, '2026-11-19');
  const s3 = { trip: JSON.stringify({ start: '2026-11-12', days: [['Attraction_379000000A_000001'], [], []] }) };
  const r3 = await runPage(pageData(), { storage: s3 });
  click(r3.rec, 'data-trip-act', { tripAct: 'clear' });
  click(r3.rec, 'data-trip-act', { tripAct: 'confirm-clear' });
  assert.equal(JSON.parse(s3.trip).start, '2026-11-19');
});
