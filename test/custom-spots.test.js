// 旅遊天氣景點地圖：自訂景點（卡片 8KzHDkxS 自訂景點 1/3：貼座標加自訂景點，地圖上看得到天氣，可以刪）
// 規格：docs/specs/2026-11-29-custom-spots-design.md
// 跑法：在 travel-weather-map 資料夾裡跑 `node --test`
// 前半段測 lib/custom-spots.js（只算、只組字）；後半段用 _page.js 跑整個網頁。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runPage } from './_page.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (x) => JSON.parse(JSON.stringify(x));

function loadLib() {
  const ctx = {};
  for (const f of ['drive-time.js', 'custom-spots.js']) vm.runInNewContext(fs.readFileSync(path.join(root, 'lib', f), 'utf8'), ctx);
  return ctx;
}
const { CustomSpots: C } = loadLib();

// 假的車程索引：只有花蓮縣壽豐鄉、台北市萬華區兩個鄉鎮的代表點
const INDEX = {
  spots: [],
  counties: [
    { name: '花蓮縣', file: 'c17.js', towns: ['壽豐鄉', '吉安鄉'], points: [[23.872007, 121.500738], [23.97477, 121.55554]] },
    { name: '台北市', file: 'c01.js', towns: ['萬華區'], points: [[25.036715, 121.491618]] },
  ],
};

// ---------- 讀座標 ----------

test('CS-1 讀座標：半形、全形逗號、空白、負號都認得', () => {
  for (const s of ['23.8801, 121.5912', '23.8801,121.5912', '23.8801，121.5912', ' 23.8801 ,  121.5912 ', '23.8801 121.5912']) {
    assert.deepEqual(json(C.parsePosition(s)), { ok: true, lat: 23.8801, lng: 121.5912, input: 'coords' }, s);
  }
  assert.deepEqual(json(C.parsePosition('-33.85, 151.2')), { ok: true, lat: -33.85, lng: 151.2, input: 'coords' });
});

test('CS-2 讀座標：亂打、超出範圍、空白回報讀不到', () => {
  for (const s of ['', '   ', '理想大地', '23.88', '95, 121', '23, 200', 'abc, def', '1,2,3']) {
    assert.equal(C.parsePosition(s).ok, false, s);
    assert.equal(C.parsePosition(s).reason, 'bad', s);
  }
  assert.equal(C.BAD_TEXT, '讀不到位置，請貼座標或電腦版 Google 地圖網址');
});

test('CS-3 對鄉鎮：30 公里內找最近的鄉鎮；台灣以外回 null', () => {
  assert.deepEqual(json(C.locate(INDEX, 23.8801, 121.5912)), { county: '花蓮縣', town: '壽豐鄉' });
  assert.equal(C.locate(INDEX, 35.68, 139.76), null); // 東京
  assert.equal(C.locate(null, 23.88, 121.59), null);
  assert.equal(C.OUTSIDE_TEXT, '這個座標不在台灣');
  assert.equal(C.foundText({ county: '花蓮縣', town: '壽豐鄉' }, 23.8801, 121.5912), '已讀到：花蓮縣壽豐鄉（23.8801, 121.5912）');
});

// ---------- 存放 ----------

const rec = (n, extra = {}) => ({ id: 'Custom_' + (1000 + n), name: '點' + n, lat: 23 + n / 1000, lng: 121, county: '花蓮縣', town: '壽豐鄉', weatherFit: '好天氣才去', addedAt: '2026-11-29T10:00:00Z', ...extra });
const mem = (init = {}) => { const store = { ...init }; return { store, getItem: (k) => store[k] ?? null, setItem(k, v) { store[k] = String(v); } }; };

