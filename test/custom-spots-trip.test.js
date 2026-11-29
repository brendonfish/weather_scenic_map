// 旅遊天氣景點地圖：自訂景點 3/3（卡片 NF37Vm6d）：自訂景點加進「我的行程」，朋友打開分享網址看到「分享者自訂的景點」
// 規格：docs/specs/2026-11-29-custom-spots-design.md 的「我的行程」和「GA4」
// 跑法：在 travel-weather-map 資料夾裡跑 `node --test`

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runPage } from './_page.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (x) => JSON.parse(JSON.stringify(x));

function loadTrip() {
  const ctx = {};
  for (const f of ['spot-view.js', 'trip.js']) vm.runInNewContext(fs.readFileSync(path.join(root, 'lib', f), 'utf8'), ctx);
  return ctx.Trip;
}
const T = loadTrip();

const DAYS = ['2026-11-19', '2026-11-20', '2026-11-21'];
const day = (date, color) => ({ date, color, maxPop: 10, slots: [], minAT: 15, cold: false });
function pageData() {
  return {
    generatedAt: '2026-11-19T00:00:00Z', source: 'fixture', days: DAYS,
    spots: [{ id: 'Attraction_379000000A_000002', name: '鯉魚潭風景區', county: '花蓮縣', town: '壽豐鄉', lat: 23.93, lng: 121.5, types: ['水域溫泉'], weatherFit: '好天氣才去', forecast: DAYS.map((d) => day(d, 'green')) }],
  };
}
const drive = () => ({
  index: { spots: ['花蓮縣|鯉魚潭風景區'], counties: [{ name: '花蓮縣', file: 'c17.js', towns: ['壽豐鄉'], points: [[23.872007, 121.500738]] }] },
  times: {},
});
const IDEAL = { id: 'Custom_1001', name: '理想大地', lat: 23.8801, lng: 121.5912, county: '花蓮縣', town: '壽豐鄉', weatherFit: '好天氣才去', addedAt: '2026-11-29T00:00:00Z' };
const gaSpy = () => { const calls = []; const f = (...a) => calls.push(a); f.calls = calls; return f; };
const click = (rec, attr, ds = {}) => rec.docOn.click({ stopPropagation() {}, target: { closest: (sel) => (sel === `[${attr}]` ? { dataset: ds } : null) } });

test('CT-1 自訂景點的資訊框有「加入行程」；加進去存回 localStorage，送 add_to_trip 帶 custom: true', async () => {
  const storage = { customSpots: JSON.stringify([IDEAL]) };
  const gtag = gaSpy();
  const r = await runPage(pageData(), { drive: drive(), storage, gtag });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  assert.match(r.rec.popupHtml, /加入行程/);
  click(r.rec, 'data-trip-add', { tripAdd: '0' });
  assert.deepEqual(JSON.parse(storage.trip).days[0], ['Custom_1001']);
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'add_to_trip')), ['event', 'add_to_trip', { spot_name: '理想大地', day: 1, custom: true }]);
  // 觀光署的景點不帶 custom
  r.rec.markers.find((x) => x.opts.title.startsWith('鯉魚潭')).handlers.click();
  click(r.rec, 'data-trip-add', { tripAdd: '0' });
  assert.equal('custom' in gtag.calls.filter((c) => c[1] === 'add_to_trip')[1][2], false);
});

