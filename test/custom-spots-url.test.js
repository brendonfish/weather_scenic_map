// 旅遊天氣景點地圖：自訂景點 2/3（卡片 csFi7kV4）：貼電腦版 Google 地圖網址也能加，加上「怎麼拿？」說明和「開 Google 地圖找」
// 規格：docs/specs/2026-11-29-custom-spots-design.md 的「表單」和「讀位置的規則」
// 跑法：在 travel-weather-map 資料夾裡跑 `node --test`
// 測試用的 Google 地圖網址是照 Google 的格式自己組的，不連 Google。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runPage } from './_page.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (x) => JSON.parse(JSON.stringify(x));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function loadLib() {
  const ctx = {};
  for (const f of ['drive-time.js', 'custom-spots.js']) vm.runInNewContext(fs.readFileSync(path.join(root, 'lib', f), 'utf8'), ctx);
  return ctx.CustomSpots;
}
const C = loadLib();

const PLACE = 'https://www.google.com/maps/place/%E7%90%86%E6%83%B3%E5%A4%A7%E5%9C%B0%E6%B8%A1%E5%81%87%E9%A3%AF%E5%BA%97/@23.8795,121.5871,17z/data=!3m1!4b1!4m9!3m8!1s0x346f9f1:0x2b!5m2!4m1!1i2!8m2!3d23.8801!4d121.5912!16s%2Fg%2F1tf0';

// ---------- 讀網址 ----------

test('CU-1 長網址有 !3d!4d：用地點本身的位置（不是畫面中心 @），名稱從 /place/ 那段解碼', () => {
  assert.deepEqual(json(C.parsePosition(PLACE)), { ok: true, lat: 23.8801, lng: 121.5912, input: 'url', name: '理想大地渡假飯店' });
});

test('CU-2 長網址只有 @：用 @ 的座標；沒有 /place/ 就沒有名稱', () => {
  assert.deepEqual(json(C.parsePosition('https://www.google.com/maps/@23.88,121.59,15z')), { ok: true, lat: 23.88, lng: 121.59, input: 'url' });
  assert.deepEqual(json(C.parsePosition('https://www.google.com/maps/place/Ideal+Land+Resort/@23.88,121.59,15z')), { ok: true, lat: 23.88, lng: 121.59, input: 'url', name: 'Ideal Land Resort' });
});

test('CU-3 ?q=、?query= 的座標也接受；maps.google.com、google.com.tw 也認得', () => {
  for (const u of [
    'https://maps.google.com/?q=23.88,121.59',
    'https://www.google.com/maps/search/?api=1&query=23.88%2C121.59',
    'https://www.google.com.tw/maps/place/%E7%90%86%E6%83%B3%E5%A4%A7%E5%9C%B0/@23.88,121.59,15z',
    'https://www.google.com/maps?q=23.88,121.59&z=15',
  ]) {
    const r = C.parsePosition(u);
    assert.equal(r.ok, true, u);
    assert.equal(r.lat, 23.88, u);
    assert.equal(r.lng, 121.59, u);
    assert.equal(r.input, 'url', u);
  }
  assert.equal(C.parsePosition('https://www.google.com.tw/maps/place/%E7%90%86%E6%83%B3%E5%A4%A7%E5%9C%B0/@23.88,121.59,15z').name, '理想大地');
});

test('CU-4 名稱裡的 + 換空白，%2B 還是 +；名稱壞掉的編碼不丟錯', () => {
  assert.equal(C.parsePosition('https://www.google.com/maps/place/A%2BB+C/@23.88,121.59,15z').name, 'A+B C');
  const r = C.parsePosition('https://www.google.com/maps/place/%E0%A4%A/@23.88,121.59,15z');
  assert.equal(r.ok, true);
  assert.equal(r.name, undefined);
});

test('CU-5 手機分享的短網址：讀不到，原因是 short，提示改用長按複製座標', () => {
  for (const u of ['https://maps.app.goo.gl/AbCdEf123', 'https://goo.gl/maps/AbCdEf123', 'maps.app.goo.gl/xyz']) {
    assert.deepEqual(json(C.parsePosition(u)), { ok: false, reason: 'short' }, u);
  }
  assert.equal(C.SHORT_TEXT, '這是手機分享的短網址，讀不到位置，請改用長按複製座標');
});