test('CS-4 存了再讀回來一樣；沒存過是空的', () => {
  const ls = mem();
  assert.equal(C.save(ls, [rec(1), rec(2)]), true);
  assert.ok(ls.store[C.STORAGE_KEY].includes('Custom_1001'));
  assert.deepEqual(json(C.load(ls)), { ok: true, spots: [rec(1), rec(2)] });
  assert.deepEqual(json(C.load(mem())), { ok: true, spots: [] });
  assert.equal(C.STORAGE_KEY, 'customSpots');
});

test('CS-5 localStorage 不能用或整份壞掉：不丟錯，回報存不了；壞掉的單筆跳過', () => {
  const boom = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };
  assert.deepEqual(json(C.load(boom)), { ok: false, spots: [] });
  assert.equal(C.save(boom, [rec(1)]), false);
  assert.deepEqual(json(C.load(undefined)), { ok: false, spots: [] });
  assert.deepEqual(json(C.load(mem({ customSpots: '{壞掉' }))), { ok: false, spots: [] });
  assert.deepEqual(json(C.load(mem({ customSpots: '"字串"' }))), { ok: false, spots: [] });
  const mixed = JSON.stringify([rec(1), { id: 'Attraction_X', name: 'x' }, rec(2, { lat: 'abc' }), rec(3, { name: '' }), rec(4, { weatherFit: '亂寫' }), null, rec(5)]);
  assert.deepEqual(json(C.load(mem({ customSpots: mixed })).spots.map((s) => s.id)), ['Custom_1001', 'Custom_1005']);
  assert.equal(C.STORAGE_FAIL_TEXT, '這個瀏覽器存不了自訂景點');
});

test('CS-6 最多 50 個：第 51 個加不進去', () => {
  let list = [];
  for (let i = 1; i <= 50; i++) list = C.add(list, rec(i)).list;
  assert.equal(list.length, 50);
  const r = C.add(list, rec(51));
  assert.equal(r.error, 'full');
  assert.equal(r.list.length, 50);
  assert.equal(C.MAX, 50);
  assert.equal(C.FULL_TEXT, '最多 50 個自訂景點，先刪掉一個再加');
});

test('CS-7 同一個位置（小數點後 4 位一樣）不重複加，告訴使用者已經加過哪一個', () => {
  const list = [rec(1, { lat: 23.88011, lng: 121.59119 })];
  const r = C.add(list, rec(2, { lat: 23.88012, lng: 121.59121 }));
  assert.equal(r.error, 'dup');
  assert.equal(r.existing.name, '點1');
  assert.equal(C.dupText(r.existing), '這個位置已經加過了：點1');
  assert.equal(C.add(list, rec(3, { lat: 23.89, lng: 121.59 })).list.length, 2);
});

test('CS-8 remove：拿掉那一筆；不在的不出錯；不改原本的陣列', () => {
  const list = [rec(1), rec(2)];
  assert.deepEqual(C.remove(list, 'Custom_1001').map((s) => s.id), ['Custom_1002']);
  assert.equal(C.remove(list, 'nope').length, 2);
  assert.equal(list.length, 2);
});

test('CS-9 makeRecord：編號 Custom_ 加數字；名稱去頭尾空白、最多 40 字；天氣適配只收三種', () => {
  const r = C.makeRecord({ name: '  理想大地  ', lat: 23.8801, lng: 121.5912, county: '花蓮縣', town: '壽豐鄉', weatherFit: '雨天備案', now: 1764403200000 });
  assert.deepEqual(json(r), { id: 'Custom_1764403200000', name: '理想大地', lat: 23.8801, lng: 121.5912, county: '花蓮縣', town: '壽豐鄉', weatherFit: '雨天備案', addedAt: '2025-11-29T08:00:00.000Z' });
  assert.match(r.id, /^[A-Za-z0-9_]+$/); // 行程的編號檢查（lib/trip.js 的 ID_RE）也過得了
  assert.equal(C.makeRecord({ name: 'x'.repeat(50), lat: 23, lng: 121, county: 'a', town: 'b', weatherFit: '好天氣才去', now: 1 }).name.length, 40);
  assert.equal(C.makeRecord({ name: 'x', lat: 23, lng: 121, county: 'a', town: 'b', weatherFit: '亂寫', now: 1 }).weatherFit, '好天氣才去');
});

