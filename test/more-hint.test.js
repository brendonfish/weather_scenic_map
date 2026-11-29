// 天氣旅圖：地圖左下角「還有 N 個景點，拉近看」提示
// 跑法：在 travel-weather-map 資料夾裡跑 `node --test`
// 卡片：https://trello.com/c/5JksitI8 （AI 小工具板）
// 只用小的假資料，不連網路、不連氣象署。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { runPage } from './_page.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ctx = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'lib', 'map-layers.js'), 'utf8'), ctx);
const ML = ctx.MapLayers;

const DAY = { date: '2026-11-19', color: 'green', maxPop: 10, minAT: 20, cold: false, slots: [{ start: '09:00', end: '12:00', pop: 10 }] };
const forecast = { source: 'fixture', generatedAt: '2026-11-19T00:00:00Z', days: ['2026-11-19'], towns: { '臺北市|萬華區': [DAY] } };
const place = (o) => ({ county: '臺北市', town: '萬華區', richness: 0, weatherFit: '不分', types: ['古蹟文化'], ...o });
// n 個彼此離很遠的景點（不會合併）
const spread = (n, o = {}) => Array.from({ length: n }, (_, i) => place({ id: `P${i}`, name: `景${i}`, layer: 1, lat: 21 + i * 0.05, lng: 119 + (i % 10) * 0.3, setting: '戶外', visitors: 1, ...o }));
const hint = (els) => (els.moreHint.hidden ? '' : els.moreHint.textContent);

// ---- 只算的部分（lib/map-layers.js） ----

test('MH-1 N 的算法：畫面範圍內 100 個、單獨畫出 30 個，N = 70；合併圓點裡的景點算在 N 裡', () => {
  const groups = Array.from({ length: 30 }, (_, i) => ({ lead: i, members: [i] }));
  assert.equal(ML.moreCount(100, groups), 70);
  // 再加一個 5 個景點的合併圓點：單獨畫出的還是 30 個，N 還是 70
  assert.equal(ML.moreCount(100, [...groups, { lead: 'c', members: [1, 2, 3, 4, 5] }]), 70);
  assert.equal(ML.moreCount(0, []), 0);
});

test('MH-2 提示文字：N 用千分位，5793 顯示成「5,793」；N 是 0 時沒有文字', () => {
  assert.equal(ML.moreText(5793), '還有 5,793 個景點，拉近看');
  assert.equal(ML.moreText(70), '還有 70 個景點，拉近看');
  assert.equal(ML.moreText(1234567), '還有 1,234,567 個景點，拉近看');
  assert.equal(ML.moreText(0), '');
});

// ---- 網頁 ----

test('MH-3 網頁：畫面內 40 個、上限 30 個點，提示「還有 10 個景點，拉近看」', async () => {
  const { els } = await runPage(forecast, { attractions: spread(40), zoom: 8, mapConfig: { cap: 30, clusterPx: 0 } });
  assert.equal(hint(els), '還有 10 個景點，拉近看');
});

test('MH-4 網頁：縮放級數還沒畫到的層也算在 N 裡（全台只畫第 1 層，第 4 層拉近才看得到）', async () => {
  const attractions = [...spread(3), ...spread(5, { layer: 4 }).map((s, i) => ({ ...s, id: `D${i}`, name: `深${i}`, lat: 23 + i * 0.05 }))];
  const { els, rec } = await runPage(forecast, { attractions, zoom: 7.5, mapConfig: { cap: 30, clusterPx: 0 } });
  assert.equal(rec.markers.length, 3, '全台只畫第 1 層的 3 個');
  assert.equal(hint(els), '還有 5 個景點，拉近看');
});

test('MH-5 網頁：不在畫面範圍裡的不算', async () => {
  const { els, rec } = await runPage(forecast, { attractions: spread(40), zoom: 8, mapConfig: { cap: 30, clusterPx: 0 } });
  // 只剩緯度 22 以下的在畫面裡：P0–P19（20 個），都畫得出來
  rec.map.inView = ([lat]) => lat < 22 - 1e-9;
  rec.mapOn.moveend();
  assert.equal(rec.markers.length, 20);
  assert.equal(hint(els), '', '全部都畫出來，N 是 0，不顯示');
  assert.equal(els.moreHint.hidden, true);
});