test('CU-6 看不懂的網址：讀不到（bad）', () => {
  for (const u of ['https://www.google.com/maps', 'https://example.com/@23.88,121.59', 'https://www.google.com/maps/place/理想大地', 'https://www.google.com/search?q=23.88,121.59']) {
    assert.deepEqual(json(C.parsePosition(u)), { ok: false, reason: 'bad' }, u);
  }
});

test('CU-7 「開 Google 地圖找」的網址：用名稱搜尋；名稱是空的就開 Google 地圖首頁', () => {
  assert.equal(C.searchUrl('理想大地'), 'https://www.google.com/maps/search/?api=1&query=%E7%90%86%E6%83%B3%E5%A4%A7%E5%9C%B0');
  assert.equal(C.searchUrl('  '), 'https://www.google.com/maps');
});

test('CU-8 isMobile：手機先展開手機那段；判斷不出來當電腦', () => {
  assert.equal(C.isMobile({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148' }), true);
  assert.equal(C.isMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36' }), true);
  assert.equal(C.isMobile({ userAgentData: { mobile: true } }), true);
  assert.equal(C.isMobile({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), false);
  assert.equal(C.isMobile(undefined), false);
});

// ---------- 整個網頁 ----------

const DAYS = ['2026-11-19', '2026-11-20', '2026-11-21'];
const day = (date, color) => ({ date, color, maxPop: 10, slots: [], minAT: 15, cold: false });
function pageData() {
  return {
    generatedAt: '2026-11-19T00:00:00Z', source: 'fixture', days: DAYS,
    spots: [{ id: 'Attraction_379000000A_000002', name: '鯉魚潭風景區', county: '花蓮縣', town: '壽豐鄉', lat: 23.93, lng: 121.5, types: ['水域溫泉'], weatherFit: '好天氣才去', forecast: DAYS.map((d) => day(d, 'red')) }],
  };
}
const drive = () => ({
  index: { spots: ['花蓮縣|鯉魚潭風景區'], counties: [{ name: '花蓮縣', file: 'c17.js', towns: ['壽豐鄉', '吉安鄉'], points: [[23.872007, 121.500738], [23.97477, 121.55554]] }] },
  times: {},
});
const gaSpy = () => { const calls = []; const f = (...a) => calls.push(a); f.calls = calls; return f; };

test('CU-9 網頁：貼長網址，名稱格空的就自動填、顯示讀到哪裡；加入送 input=url', async () => {
  const storage = {};
  const gtag = gaSpy();
  const r = await runPage(pageData(), { drive: drive(), storage, gtag });
  r.els.customOpen.onclick();
  r.els.customPos.value = PLACE;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '理想大地渡假飯店');
  assert.equal(r.els.customPosNote.textContent, '已讀到：花蓮縣壽豐鄉（23.8801, 121.5912）');
  assert.equal(r.els.customAdd.disabled, false);
  r.els.customAdd.onclick();
  assert.equal(JSON.parse(storage.customSpots)[0].name, '理想大地渡假飯店');
  assert.equal(gtag.calls.find((c) => c[1] === 'add_custom_spot')[2].input, 'url');
});

test('CU-10 網頁：名稱格已經有字（例如從搜尋帶入），貼長網址不蓋掉', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customName.value = '理想大地';
  r.els.customName.oninput();
  r.els.customPos.value = PLACE;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '理想大地');
});

test('CU-11 網頁：貼短網址顯示提示、「加入」是灰的', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customName.value = '理想大地';
  r.els.customName.oninput();
  r.els.customPos.value = 'https://maps.app.goo.gl/AbCdEf123';
  r.els.customPos.oninput();
  assert.equal(r.els.customPosNote.textContent, '這是手機分享的短網址，讀不到位置，請改用長按複製座標');
  assert.equal(r.els.customAdd.disabled, true);
});

test('CU-12 網頁：「開 Google 地圖找」跟著名稱格換網址，新分頁打開', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.search.value = '理想大地';
  r.els.search.oninput({});
  r.rec.docOn.click({ stopPropagation() {}, target: { closest: (s) => (s === '[data-custom-open]' ? { dataset: {} } : null) } });
  assert.equal(r.els.customSearchLink.href, 'https://www.google.com/maps/search/?api=1&query=%E7%90%86%E6%83%B3%E5%A4%A7%E5%9C%B0');
  r.els.customName.value = '';
  r.els.customName.oninput();
  assert.equal(r.els.customSearchLink.href, 'https://www.google.com/maps');
  assert.match(html, /<a [^>]*id="customSearchLink"[^>]*target="_blank"[^>]*rel="noopener"[^>]*>開 Google 地圖找<\/a>/);
});