test('CS-10 toSpot：變成地圖用的景點（第 1 層、沒有類型、標 custom），帶那個鄉鎮的預報；室內的畫成方形', () => {
  const towns = { '花蓮縣|壽豐鄉': [{ color: 'green' }] };
  const forecastFor = (county, town) => towns[county + '|' + town] || null;
  const s = C.toSpot(rec(1), forecastFor);
  assert.equal(s.layer, 1);
  assert.deepEqual(json(s.types), []);
  assert.equal(s.custom, true);
  assert.deepEqual(json(s.forecast), [{ color: 'green' }]);
  assert.equal(s.setting, '戶外');
  assert.equal(C.toSpot(rec(2, { weatherFit: '雨天備案' }), forecastFor).setting, '室內');
  assert.equal(C.toSpot(rec(3, { county: '火星縣' }), forecastFor).forecast, null);
});

test('CS-11 GA add_custom_spot 的參數：名稱、縣市、鄉鎮、天氣適配、輸入方式；不送座標', () => {
  assert.deepEqual(json(C.gaParams(rec(1), 'coords')), { spot_name: '點1', county: '花蓮縣', town: '壽豐鄉', weather_fit: '好天氣才去', input: 'coords' });
});

// ---------- 整個網頁 ----------

const day = (date, color) => ({ date, color, maxPop: 10, slots: [], minAT: 15, cold: false });
const DAYS = ['2026-11-19', '2026-11-20', '2026-11-21'];
function pageData() {
  return {
    generatedAt: '2026-11-19T00:00:00Z', source: 'fixture', days: DAYS,
    spots: [
      { id: 'Attraction_379000000A_000001', name: '甲公園', county: '台北市', town: '萬華區', lat: 25.03, lng: 121.5, types: ['公園運動'], weatherFit: '好天氣才去', forecast: DAYS.map((d) => day(d, 'green')) },
      { id: 'Attraction_379000000A_000002', name: '鯉魚潭風景區', county: '花蓮縣', town: '壽豐鄉', lat: 23.93, lng: 121.5, types: ['水域溫泉'], weatherFit: '好天氣才去', forecast: DAYS.map((d) => day(d, 'red')) },
    ],
  };
}
// 車程索引（入口要靠它對鄉鎮）；車程只算了甲公園（萬華區出發 20 分鐘）
function drive() {
  return {
    index: { ...INDEX, spots: ['台北市|甲公園', '花蓮縣|鯉魚潭風景區'] },
    times: { 台北市: { 萬華區: [20, null] } },
  };
}
const gaSpy = () => { const calls = []; const f = (...a) => calls.push(a); f.calls = calls; return f; };
const click = (rec, attr, ds = {}) => {
  let stopped = false;
  rec.docOn.click({ stopPropagation() { stopped = true; }, target: { closest: (sel) => (sel === `[${attr}]` ? { dataset: ds } : null) } });
  return stopped;
};
async function addCustom(r, { name = '理想大地', pos = '23.8801, 121.5912', fit = '好天氣才去' } = {}) {
  r.els.customOpen.onclick();
  r.els.customName.value = name;
  r.els.customName.oninput();
  r.els.customPos.value = pos;
  r.els.customPos.oninput();
  // 假 DOM 的元素要等網頁用到才會有：先放一個，網頁讀得到選的值
  r.els.customFit = Object.assign(r.els.customFit || {}, { value: fit });
  r.els.customAdd.onclick();
}
const custom = (storage) => JSON.parse(storage.customSpots || '[]');

test('CS-12 網頁：入口常駐在搜尋框下方；車程索引沒載到時不顯示', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  assert.equal(r.els.customOpen.hidden, false);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /id="customOpen"[^>]*>加自訂景點</);
  const r2 = await runPage(pageData());
  assert.equal(r2.els.customOpen.hidden, true);
});