test('MH-6 網頁：開篩選後 N 只算符合條件的', async () => {
  const attractions = [...spread(35), ...spread(10, { types: ['自然山林'] }).map((s, i) => ({ ...s, id: `M${i}`, name: `山${i}`, lat: 24 + i * 0.05 }))];
  const { els } = await runPage(forecast, { attractions, zoom: 13, mapConfig: { cap: 30, clusterPx: 0 } });
  assert.equal(hint(els), '還有 15 個景點，拉近看');
  // 只留自然山林：10 個，都畫得出來，N 是 0
  els.typeFilters.children.forEach((label) => { const box = label.children[0]; box.checked = box.value === '自然山林'; });
  els.typeFilters.children[0].children[0].onchange();
  assert.equal(els.moreHint.hidden, true);
  // 只留古蹟文化：35 個，上限 30，N 是 5
  els.typeFilters.children.forEach((label) => { const box = label.children[0]; box.checked = box.value === '古蹟文化'; });
  els.typeFilters.children[0].children[0].onchange();
  assert.equal(hint(els), '還有 5 個景點，拉近看');
});

test('MH-7 網頁：拉到最近、全部都畫出來，提示消失', async () => {
  const { els, rec } = await runPage(forecast, { attractions: spread(40), zoom: 8, mapConfig: { cap: 30, clusterPx: 0 } });
  assert.equal(els.moreHint.hidden, false);
  rec.map.inView = ([lat]) => lat < 21.5 - 1e-9; // 拉近以後畫面裡只剩 10 個
  rec.map.zoom = 18;
  rec.mapOn.zoomend();
  rec.mapOn.moveend();
  assert.equal(els.moreHint.hidden, true);
});

test('MH-8 點提示：地圖以目前中心拉近一級', async () => {
  const { els, rec } = await runPage(forecast, { attractions: spread(40), zoom: 8, mapConfig: { cap: 30, clusterPx: 0 } });
  els.moreHint.onclick();
  assert.equal(rec.map.zoom, 9);
  assert.ok(rec.calls.includes('zoomIn'), '用 zoomIn（以目前中心拉近），不是 setView 到別的地方');
});

test('MH-9 提示放在地圖下方靠左、一行小字，不往右邊延伸（不蓋到右下角的標示和縮放鈕）', () => {
  assert.match(html, /<button type="button" class="more-hint" id="moreHint" hidden><\/button>/);
  const css = html.match(/\.more-hint\s*\{([^}]*)\}/)[1];
  assert.match(css, /position:\s*absolute/);
  assert.match(css, /left:\s*\d+px/);
  assert.match(css, /bottom:/);
  assert.match(css, /white-space:\s*nowrap/);
  assert.doesNotMatch(css, /right:/, '不往右邊延伸');
});

test('MH-10 GA4 追蹤碼還在 <head> 裡', () => {
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
  assert.match(head, /G-TM7NLQ9HVG/);
});

// ---- 檢查 agent 找到、主 agent 重跑確認過的問題（2026-11-30） ----

test('MH-11 拉到最近（再拉也拆不開座標疊在一起的景點）：提示不顯示', async () => {
  const same = [place({ id: 'A', name: '甲', layer: 1, lat: 25.03, lng: 121.5, setting: '戶外', visitors: 1 }),
    place({ id: 'B', name: '乙', layer: 1, lat: 25.03, lng: 121.5, setting: '戶外', visitors: 1 }),
    place({ id: 'C', name: '丙', layer: 1, lat: 25.04, lng: 121.51, setting: '戶外', visitors: 1 })];
  const { els, rec } = await runPage(forecast, { attractions: same, zoom: 18, mapConfig: { cap: 30, clusterPx: 36 } });
  assert.ok(rec.markers.some((m) => /cluster/.test(m.opts.icon.html)), '甲乙疊在一起，還是合併圓點');
  assert.equal(els.moreHint.hidden, true, 'zoom 18（最大）：已經拉到最近，不再叫人拉近');
  // 還沒到最大（16、17 級）時照常顯示，點了還能再拉近
  for (const zoom of [16, 17]) {
    const r = await runPage(forecast, { attractions: same, zoom, mapConfig: { cap: 30, clusterPx: 36 } });
    assert.equal(hint(r.els), '還有 2 個景點，拉近看', `zoom ${zoom}`);
  }
});