test('CU-13 網頁：位置格下面「怎麼從 Google 地圖拿？」，點開分手機、電腦兩段，文字照規格；依手機或電腦先展開那段', async () => {
  assert.match(html, /id="customHowBtn"[^>]*>怎麼從 Google 地圖拿？<\/button>/);
  assert.match(html, /在 Google 地圖長按想去的地點，上方搜尋列會出現座標，點一下複製，回來貼上。不要用「分享」按鈕（分享出來的短網址讀不到位置）。/);
  assert.match(html, /在 Google 地圖點開地點，複製瀏覽器網址列的整串網址，回來貼上。/);
  const phone = await runPage(pageData(), { drive: drive(), userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148' });
  phone.els.customOpen.onclick();
  // 真的網頁一開始說明是藏著的（HTML 有 hidden）；假 DOM 要等網頁用到才有元素，先放一個藏著的
  assert.match(html, /id="customHowBody" hidden/);
  phone.els.customHowBody = Object.assign(phone.els.customHowBody || {}, { hidden: true });
  phone.els.customHowBtn.onclick();
  assert.equal(phone.els.customHowBody.hidden, false, '點了打開');
  assert.equal(phone.els.customHowPhone.hidden, false);
  assert.equal(phone.els.customHowDesk.hidden, true);
  phone.els.customHowDeskBtn.onclick();
  assert.equal(phone.els.customHowDesk.hidden, false, '另一段也點得開');
  const desk = await runPage(pageData(), { drive: drive(), userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' });
  desk.els.customOpen.onclick();
  assert.equal(desk.els.customHowPhone.hidden, true);
  assert.equal(desk.els.customHowDesk.hidden, false);
});

// ---------- 檢查 agent 找到、主 agent 重現過的問題 ----------

const URL_A = 'https://www.google.com/maps/place/%E9%AF%89%E9%AD%9A%E6%BD%AD/@23.93,121.5,15z';

test('CU-14 換貼第二個網址：名稱還是上一次自動填的，就跟著換；使用者自己打的不蓋掉', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = URL_A;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '鯉魚潭');
  r.els.customPos.value = PLACE;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '理想大地渡假飯店');
  r.els.customName.value = '我的飯店';
  r.els.customName.oninput();
  r.els.customPos.value = URL_A;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '我的飯店');
});

test('CU-15 名稱格刪光不會被網址的名稱填回去', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = PLACE;
  r.els.customPos.oninput();
  r.els.customName.value = '';
  r.els.customName.oninput();
  assert.equal(r.els.customName.value, '');
  assert.equal(r.els.customAdd.disabled, true);
});

test('CU-16 座標不在台灣時不自動填名稱', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = 'https://www.google.com/maps/place/Tokyo+Tower/@35.6586,139.7454,17z';
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '');
  assert.equal(r.els.customPosNote.textContent, '這個座標不在台灣');
});

test('CU-17 網址的名稱照「字」截到 40 個；搜尋連結不丟錯', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = 'https://www.google.com/maps/place/' + encodeURIComponent('a'.repeat(39) + '😀店') + '/@23.88,121.59,15z';
  r.els.customPos.oninput();
  assert.equal(Array.from(r.els.customName.value).length, 40);
  assert.doesNotThrow(() => encodeURIComponent(r.els.customName.value));
  assert.equal(C.clipName('a'.repeat(39) + '😀店'), 'a'.repeat(39) + '😀');
  assert.equal(C.searchUrl('a\ud83d'), 'https://www.google.com/maps');
});