test('CS-13 網頁：搜不到時多一行「從 Google 地圖加進來」，打開表單、名稱帶入剛搜的字', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.search.value = '理想大地';
  r.els.search.oninput({});
  assert.match(r.els.searchResults.innerHTML, /找不到符合的景點/);
  assert.match(r.els.searchResults.innerHTML, /data-custom-open[^>]*>從 Google 地圖加進來/);
  click(r.rec, 'data-custom-open');
  assert.equal(r.els.customForm.hidden, false);
  assert.equal(r.els.customName.value, '理想大地');
  // 第 1 層引導：位置那格的提示字
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /id="customPos"[^>]*placeholder="貼上 Google 地圖網址或座標，例如 23\.88, 121\.59"/);
});

test('CS-14 網頁：貼座標馬上顯示讀到哪裡；讀到之前「加入」是灰的；台灣以外、亂打都說原因', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customName.value = '理想大地';
  r.els.customName.oninput();
  assert.equal(r.els.customAdd.disabled, true);
  r.els.customPos.value = '35.68, 139.76';
  r.els.customPos.oninput();
  assert.equal(r.els.customPosNote.textContent, '這個座標不在台灣');
  assert.equal(r.els.customAdd.disabled, true);
  r.els.customPos.value = '亂打';
  r.els.customPos.oninput();
  assert.equal(r.els.customPosNote.textContent, '讀不到位置，請貼座標或電腦版 Google 地圖網址');
  r.els.customPos.value = '23.8801, 121.5912';
  r.els.customPos.oninput();
  assert.equal(r.els.customPosNote.textContent, '已讀到：花蓮縣壽豐鄉（23.8801, 121.5912）');
  assert.equal(r.els.customAdd.disabled, false);
  // 名稱是空的也不能加
  r.els.customName.value = '  ';
  r.els.customName.oninput();
  assert.equal(r.els.customAdd.disabled, true);
});

test('CS-15 網頁：加入以後存進 localStorage、地圖上畫出來、帶壽豐鄉的天氣、打開資訊框標「自訂景點」，送 add_custom_spot', async () => {
  const storage = {};
  const gtag = gaSpy();
  const r = await runPage(pageData(), { drive: drive(), storage, gtag });
  const before = r.rec.markers.length;
  await addCustom(r);
  const saved = custom(storage);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, '理想大地');
  assert.equal(saved[0].town, '壽豐鄉');
  assert.match(saved[0].id, /^Custom_\d+$/);
  assert.equal(r.els.customForm.hidden, true);
  assert.equal(r.rec.markers.length, before + 1);
  const m = r.rec.markers.find((x) => x.opts.title.startsWith('理想大地'));
  assert.match(m.opts.icon.html, /c-red/); // 壽豐鄉的預報（跟鯉魚潭同一個鄉鎮）
  assert.match(r.rec.popupHtml, /理想大地/);
  assert.match(r.rec.popupHtml, /<span>自訂景點<\/span>/);
  assert.deepEqual(json(gtag.calls.find((c) => c[1] === 'add_custom_spot')), ['event', 'add_custom_spot', { spot_name: '理想大地', county: '花蓮縣', town: '壽豐鄉', weather_fit: '好天氣才去', input: 'coords' }]);
});

test('CS-16 網頁：重新打開網頁，自訂景點還在；搜尋找得到', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地', lat: 23.8801, lng: 121.5912 })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  assert.ok(r.rec.markers.some((x) => x.opts.title.startsWith('理想大地')));
  r.els.search.value = '理想';
  r.els.search.oninput({});
  assert.match(r.els.searchResults.innerHTML, /data-goto="Custom_1001"/);
});

test('CS-17 網頁：localStorage 不能用時網頁照常，表單提示存不了', async () => {
  const r = await runPage(pageData(), { drive: drive(), storage: 'broken' });
  assert.ok(r.rec.markers.length > 0);
  r.els.customOpen.onclick();
  assert.equal(r.els.customMsg.textContent, '這個瀏覽器存不了自訂景點');
});