test('CT-2 自己的行程裡：自訂景點照常顯示天氣顏色，「這天的路線」帶到它', async () => {
  const storage = { customSpots: JSON.stringify([IDEAL]), trip: JSON.stringify({ start: '2026-11-19', days: [['Attraction_379000000A_000002', 'Custom_1001'], [], []] }) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  const h = r.els.tripPanel.innerHTML;
  assert.match(h, /c-green"><\/i><button type="button" class="tp-name" data-trip-goto="Custom_1001">理想大地/);
  const route = decodeURIComponent(h.match(/data-trip-route="0"[^>]*href="([^"]+)"/)[1].replace(/&amp;/g, '&'));
  assert.match(route, /destination=理想大地 花蓮縣壽豐鄉/);
  assert.match(route, /waypoints=鯉魚潭風景區 花蓮縣壽豐鄉/);
});

test('CT-3 刪除自訂景點時，行程裡也一起移除（不留「已下架」）', async () => {
  const storage = { customSpots: JSON.stringify([IDEAL]), trip: JSON.stringify({ start: '2026-11-19', days: [['Custom_1001'], [], []] }) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  click(r.rec, 'data-custom-del-yes', { customDelYes: 'Custom_1001' });
  assert.deepEqual(JSON.parse(storage.trip).days, [[], [], []]);
  assert.doesNotMatch(r.els.tripPanel.innerHTML, /已下架|理想大地/);
});

test('CT-4 朋友打開含 Custom_ 編號的分享網址：那一站灰色、寫「分享者自訂的景點，你這邊看不到」，路線不帶它', async () => {
  const shared = 'https://weatherway.good-picks.com/?trip=20261119.-Custom_1001~379000000A_000002';
  const r = await runPage(pageData(), { drive: drive(), storage: {}, url: shared });
  const h = r.els.tripPanel.innerHTML;
  assert.match(h, /<i class="dot c-gray"><\/i><span class="tp-gone">分享者自訂的景點，你這邊看不到<\/span>/);
  assert.doesNotMatch(h, /這個景點已下架/);
  const route = decodeURIComponent(h.match(/data-trip-route="0"[^>]*href="([^"]+)"/)[1].replace(/&amp;/g, '&'));
  assert.match(route, /destination=鯉魚潭風景區/);
  assert.doesNotMatch(route, /waypoints/);
  // 觀光署找不到的編號照舊寫「已下架」
  const r2 = await runPage(pageData(), { drive: drive(), storage: {}, url: 'https://weatherway.good-picks.com/?trip=20261119.379000000A_999999' });
  assert.match(r2.els.tripPanel.innerHTML, /這個景點已下架/);
});

test('CT-5 分享網址只放編號：自訂景點的名稱、座標不會出現在網址', async () => {
  const storage = { customSpots: JSON.stringify([IDEAL]), trip: JSON.stringify({ start: '2026-11-19', days: [['Custom_1001'], [], []] }) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  click(r.rec, 'data-trip-act', { tripAct: 'share' });
  const url = r.els.tripPanel.innerHTML.match(/value="(https:\/\/weatherway[^"]+)"/)[1];
  assert.equal(url, 'https://weatherway.good-picks.com/?trip=20261119.-Custom_1001');
  assert.doesNotMatch(url, /23\.88|121\.59|%E7%90%86/);
});

test('CT-6 自己有這個自訂景點時，打開分享網址照常顯示名稱和天氣', async () => {
  const storage = { customSpots: JSON.stringify([IDEAL]) };
  const r = await runPage(pageData(), { drive: drive(), storage, url: 'https://weatherway.good-picks.com/?trip=20261119.-Custom_1001' });
  assert.match(r.els.tripPanel.innerHTML, /data-trip-goto="Custom_1001">理想大地/);
  assert.doesNotMatch(r.els.tripPanel.innerHTML, /分享者自訂的景點/);
});

test('CT-7 Trip：找不到的編號用哪句話；GA addToTrip 對自訂景點帶 custom', () => {
  assert.equal(T.missingText('Custom_1001'), '分享者自訂的景點，你這邊看不到');
  assert.equal(T.missingText('Attraction_X'), '這個景點已下架');
  assert.deepEqual(json(T.ga.addToTrip({ name: '理想大地', custom: true }, 0)), { spot_name: '理想大地', day: 1, custom: true });
  assert.deepEqual(json(T.ga.addToTrip({ name: '台北101' }, 1)), { spot_name: '台北101', day: 2 });
});

test('CT-8 看分享行程時刪掉自己的自訂景點：行程面板馬上重畫，那一站改成「分享者自訂的景點」、路線不帶', async () => {
  const storage = { customSpots: JSON.stringify([IDEAL]) };
  const r = await runPage(pageData(), { drive: drive(), storage, url: 'https://weatherway.good-picks.com/?trip=20261119.-Custom_1001~379000000A_000002' });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  click(r.rec, 'data-custom-del-yes', { customDelYes: 'Custom_1001' });
  const h = r.els.tripPanel.innerHTML;
  assert.match(h, /分享者自訂的景點，你這邊看不到/);
  const route = decodeURIComponent(h.match(/data-trip-route="0"[^>]*href="([^"]+)"/)[1].replace(/&amp;/g, '&'));
  assert.doesNotMatch(route, /理想大地/);
});

test('CT-9 新網頁配到舊版 lib/trip.js（沒有 missingText）：不丟錯，找不到的那一站照舊寫「已下架」', async () => {
  const stale = (f, src) => (f === 'trip.js' ? src + '\ndelete globalThis.Trip.missingText;' : src);
  const r = await runPage(pageData(), { drive: drive(), storage: {}, libSource: stale, url: 'https://weatherway.good-picks.com/?trip=20261119.-Custom_1001~379000000A_000002' });
  assert.match(r.els.tripPanel.innerHTML, /這個景點已下架/);
  assert.equal(r.els.tripPanel.hidden, false, '分享的行程面板照常打開（初始化沒有中斷）');
});