const cssRule = (sel, scope = html) => (scope.match(new RegExp(sel.replace(/[.#]/g, '\\$&') + '\\s*\\{([^}]*)\\}')) || [])[1] || '';
const zOf = (css) => Number((css.match(/z-index:\s*(\d+)/) || [])[1]);

test('MH-12 桌機：提示放在左側面板右邊（Ray 2026-11-30 選 a），面板長到底也不會互相蓋到', () => {
  const panel = cssRule('.panel');
  const px = (css, k) => Number((css.match(new RegExp('(?:^|[\\s;])' + k + ':\\s*(\\d+)px')) || [])[1]);
  const panelRight = px(panel, 'left') + px(panel, 'width');
  assert.equal(panelRight, 310, '面板 left 10px + 寬 300px');
  assert.ok(px(cssRule('.more-hint'), 'left') >= panelRight + 10, '提示在面板右邊，留一點空');
});

test('MH-13 桌機：提示放在出處標示上方（出處標示換行變高也不會蓋到）；網頁量出處標示的高度填進 --attr-h', () => {
  assert.match(cssRule('.more-hint'), /bottom:\s*calc\(var\(--sheet-h\)\s*\+\s*var\(--attr-h,\s*0px\)\s*\+\s*\d+px\)/);
  assert.match(html, /setProperty\('--attr-h',/);
});

test('MH-14 手機：出處標示佔滿整個寬度，提示放在「我的行程」按鈕上方，不蓋到出處標示和按鈕', () => {
  const phone = html.slice(html.indexOf('@media (max-width: 599px)'));
  const bottomPx = (css) => Number((css.match(/bottom:\s*calc\(var\(--sheet-h\)\s*\+\s*(\d+)px\)/) || [])[1]);
  const trip = bottomPx(cssRule('.trip-toggle', phone));
  assert.equal(trip, 84);
  assert.ok(bottomPx(cssRule('.more-hint', phone)) >= trip + 44 + 6, '在「我的行程」按鈕（高 44px）上方，留一點空');
});

test('MH-15 zoom 17 畫面裡超過 30 個點：還有畫不出來的景點，提示照常顯示（第二輪檢查找到）', async () => {
  const { els } = await runPage(forecast, { attractions: spread(40), zoom: 17, mapConfig: { cap: 30, clusterPx: 36 } });
  assert.equal(hint(els), '還有 10 個景點，拉近看');
});

test('MH-16 手機：提示在左下角（「我的行程」上方）；底部景點資訊打開時藏起來（Ray 2026-11-30 選 a）', () => {
  const phone = html.slice(html.indexOf('@media (max-width: 599px)'));
  assert.match(cssRule('.more-hint', phone), /left:\s*10px/);
  assert.match(phone, /body:has\(\.sheet:not\(\[hidden\]\)\)\s*\.more-hint\s*\{\s*display:\s*none/);
});

test('MH-17 舊版 lib/map-layers.js 配新網頁（瀏覽器快取、VM 還沒同步）：網頁照常，只是沒有提示（第三輪檢查找到）', async () => {
  const old = (f, src) => (f === 'map-layers.js' ? src.replace(', moreCount, moreText };', ' };') : src);
  assert.notEqual(old('map-layers.js', fs.readFileSync(path.join(root, 'lib', 'map-layers.js'), 'utf8')), fs.readFileSync(path.join(root, 'lib', 'map-layers.js'), 'utf8'), '測試要真的拿掉兩個函式');
  const { els, rec } = await runPage(forecast, { attractions: spread(40), zoom: 8, mapConfig: { cap: 30, clusterPx: 0 }, libSource: old });
  assert.equal(rec.markers.length, 30);
  assert.notEqual(els.summary.textContent, '', '摘要照常');
  assert.equal(els.moreHint.hidden, true);
});

test('MH-18 面板 #info 拿掉舊的「還有 N 個景點，拉近才看得到」，只留地圖上的提示（Ray 2026-11-30）', async () => {
  const { els } = await runPage(forecast, { attractions: spread(40), zoom: 8, mapConfig: { cap: 30, clusterPx: 0 } });
  assert.equal(hint(els), '還有 10 個景點，拉近看', '地圖上的提示還在');
  assert.match(els.info.textContent, /^顯示 30 \/ 40 個景點。/, '面板其他字照舊');
  assert.doesNotMatch(els.info.textContent, /拉近才看得到/);
});