test('CS-18 網頁：滿 50 個、重複位置都在表單裡提示，不加', async () => {
  const fifty = Array.from({ length: 50 }, (_, i) => rec(i + 1));
  const storage = { customSpots: JSON.stringify(fifty) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  await addCustom(r, { pos: '23.95, 121.55' }); // 吉安鄉附近，讀得到位置
  assert.equal(custom(storage).length, 50);
  assert.equal(r.els.customMsg.textContent, '最多 50 個自訂景點，先刪掉一個再加');
  const s2 = { customSpots: JSON.stringify([rec(1, { name: '理想大地', lat: 23.8801, lng: 121.5912 })]) };
  const r2 = await runPage(pageData(), { drive: drive(), storage: s2 });
  await addCustom(r2, { name: '另一個名字' });
  assert.equal(custom(s2).length, 1);
  assert.equal(r2.els.customMsg.textContent, '這個位置已經加過了：理想大地');
});

test('CS-19 網頁：類型篩選不篩掉自訂景點；天氣適配和「只留自然戶外景點」照戶外／室內', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '戶外點', weatherFit: '好天氣才去' }), rec(2, { name: '室內點', lat: 23.9, weatherFit: '雨天備案' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  const has = (n) => r.rec.markers.some((x) => x.opts.title.startsWith(n));
  // 類型全部取消勾：觀光署的景點都不見，自訂景點還在
  r.els.typeFilters.children.forEach((l) => { l.children[0].checked = false; });
  r.els.typeFilters.children[0].children[0].onchange();
  assert.equal(has('甲公園'), false);
  assert.equal(has('戶外點') && has('室內點'), true);
  r.els.typeFilters.children.forEach((l) => { l.children[0].checked = true; });
  // 只留自然戶外：室內點不見
  r.els.hideIndoor.checked = true;
  r.els.hideIndoor.onchange();
  assert.equal(has('戶外點'), true);
  assert.equal(has('室內點'), false);
  r.els.hideIndoor.checked = false;
  // 天氣適配取消「室內」：室內點不見
  const indoorBox = r.els.fitFilters.children.find((l) => l.children[0].value === '雨天備案').children[0];
  indoorBox.checked = false;
  indoorBox.onchange();
  assert.equal(has('室內點'), false);
  assert.equal(has('戶外點'), true);
  // 室內的畫成方形
  indoorBox.checked = true;
  indoorBox.onchange();
  assert.match(r.rec.markers.find((x) => x.opts.title.startsWith('室內點')).opts.icon.html, /indoor/);
});

test('CS-20 網頁：選了車程上限時自訂景點先不顯示（沒有算好的車程），提示寫在車程說明', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]), driveTime: JSON.stringify({ county: '台北市', town: '萬華區', limit: 60 }) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  await new Promise((res) => setTimeout(res, 0));
  await new Promise((res) => setTimeout(res, 0));
  assert.equal(r.rec.markers.some((x) => x.opts.title.startsWith('理想大地')), false);
  assert.equal(r.rec.markers.some((x) => x.opts.title.startsWith('甲公園')), true);
  assert.match(r.els.driveNote.textContent, /其他景點選了車程上限時先不顯示/);
});

test('CS-21 網頁：自訂景點不算進最上面的摘要（摘要只算熱門景點）', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地', town: '壽豐鄉' })]) };
  const data = pageData();
  data.spots[1].forecast = DAYS.map((d) => day(d, 'green'));
  const r = await runPage(data, { drive: drive(), storage });
  assert.match(r.els.summary.textContent, /^2 個景點不太會下雨/);
});

