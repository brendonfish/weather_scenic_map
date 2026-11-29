// 網頁用：地圖上要畫哪些景點。依縮放選層、篩選、畫面上限、太近的合併成一個帶數字的點。
// 只算，不碰畫面。卡片：https://trello.com/c/AULA6cHZ
// 這是一般的 <script>（不是 module），直接雙擊打開 index.html 也能用；測試用 node:vm 載入。
(function (root) {
  // 設定值：網頁可以用 window.MAP_CONFIG 換掉其中幾個（測試用）。
  //   layerZooms：縮放到這幾級時，依序加上第 2、3、4 層。全台大約 7.5 級、一兩個縣市 9 級、鄉鎮 11 級。
  //   cap：同一個畫面最多幾個點（合併的點算一個）。
  //   clusterPx：兩個景點在畫面上距離小於這麼多像素，就合併成一個點。
  //   listMax：合併的點裡景點不超過這麼多個，點了直接列名單；超過才拉近。
  //   zoomCap：點合併的點拉近時，最多拉到這一級（鄉鎮尺度），不拉到街道；已經到了就列名單。
  const DEFAULTS = { layerZooms: [9, 11, 13], cap: 30, clusterPx: 36, listMax: 10, zoomCap: 13 };

  // 類型和天氣適配：跟 lib/attractions.js 的 TYPES、FIT_* 一樣
  const TYPES = ['自然山林', '水域溫泉', '古蹟文化', '宗教廟宇', '室內場館', '公園運動', '農場樂園遊憩', '商圈市集', '其他'];
  const FITS = ['好天氣才去', '雨天備案', '不分'];
  // 網頁上顯示的名稱（資料裡的值不改，篩選還是用上面的值）
  const FIT_LABELS = { 好天氣才去: '戶外', 雨天備案: '室內', 不分: '室內戶外都有' };
  const ICONS = { 自然山林: '⛰️', 水域溫泉: '♨️', 古蹟文化: '🏯', 宗教廟宇: '🛕', 室內場館: '🏛️', 公園運動: '🌳', 農場樂園遊憩: '🎡', 商圈市集: '🛍️', 其他: '📍' };
  // 「只看戶外」要藏的：第 1 層看原本的室內戶外欄位，其他層看主要類型
  const HIDE_SETTINGS = ['室內', '商圈、夜市、老街（戶外街區）'];
  const HIDE_TYPES = ['室內場館', '商圈市集'];

  const typesOf = (s) => (s.types && s.types.length ? s.types : ['其他']);
  const typeIcon = (t) => ICONS[t] || ICONS['其他'];

  // 這個縮放級數最多畫到第幾層；有打開篩選時放寬一級，不然篩完會太空
  function maxLayer(zoom, relaxed, cfg) {
    const zooms = (cfg && cfg.layerZooms) || DEFAULTS.layerZooms;
    let layer = 1;
    zooms.forEach((z, i) => { if (zoom >= z) layer = i + 2; });
    return Math.min(4, layer + (relaxed ? 1 : 0));
  }

  // 關鍵字搜尋：比對前全形英數和括號轉半形（NFKC）、去掉空白、「臺」「台」當同一個字、大小寫不分。只搜名稱、縣市、鄉鎮。
  const searchKey = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/[\s　]/g, '').replace(/台/g, '臺').toLowerCase();
  // 搜尋框的字 → 關鍵字（用空白分開，全形空白也算）
  function parseQuery(q) {
    return String(q == null ? '' : q).normalize('NFKC').split(/[\s　]+/).map(searchKey).filter(Boolean);
  }
  // 每個關鍵字都要出現在名稱、縣市、鄉鎮其中一個裡。三個欄位中間放分隔字元，關鍵字才不會跨欄位對到
  // （例如「…平台」＋「南投縣」不算「台南」）。
  function matchesQuery(s, terms) {
    if (!terms || !terms.length) return true;
    const hay = [s.name, s.county, s.town].map(searchKey).join('\n');
    return terms.every((t) => hay.includes(t));
  }

  // 有沒有打開任何篩選（沒勾滿類型或天氣適配、只看好天氣、只看戶外、有搜尋關鍵字）
  function filtersActive(f) {
    return f.types.length < TYPES.length || f.fits.length < FITS.length || Boolean(f.onlyGood) || Boolean(f.hideIndoor)
      || Boolean(f.terms && f.terms.length);
  }

  function isIndoorOrMarket(s) {
    return s.setting ? HIDE_SETTINGS.includes(s.setting) : HIDE_TYPES.includes(typesOf(s)[0]);
  }

  // 篩選。colorOf(spot, dayIndex) 回傳那天的顏色（green／yellow／red／gray）
  // 自訂景點（s.custom）沒有類型，類型篩選不篩掉它（卡片 8KzHDkxS）；天氣適配、只看戶外照常
  function applyFilters(spots, f, colorOf, dayIndex) {
    return spots.filter((s) => (s.custom || typesOf(s).some((t) => f.types.includes(t)))
      && f.fits.includes(s.weatherFit || '不分')
      && (!f.onlyGood || colorOf(s, dayIndex) === 'green')
      && (!f.hideIndoor || !isIndoorOrMarket(s))
      && matchesQuery(s, f.terms));
  }

  // 排名：自訂景點最優先（使用者自己加的，縮到全台也要看得到；卡片 8KzHDkxS），再來層小的優先，
  // 同層 richness 高的優先，再同分照原本的順序
  function rank(spots) {
    return spots
      .map((s, i) => ({ s, i }))
      .sort((p, q) => (q.s.custom ? 1 : 0) - (p.s.custom ? 1 : 0) || p.s.layer - q.s.layer || (q.s.richness || 0) - (p.s.richness || 0) || p.i - q.i)
      .map((o) => o.s);
  }

  // 決定畫哪些點。toPoint(spot) 回傳畫面座標 { x, y }。
  // 照排名一個一個放：離已經放的點太近，就併進那個點；點已經滿了，剩下的算 overflow（拉近才看得到）。
  // 回傳 { groups: [{ lead, members }], overflow }。lead 是代表那個點的景點（排名最前）。
  function place(spots, toPoint, cfg) {
    const cap = cfg && cfg.cap !== undefined ? cfg.cap : DEFAULTS.cap;
    const px = cfg && cfg.clusterPx !== undefined ? cfg.clusterPx : DEFAULTS.clusterPx;
    const groups = [];
    let overflow = 0;
    for (const s of rank(spots)) {
      const p = toPoint(s);
      const near = px > 0 ? groups.find((g) => Math.hypot(g.p.x - p.x, g.p.y - p.y) < px) : null;
      if (near) near.members.push(s);
      else if (groups.length < cap) groups.push({ lead: s, p, members: [s] });
      else overflow++;
    }
    return { groups: groups.map(({ lead, members }) => ({ lead, members })), overflow };
  }

  // 地圖左下角「還有 N 個景點，拉近看」（卡片 5JksitI8）
  // N = 畫面範圍內、符合篩選的景點數（每一層都算），減掉畫面上單獨畫出來的景點數；合併圓點裡的景點算在 N 裡
  function moreCount(inViewCount, groups) {
    const singles = groups.filter((g) => g.members.length === 1).length;
    return Math.max(0, inViewCount - singles);
  }
  // N 用千分位；N 是 0 時回空字串（不顯示）
  function moreText(n) {
    return n > 0 ? '還有 ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' 個景點，拉近看' : '';
  }

  root.MapLayers = { DEFAULTS, TYPES, FITS, FIT_LABELS, typeIcon, maxLayer, filtersActive, applyFilters, place, rank, parseQuery, matchesQuery, moreCount, moreText };
})(globalThis);