test('CU-18 讀網址的邊界：名稱裡的 @ 不算位置；# 後面不管；短網址前面有字也認得', () => {
  const r = C.parsePosition('https://www.google.com/maps/place/a@1,2/@23.88,121.59,15z');
  assert.equal(r.lat, 23.88);
  assert.equal(r.name, 'a@1,2');
  assert.equal(C.parsePosition('https://www.google.com/maps/place/X/@23.88,121.59,15z#frag').lat, 23.88);
  assert.equal(C.parsePosition('理想大地渡假飯店\nhttps://maps.app.goo.gl/AbCdEf123').reason, 'short');
  assert.equal(C.parsePosition('看這裡 https://www.google.com/maps/@23.88,121.59,15z').lat, 23.88);
});

test('CU-19 只認真的 Google 網域，maps.google.com 只認地圖的路徑', () => {
  for (const u of ['https://google.evil.com/maps/@23.88,121.59,15z', 'https://www.google.com.evil/maps/@23.88,121.59,15z', 'https://maps.google.com/url?q=24,121', 'https://notgoogle.com/maps/@23.88,121.59,15z']) {
    assert.equal(C.parsePosition(u).ok, false, u);
  }
  for (const u of ['https://www.google.co.jp/maps/@23.88,121.59,15z', 'https://google.com/maps/@23.88,121.59,15z', 'https://maps.google.com.tw/?q=23.88,121.59', 'https://maps.google.com/maps?q=23.88,121.59']) {
    assert.equal(C.parsePosition(u).ok, true, u);
  }
});

test('CU-20 舊版 lib/custom-spots.js（沒有讀網址的函式）配新網頁：入口不出現，不會點了才壞', async () => {
  const r = await runPage(pageData(), { drive: drive(), skipLibs: ['custom-spots.js'] });
  assert.equal(r.els.customOpen.hidden, true);
  assert.match(html, /typeof CustomSpots\.searchUrl === 'function'/);
});

test('CU-21 「加入」不能按時是灰色：灰色的樣式要蓋得過「加入」本身的黑底', () => {
  assert.match(html, /\.custom-actions button#customAdd:disabled\s*\{[^}]*background: var\(--bg-2\)/);
});

// ---------- 第 2 輪檢查找到、主 agent 重現過的問題 ----------

test('CU-22 取消後再打開表單：名稱還是上次自動填的，換貼別的網址照樣跟著換', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = URL_A;
  r.els.customPos.oninput();
  r.els.customCancel.onclick();
  r.els.customOpen.onclick();
  r.els.customPos.value = PLACE;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '理想大地渡假飯店');
});

test('CU-23 位置換成沒有名稱的網址、座標或台灣以外：自動填的名稱清掉，要使用者自己打', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = URL_A;
  r.els.customPos.oninput();
  r.els.customPos.value = '23.8801, 121.5912';
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '');
  assert.equal(r.els.customAdd.disabled, true);
  // 使用者自己打的名稱不清
  r.els.customName.value = '我打的';
  r.els.customName.oninput();
  r.els.customPos.value = 'https://www.google.com/maps/@23.88,121.59,15z';
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '我打的');
});

test('CU-24 自動填的名稱截到空白結尾：之後換網址照樣認得是自動填的', async () => {
  const r = await runPage(pageData(), { drive: drive() });
  r.els.customOpen.onclick();
  r.els.customPos.value = 'https://www.google.com/maps/place/' + 'a'.repeat(39) + '+bcd/@23.88,121.59,15z';
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, 'a'.repeat(39));
  r.els.customPos.value = PLACE;
  r.els.customPos.oninput();
  assert.equal(r.els.customName.value, '理想大地渡假飯店');
});

test('CU-25 舊版 lib（沒有讀網址的函式）配新網頁：入口不出現，但已經存的自訂景點照樣畫、行程照樣顯示', async () => {
  const stale = (f, src) => (f === 'custom-spots.js' ? src + '\ndelete globalThis.CustomSpots.searchUrl; delete globalThis.CustomSpots.isMobile;' : src);
  const storage = {
    customSpots: JSON.stringify([{ id: 'Custom_1001', name: '理想大地', lat: 23.8801, lng: 121.5912, county: '花蓮縣', town: '壽豐鄉', weatherFit: '好天氣才去', addedAt: '2026-11-29T00:00:00Z' }]),
    trip: JSON.stringify({ start: '2026-11-19', days: [['Custom_1001'], [], []] }),
  };
  const r = await runPage(pageData(), { drive: drive(), storage, libSource: stale });
  assert.equal(r.els.customOpen.hidden, true);
  assert.ok(r.rec.markers.some((x) => x.opts.title.startsWith('理想大地')));
  assert.match(r.els.tripPanel.innerHTML, /理想大地/);
});