test('CS-22 網頁：刪除要先在資訊框裡確認；確認後從地圖和 localStorage 拿掉；點擊不往下傳', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  assert.match(r.rec.popupHtml, /data-custom-del[^>]*>刪除這個自訂景點/);
  assert.equal(click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' }), true);
  assert.match(r.rec.popupHtml, /確定刪除/);
  assert.equal(custom(storage).length, 1, '還沒確認');
  click(r.rec, 'data-custom-del-yes', { customDelYes: 'Custom_1001' });
  assert.equal(custom(storage).length, 0);
  assert.equal(r.rec.markers.some((x) => x.opts.title.startsWith('理想大地')), false);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /confirm\(/);
});

test('CS-23 網頁：取消刪除，自訂景點留著', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  click(r.rec, 'data-custom-del-no', {});
  assert.doesNotMatch(r.rec.popupHtml, /確定刪除/);
  assert.equal(custom(storage).length, 1);
});

test('CS-24 網頁：點自訂景點送 select_spot、規劃路線送 click_route，名稱照送、帶 custom: true；觀光署景點不帶', async () => {
  const gtag = gaSpy();
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage, gtag });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  const sel = gtag.calls.find((c) => c[1] === 'select_spot');
  assert.equal(sel[2].spot_name, '理想大地');
  assert.equal(sel[2].custom, true);
  r.rec.docOn.click({ target: { closest: (s) => (s === 'a.route' ? {} : null) } });
  assert.equal(gtag.calls.find((c) => c[1] === 'click_route')[2].custom, true);
  r.rec.markers.find((x) => x.opts.title.startsWith('甲公園')).handlers.click();
  assert.equal('custom' in gtag.calls.filter((c) => c[1] === 'select_spot')[1][2], false);
});

test('CS-25 網站要放 lib/custom-spots.js：GitHub Pages（build-site.sh）和 VM（sync.sh）都有複製，網頁有載入', () => {
  for (const f of ['scripts/build-site.sh', 'deploy/vm/sync.sh']) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /lib\/custom-spots\.js/, f);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /<script src="lib\/custom-spots\.js"><\/script>/);
});

test('CS-26 網頁：lib/custom-spots.js 沒載到時（VM 同步程式還沒更新），地圖照常、入口不出現', async () => {
  const r = await runPage(pageData(), { drive: drive(), skipLibs: ['custom-spots.js'] });
  assert.ok(r.rec.markers.length > 0);
  assert.equal(r.els.customOpen.hidden, true);
});

// ---------- 檢查 agent 找到、主 agent 重現過的問題 ----------

test('CS-27 兩個分頁：另一個分頁加了自訂景點（storage 事件），這個分頁跟著換，再加也不會蓋掉', async () => {
  const storage = {};
  const r = await runPage(pageData(), { drive: drive(), storage });
  storage.customSpots = JSON.stringify([rec(1, { name: '別的分頁加的', lat: 23.95, lng: 121.55 })]);
  r.rec.winOn.storage({ key: 'customSpots' });
  assert.ok(r.rec.markers.some((x) => x.opts.title.startsWith('別的分頁加的')));
  await addCustom(r);
  assert.deepEqual(custom(storage).map((x) => x.name), ['別的分頁加的', '理想大地']);
});

test('CS-28 加入以後清掉搜尋字，新景點看得到；被篩選或車程上限藏起來時，表單留著並說明', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.search.value = 'lixiang';
  r.els.search.oninput({});
  click(r.rec, 'data-custom-open');
  await addCustom(r, { name: '理想大地' });
  assert.equal(r.els.search.value, '');
  assert.ok(r.rec.markers.some((x) => x.opts.title.startsWith('理想大地')));
  assert.match(r.rec.popupHtml, /理想大地/);
  // 天氣適配沒勾室內，加一個室內的
  const r2 = await runPage(pageData(), { drive: drive() });
  r2.els.fitFilters.children.find((l) => l.children[0].value === '雨天備案').children[0].checked = false;
  await addCustom(r2, { name: '室內點', fit: '雨天備案' });
  assert.equal(r2.els.customForm.hidden, false);
  assert.match(r2.els.customMsg.textContent, /已加入「室內點」，但被篩選條件藏起來了/);
});