test('CU-26 網址黏在別的字後面、被括號包住、前面先出現別的 Google 字樣，都讀得到', () => {
  for (const s of [
    '理想大地https://www.google.com/maps/place/X/@23.88,121.59,15z',
    '看這裡：https://www.google.com/maps/@23.88,121.59,15z',
    '(https://www.google.com/maps/@23.88,121.59,15z)',
    'Google.com 花蓮 https://www.google.com/maps/@23.88,121.59,15z',
  ]) {
    const r = C.parsePosition(s);
    assert.equal(r.ok, true, s);
    assert.equal(r.lat, 23.88, s);
  }
});

test('CU-27 不拿來當名稱的：大頭針的度分秒、@ 開頭、看不見的字；路線網址不當位置', () => {
  assert.equal(C.parsePosition('https://www.google.com/maps/place/23%C2%B052\'48.4%22N+121%C2%B035\'28.3%22E/@23.8801,121.5912,17z').name, undefined);
  assert.equal(C.parsePosition('https://www.google.com/maps/place/@23.88,121.59,15z').name, undefined);
  assert.equal(C.parsePosition('https://www.google.com/maps/place/%00%E2%80%8B/@23.88,121.59,15z').name, undefined);
  assert.equal(C.parsePosition('https://www.google.com/maps/dir/%E5%8F%B0%E5%8C%97%E8%BB%8A%E7%AB%99/%E8%8A%B1%E8%93%AE%E8%BB%8A%E7%AB%99/@24.5153,121.0102,9z').ok, false);
});

test('CU-28 !3d!4d 超出範圍時退回用 /@ 的位置', () => {
  const r = C.parsePosition('https://www.google.com/maps/place/X/@23.88,121.59,15z/data=!3d95!4d121');
  assert.equal(r.ok, true);
  assert.equal(r.lat, 23.88);
});

test('CU-29 大頭針網址的度分秒有沒編碼的 \' 和 "：位置照樣讀得到，度分秒不當名稱', () => {
  const r = C.parsePosition('https://www.google.com/maps/place/23°52\'48.4"N+121°35\'28.3"E/@23.8801,121.5912,17z/data=!3d23.8801!4d121.5912');
  assert.equal(r.ok, true);
  assert.equal(r.lat, 23.8801);
  assert.equal(r.name, undefined);
});

// ---------- 第 3 輪檢查找到、Ray 2026-11-29 決定繼續修的問題 ----------

test('CU-30 店名有半形括號的網址（網址列複製出來括號是原樣）：位置和名稱都讀得到', () => {
  const u = 'https://www.google.com/maps/place/%E6%98%9F%E5%B7%B4%E5%85%8B+(%E8%8A%B1%E8%93%AE%E9%96%80%E5%B8%82)/@23.8801,121.5912,17z/data=!3m1!4b1!4m6!3m5!1s0x3468:0x1!8m2!3d23.8812345!4d121.5923456!16s%2Fg%2F1abc?entry=ttu';
  const r = C.parsePosition(u);
  assert.equal(r.ok, true);
  assert.equal(r.lat, 23.8812345);
  assert.equal(r.name, '星巴克 (花蓮門市)');
  // 整串被括號包住、後面接句號也照樣讀得到
  assert.equal(C.parsePosition('（' + u + '）').ok, true);
  assert.equal(C.parsePosition('(' + u + ')。').lat, 23.8812345);
});

test('CU-31 網址前面直接黏英數字、中文名稱已解碼且含「、」「」，都讀得到', () => {
  assert.equal(C.parsePosition('Starbuckshttps://www.google.com/maps/place/Starbucks/@23.88,121.59,15z').lat, 23.88);
  const r = C.parsePosition('https://www.google.com/maps/place/理想大地、渡假「飯店」/@23.88,121.59,15z');
  assert.equal(r.ok, true);
  assert.equal(r.name, '理想大地、渡假「飯店」');
  assert.equal(C.parsePosition('notgoogle.com/maps/@23.88,121.59,15z').ok, false, '不是 Google 的網域照樣不收');
});