test('CS-29 刪除自訂景點時，也從「我的行程」移除', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]), trip: JSON.stringify({ start: '2026-11-19', days: [['Custom_1001', 'Attraction_379000000A_000001'], [], []] }) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  click(r.rec, 'data-custom-del-yes', { customDelYes: 'Custom_1001' });
  assert.deepEqual(JSON.parse(storage.trip).days, [['Attraction_379000000A_000001'], [], []]);
  assert.equal(r.els.tripCount.textContent, '1');
  assert.doesNotMatch(r.els.tripPanel.innerHTML, /理想大地/);
});

test('CS-30 被擋下的訊息（重複、滿了），改了位置以後收掉', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地', lat: 23.8801, lng: 121.5912 })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  await addCustom(r, { name: '另一個' });
  assert.match(r.els.customMsg.textContent, /已經加過了/);
  r.els.customPos.value = '23.95, 121.55';
  r.els.customPos.oninput();
  assert.equal(r.els.customMsg.textContent, '');
});

test('CS-31 「確定刪除？」開著時關掉資訊框，再打開同一個景點，不會直接停在確認刪除', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  const m = () => r.rec.markers.find((x) => x.opts.title.startsWith('理想大地'));
  m().handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  r.rec.mapOn.popupclose();
  await new Promise((res) => setTimeout(res, 0));
  m().handlers.click();
  assert.doesNotMatch(r.rec.popupHtml, /確定刪除/);
});

test('CS-32 加入當下存不進 localStorage（讀得到、寫的時候丟錯）：馬上提示，表單留著', async () => {
  const r = await runPage(pageData(), { drive: drive(), storage: {}, writeFails: true });
  await addCustom(r);
  assert.equal(r.els.customForm.hidden, false);
  assert.match(r.els.customMsg.textContent, /這個瀏覽器存不了自訂景點/);
  assert.ok(r.rec.markers.some((x) => x.opts.title.startsWith('理想大地')), '這次打開還看得到');
});

test('CS-33 自訂景點跟同縣市的熱門景點同名：不拿那個熱門景點的車程，選了車程上限照樣不顯示', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '鯉魚潭風景區' })]), driveTime: JSON.stringify({ county: '台北市', town: '萬華區', limit: 300 }) };
  const d = drive();
  d.times.台北市.萬華區 = [20, 290];
  const r = await runPage(pageData(), { drive: d, storage });
  await new Promise((res) => setTimeout(res, 0));
  await new Promise((res) => setTimeout(res, 0));
  assert.equal(r.rec.markers.filter((x) => x.opts.title.startsWith('鯉魚潭風景區')).length, 1, '只有熱門景點那一個');
});

// ---------- 第 2 輪檢查找到、主 agent 重現過的問題 ----------

test('CS-34 位置對到的鄉鎮沒有天氣預報（那個鄉鎮沒有觀光署景點）：表單先說會是灰色', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customName.value = '吉安的店';
  r.els.customName.oninput();
  r.els.customPos.value = '23.97, 121.555'; // 吉安鄉：假預報裡沒有
  r.els.customPos.oninput();
  assert.equal(r.els.customPosNote.textContent, '已讀到：花蓮縣吉安鄉（23.97, 121.555）。這個鄉鎮目前沒有天氣預報，會顯示灰色。');
  assert.equal(r.els.customAdd.disabled, false, '還是可以加');
});

test('CS-35 手機：「確定刪除？」開著時景點被篩掉，再打開同一個景點不會停在確認刪除', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage, narrow: true });
  const m = () => r.rec.markers.find((x) => x.opts.title.startsWith('理想大地'));
  m().handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  r.els.search.value = '甲公園';
  r.els.search.oninput({});
  r.els.search.value = '';
  r.els.search.oninput({});
  m().handlers.click();
  assert.doesNotMatch(r.els.sheetBody.innerHTML, /確定刪除/);
  assert.match(r.els.sheetBody.innerHTML, /刪除這個自訂景點/);
});

test('CS-36 刪除時存不進 localStorage：提示重新整理後會回來', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '理想大地' })]) };
  const r = await runPage(pageData(), { drive: drive(), storage, writeFails: true });
  r.rec.markers.find((x) => x.opts.title.startsWith('理想大地')).handlers.click();
  click(r.rec, 'data-custom-del', { customDel: 'Custom_1001' });
  click(r.rec, 'data-custom-del-yes', { customDelYes: 'Custom_1001' });
  assert.equal(r.els.notice.hidden, false);
  assert.match(r.els.notice.textContent, /這個瀏覽器存不了自訂景點，重新整理後刪掉的景點會回來/);
});

// ---------- 第 3 輪檢查找到、Ray 2026-11-29 決定繼續修的 4 個問題 ----------

test('CS-37 縮到全台、點數到上限時，自訂景點排在最前面，不會最先被擠掉', () => {
  const ctx = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'lib', 'map-layers.js'), 'utf8'), ctx);
  const M = ctx.MapLayers;
  const hot = Array.from({ length: 5 }, (_, i) => ({ id: 'H' + i, layer: 1, richness: 3, x: i * 100 }));
  const mine = { id: 'Custom_1', layer: 1, custom: true, x: 999 };
  const placed = M.place([...hot, mine], (s) => ({ x: s.x, y: 0 }), { cap: 3, clusterPx: 1 });
  assert.ok(placed.groups.some((g) => g.lead.id === 'Custom_1'), '自訂景點有畫出來');
  assert.equal(M.rank([...hot, mine])[0].id, 'Custom_1');
});

test('CS-38 名稱照「字」截到 40 個，不會切在罕見字中間（切壞了之後點不開也刪不掉）', () => {
  const name = 'あ'.repeat(39) + '𠮷野家';
  const r = C.makeRecord({ name, lat: 23.88, lng: 121.59, county: '花蓮縣', town: '壽豐鄉', weatherFit: '好天氣才去', now: 1 });
  assert.equal(Array.from(r.name).length, 40);
  assert.equal(r.name.endsWith('𠮷'), true);
  assert.doesNotThrow(() => encodeURIComponent(r.name));
  // 已經存成壞掉的名稱（半個字）：讀進來時當壞資料跳過，不讓網頁之後點不開
  const bad = rec(1, { name: 'あ' + '\ud842' });
  assert.deepEqual(json(C.load(mem({ customSpots: JSON.stringify([bad, rec(2)]) })).spots.map((s) => s.id)), ['Custom_1002']);
});

test('CS-39 地圖上有灰色的自訂景點時，圖例的「沒資料」那格要出現', async () => {
  const storage = { customSpots: JSON.stringify([rec(1, { name: '吉安的店', town: '吉安鄉', lat: 23.97, lng: 121.555 })]) };
  const r = await runPage(pageData(), { drive: drive(), storage });
  assert.ok(r.rec.markers.some((x) => x.opts.title.startsWith('吉安的店') && /c-gray/.test(x.opts.icon.html)));
  assert.equal(r.els.legendGray.hidden, false);
});

test('CS-40 同名同鄉鎮的判斷不分「台」「臺」：兩邊的規劃路線都改用座標', async () => {
  const data = pageData();
  data.spots[0].county = '臺北市';
  const storage = { customSpots: JSON.stringify([rec(1, { name: '甲公園', county: '台北市', town: '萬華區', lat: 25.0301, lng: 121.5001 })]) };
  const r = await runPage(data, { drive: drive(), storage });
  r.rec.markers.find((x) => x.opts.title.startsWith('甲公園') && x.latlng[0] === 25.0301).handlers.click();
  assert.match(r.rec.popupHtml, /destination=25\.0301%2C121\.5001/);
});
