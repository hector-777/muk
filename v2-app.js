/* 《幕》v2 · v0.3 — 紙上舞台：真資料 + v1 功能對等（九型、日期、星期、地點、時間、字號、按月）
   ＋ 月版 → 月曆索引 scroll companion ＋ 真波形試聽 ＋ 節目頁 ＋ 掀頁 */
(function () {
  'use strict';

  const CAL = window.CALENDAR || { shows: [], exhibits: [], updated: '' };
  const ITEMS = (CAL.shows || []).concat(CAL.exhibits || []);
  const Q = new URLSearchParams(location.search);
  // 今日＝真正本地日期（唔係資料更新日）；資料更新日只作「資料更新」顯示。
  // 測試可加 ?today=YYYY-MM-DD 固定口徑（例如 ?today=2026-12-28 重現 UI-SPEC baseline）。
  const LOCAL_TODAY = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
  const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(Q.get('today') || '') ? Q.get('today') : LOCAL_TODAY;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isReduced = () => reduceMq.matches;
  const isMobile = () => window.innerWidth <= 900;

  const SOURCES = {
    lcsd: '康文署', westk: '西九文化區', hkapa: '香港演藝學院', hkphil: '香港管弦樂團', hkaf: '香港藝術節',
    hkrep: '香港話劇團', hkdance: '香港舞蹈團', ccohk: '香港城市室樂團', hksl: '香港小交響樂團', chungying: '中英劇團',
    mplus: 'M+', hkmoa: '香港藝術館', heritage: '香港文化博物館', artmate: 'art-mate',
  };
  const TYPES = ['全部', '音樂劇', '話劇', '舞蹈', '音樂會', '戲曲', '電影', '展覽', '其他'];
  const NARROW_TYPES = ['全部', '演出', '展覽'];
  // 「今個週末」跟 TODAY 計（星期六、日）；不再寫死某一週。
  const WEEKEND = (() => {
    const f = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const d = new Date(TODAY + 'T00:00:00');
    const dow = d.getDay();
    const sat = new Date(d);
    if (dow === 0) sat.setDate(sat.getDate() - 1);
    else if (dow !== 6) sat.setDate(sat.getDate() + (6 - dow));
    const sun = new Date(sat); sun.setDate(sun.getDate() + 1);
    return { start: f(sat), end: f(sun) };
  })();
  const WEEKDAYS = [
    { label: '平日', days: [1, 2, 3, 4, 5] }, { label: '週末', days: [0, 6] },
    { label: '一', days: [1] }, { label: '二', days: [2] }, { label: '三', days: [3] }, { label: '四', days: [4] },
    { label: '五', days: [5] }, { label: '六', days: [6] }, { label: '日', days: [0] },
  ];
  // 試聽：只畀真正配咗音嘅場次（其餘冇掣，唔作假）；名字用返人話，唔顯示 M01 呢類內部編號
  const AUDIO = {
    'Kinky Boots 百老匯原版音樂劇《長靴皇后》': { file: 'm02_30s.mp3', label: '配樂 ·《輕快》' },
    'AIA呈獻：西九聖誕2026': { file: 'm03_30s.mp3', label: '配樂 ·《鋼琴與弦樂》' },
    '《街角有情》': { file: 'm01_30s.mp3', label: '配樂 ·《後台，開場前》' },
  };
  const PEAKS = window.MUK_PEAKS || {};

  const CN_MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
  const EN_MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
  const WD = ['日', '一', '二', '三', '四', '五', '六'];

  // ---------- 資料（真 site/data.js） ----------
  const MAPPED = ITEMS.map((x, i) => ({
    id: i, idx: i, d: x.d, end: x.end || x.d, title: x.title || '', venue: x.venue || '', type: x.type || '',
    source: x.source || '', time: x.time || '', url: x.url || x.src_url || '', desc: x.desc || '', open: !!x.open,
    sources: (x.sources && x.sources.length) ? x.sources : [{ source: x.source || '', url: x.url || x.src_url || '' }],
  }));
  const MONTH_KEYS = (() => {
    const set = new Set();
    MAPPED.forEach((x) => { if (x.d && x.d >= '2026-12-01') set.add(x.d.slice(0, 7)); });
    return Array.from(set).sort();
  })();
  function monthMeta(key) {
    const [y, mo] = key.split('-').map(Number);
    const last = new Date(y, mo, 0).getDate();
    return {
      key, year: String(y), num: String(mo).padStart(2, '0'), numInt: mo,
      cn: CN_MONTHS[mo - 1], en: EN_MONTHS[mo - 1], short: mo + ' 月', label: y + ' 年 ' + mo + ' 月',
      start: key + '-01', end: key + '-' + String(last).padStart(2, '0'),
    };
  }
  const MONTHS = {};
  MONTH_KEYS.forEach((k, i) => {
    const m = monthMeta(k);
    m.prev = MONTH_KEYS[i - 1] || null;
    m.next = MONTH_KEYS[i + 1] || null;
    m.prevLabel = m.prev ? MONTHS[m.prev].label : null;
    m.nextLabel = m.next ? monthMeta(m.next).label : null;
    MONTHS[k] = m;
  });

  // ---------- 日期工具 ----------
  const md = (iso) => String(iso || '').slice(5).replace('-', '.');
  const wkOf = (iso) => '週' + WD[new Date(iso + 'T00:00:00').getDay()];
  const effEnd = (x) => x.end || x.d;
  const overlap = (x, a, b) => x.d <= b && effEnd(x) >= a;
  const isExpo = (x) => x.type === '展覽';
  const isPast = (x) => effEnd(x) < TODAY;
  const daysBetween = (x) => Math.max(1, Math.round((new Date(effEnd(x) + 'T00:00:00') - new Date(x.d + 'T00:00:00')) / 86400000) + 1);
  const isLongRun = (x) => isExpo(x) && daysBetween(x) >= 7 && effEnd(x) >= TODAY;
  function dateRange(e) {
    if (e.d === e.end) return md(e.d) + ' ' + wkOf(e.d);
    const a = new Date(e.d + 'T00:00:00');
    return md(e.d) + ' – ' + md(e.end) + '　' + wkOf(e.d) + (a.getFullYear() !== new Date(e.end + 'T00:00:00').getFullYear() ? '' : '');
  }
  function tagClass(type) { return type === '展覽' ? 'tag-blue' : type === '電影' ? 'tag-grey' : 'tag-red'; }
  function audioFor(e) { return Object.prototype.hasOwnProperty.call(AUDIO, e.title) ? AUDIO[e.title] : null; }

  // ---------- 狀態 ----------
  const q = Q;
  // 預設月份跟「今日」走（冇 ?month= 時）；資料未涵蓋才退回 2026-12。
  const startMonth = MONTHS[TODAY.slice(0, 7)] ? TODAY.slice(0, 7) : (MONTHS['2026-12'] ? '2026-12' : MONTH_KEYS[0]);
  const state = {
    month: (q.get('month') && MONTHS[q.get('month')]) ? q.get('month') : startMonth,
    type: '全部', weekend: false, from: '', to: '', days: [], place: '', tFrom: '', tTo: '',
    fs: 'm', sfxOn: false, playingId: null, detailId: null, flipping: false,
    manualIndex: false, mobileGrid: false, filterOpen: false, currentDay: null,
    narrow: window.innerWidth < 1280,
  };
  try { state.sfxOn = localStorage.getItem('muk_sound') === '1'; } catch (e) {}
  try { const f = localStorage.getItem('muk_fs'); if (f === 's' || f === 'm' || f === 'l') state.fs = f; } catch (e) {}
  if (q.get('sound') === '1') state.sfxOn = true;
  let VIEW = null;
  let GRID = { cells: {}, dayKeys: [], days: {} };
  let railShown = false;

  // ---------- 資料查詢 ----------
  const cacheM = {};
  function monthEntries(key) {
    if (cacheM[key]) return cacheM[key];
    const m = MONTHS[key];
    cacheM[key] = MAPPED.filter((x) => overlap(x, m.start, m.end));
    return cacheM[key];
  }
  function rangeBounds() {
    if (!state.from && !state.to) return null;
    let a = state.from || state.to, b = state.to || state.from;
    if (a > b) { const t = a; a = b; b = t; }
    return { start: a, end: b };
  }
  const isSearchMode = () => !rangeBounds() && !!state.place.trim();
  function scopeRange() {
    const r = rangeBounds();
    if (r) return r;
    if (isSearchMode()) return { start: '1999-01-01', end: '2099-12-31' }; // 全站搜尋：唔受月份限制
    const m = MONTHS[state.month];
    if (state.weekend) {
      const a = WEEKEND.start > m.start ? WEEKEND.start : m.start;
      const b = WEEKEND.end < m.end ? WEEKEND.end : m.end;
      if (a <= b) return { start: a, end: b };
    }
    return { start: m.start, end: m.end };
  }
  // 分組日：上演中（開演早過今日、未做完）歸「今日」（v1 做法）；如果今日唔喺範圍內，就歸範圍第一日。
  function viewDay(e) {
    const sc = scopeRange();
    if (e.d < TODAY && effEnd(e) >= TODAY) {
      if (TODAY >= sc.start && TODAY <= sc.end) return TODAY;
      if (TODAY < sc.start) return sc.start;
    }
    return e.d < sc.start ? sc.start : e.d;
  }
  function baseUniverse() {
    const r = rangeBounds();
    if (r) return MAPPED.filter((x) => overlap(x, r.start, r.end) && !isPast(x));
    if (isSearchMode()) return MAPPED.filter((x) => !isPast(x)); // 關鍵字／場地：全站搜尋（v1 對等）
    return monthEntries(state.month).filter((x) => !isPast(x));
  }
  function hasWeekday(x, days, a, b) {
    let s = x.d > a ? x.d : a, e = effEnd(x) < b ? effEnd(x) : b;
    if (s > e) return false;
    const dt = new Date(s + 'T00:00:00'), ed = new Date(e + 'T00:00:00');
    let guard = 0;
    while (dt <= ed && guard++ < 500) { if (days.indexOf(dt.getDay()) >= 0) return true; dt.setDate(dt.getDate() + 1); }
    return false;
  }
  function getUniverse() {
    let u = baseUniverse();
    if (state.weekend) u = u.filter((x) => overlap(x, WEEKEND.start, WEEKEND.end));
    const r = rangeBounds(), m = MONTHS[state.month];
    const scope = r || { start: m.start, end: m.end };
    if (state.days.length) u = u.filter((x) => hasWeekday(x, state.days, scope.start, scope.end));
    const p = state.place.trim().toLowerCase();
    if (p) u = u.filter((x) => ((x.venue || '') + ' ' + (x.title || '')).toLowerCase().indexOf(p) >= 0);
    if (state.tFrom || state.tTo) u = u.filter((x) => !!x.time && (!state.tFrom || x.time >= state.tFrom) && (!state.tTo || x.time <= state.tTo));
    return u;
  }
  function buildView() {
    const u = getUniverse();
    const counts = {};
    TYPES.forEach((t) => { counts[t] = 0; });
    counts['演出'] = 0;
    u.forEach((x) => { if (counts[x.type] != null) counts[x.type]++; if (!isExpo(x)) counts['演出']++; });
    counts['全部'] = u.length;
    const isOngoing = (x) => x.d < TODAY && effEnd(x) >= TODAY;
    // 同一日組：今日開演排先，上演中排後；再按開場時間、原資料次序
    const byD = (a, b) => {
      const va = viewDay(a), vb = viewDay(b);
      if (va !== vb) return va.localeCompare(vb);
      const oa = isOngoing(a) ? 1 : 0, ob = isOngoing(b) ? 1 : 0;
      if (oa !== ob) return oa - ob;
      return (a.time || '99:99').localeCompare(b.time || '99:99') || a.idx - b.idx;
    };
    let list = [], band = [];
    if (state.type === '展覽') list = u.filter(isExpo).sort(byD);
    else if (state.type === '演出') list = u.filter((x) => !isExpo(x)).sort(byD);
    else if (state.type === '全部') {
      band = u.filter(isLongRun).sort((a, b) => effEnd(a).localeCompare(effEnd(b)) || a.title.localeCompare(b.title) || a.idx - b.idx);
      list = u.filter((x) => !isLongRun(x)).sort(byD);
    } else list = u.filter((x) => x.type === state.type).sort(byD);
    return { u, counts, list, band };
  }
  function findEntry(id) { return MAPPED[Number(id)] || null; }

  // ---------- 標籤 ----------
  function dayLabel(days) {
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.indexOf(d) >= 0)) return '平日';
    if (days.length === 2 && days.indexOf(0) >= 0 && days.indexOf(6) >= 0) return '週末';
    return days.slice().sort((a, b) => a - b).map((d) => WD[d]).join('、');
  }
  function timeLabel() {
    if (state.tFrom && state.tTo) return state.tFrom + '–' + state.tTo;
    if (state.tFrom) return state.tFrom + ' 後';
    return '至 ' + state.tTo;
  }
  function scopeLabel() {
    const parts = [], r = rangeBounds(), q = state.place.trim();
    if (r) {
      parts.push('日期範圍 ' + md(r.start) + ' – ' + md(r.end));
      if (state.type !== '全部') parts.push(state.type);
      if (q) parts.push('「' + q + '」');
    } else if (q) {
      parts.push('搜尋「' + q + '」');
      if (state.type !== '全部') parts.push(state.type);
    } else if (state.type === '全部') parts.push('全月 · ' + MONTHS[state.month].short);
    else if (state.type === '演出') parts.push('演出');
    else parts.push(state.type);
    if (state.weekend) parts.push('今個週末 ' + md(WEEKEND.start) + '–' + md(WEEKEND.end));
    if (state.days.length) parts.push(dayLabel(state.days));
    if (state.tFrom || state.tTo) parts.push(timeLabel());
    return parts.join(' · ');
  }
  function filterSummaryText() {
    const p = [];
    if (state.type !== '全部') p.push(state.type);
    if (state.weekend) p.push('今個週末');
    if (state.from || state.to) { const r = rangeBounds(); p.push(md(r.start) + '–' + md(r.end)); }
    if (state.days.length) p.push(dayLabel(state.days));
    if (state.place.trim()) p.push('「' + state.place.trim() + '」');
    if (state.tFrom || state.tTo) p.push(timeLabel());
    return p.join(' · ');
  }
  const isAnyFilter = () => state.type !== '全部' || state.weekend || !!state.from || !!state.to || state.days.length > 0 || !!state.place.trim() || !!state.tFrom || !!state.tTo;
  function activeType() { return state.narrow && NARROW_TYPES.indexOf(state.type) < 0 ? '演出' : state.type; }
  const unit = () => (activeType() === '展覽' ? '檔' : '場');

  // ---------- 類別 tabs ----------
  function renderTabs(counts) {
    const tabs = state.narrow ? NARROW_TYPES : TYPES;
    const active = activeType();
    $('typeTabs').innerHTML = tabs.map((t) => {
      const on = t === active;
      return '<button type="button" class="tab' + (on ? ' on' : '') + '" data-type="' + esc(t) + '" aria-pressed="' + on + '">' + esc(t) + '<span class="n">' + (counts[t] || 0) + '</span></button>';
    }).join('');
  }

  // ---------- 節目列 ----------
  function listenHTML(e, playing) {
    const a = audioFor(e);
    if (!a) return '';
    return '<button type="button" class="listen' + (playing ? ' playing' : '') + '" data-listen="' + e.id + '" aria-pressed="' + playing + '" aria-label="' + (playing ? '暫停試聽 ' : '試聽 ') + esc(e.title) + ' 30 秒">' + (playing ? '<span class="pause-ico"></span>暫停' : '試聽 0:30') + '</button>';
  }
  function renderList(animate) {
    const { list, band } = VIEW;
    $('weekLabel').textContent = scopeLabel();
    $('weekCount').textContent = list.length + ' ' + unit();
    $('listNote').textContent = (activeType() === '全部' && band.length) ? '另有 ' + band.length + ' 檔展出中' : '';
    showsEl.innerHTML = '';
    if (!list.length) {
      const nk = MONTHS[state.month].next || MONTHS[state.month].prev;
      showsEl.innerHTML = '<li class="shows-empty"><b>呢個組合暫時冇場。</b><span>試下清除篩選，或者轉去另一個月。</span><div class="empty-actions"><button type="button" class="txt-btn is-strong" data-empty-clear>清除全部</button>' +
        (nk ? '<button type="button" class="txt-btn" data-empty-next data-target="' + nk + '">' + (MONTHS[state.month].next ? '下一幕' : '上一幕') + ' · ' + esc(MONTHS[nk].short) + ' →</button>' : '') + '</div></li>';
      requestAnimationFrame(() => drawThread(false));
      return;
    }
    // 領場規則：範圍內下一個開場（開演日 d >= 今日、d 喺範圍內）；冇就列表第一個。唔手揀。
    const sc = scopeRange();
    const lead = list.find((e) => e.d >= TODAY && e.d >= sc.start && e.d <= sc.end) || list.find((e) => e.d >= TODAY) || list[0];
    let lastDay = '';
    const html = list.map((e, idx) => {
      const day = viewDay(e);
      const dayStart = day !== lastDay; lastDay = day;
      const isLead = e.id === lead.id;
      const ongoing = e.d < TODAY && effEnd(e) >= TODAY;
      const playing = state.playingId === String(e.id) && audio && !audio.paused;
      const d2 = e.end && e.end !== e.d ? '<span class="d2">– ' + esc(md(e.end)) + '</span>' : '';
      const title = e.url
        ? '<a class="tlink" href="' + esc(e.url) + '" target="_blank" rel="noopener" title="開啟原資料">' + esc(e.title) + '</a>'
        : '<button type="button" class="tlink tbtn" data-detail="' + e.id + '">' + esc(e.title) + '</button>';
      return '<li class="show' + (dayStart ? ' day-start' : ' day-cont') + (isLead ? ' lead' : '') + (animate && !isReduced() ? ' enter' : '') + '" data-id="' + e.id + '" data-day="' + esc(day) + '">' +
        '<div class="date"><span class="d1">' + esc(md(e.d)) + '</span>' + d2 + (e.time ? '<span class="d3">' + esc(e.time) + '</span>' : '') + '</div>' +
        '<div class="body">' +
          '<div class="toprow"><span class="tag ' + tagClass(e.type) + '"><i></i>' + esc(e.type || '節目') + '</span>' +
            (ongoing ? '<span class="run-tag">上演中</span>' : '') +
            (isLead ? '<span class="lead-label">' + (isExpo(e) ? '下一個開幕' : '下一個開演') + '</span>' : '') + listenHTML(e, playing) +
          '</div>' +
          '<h3 class="title">' + title + '</h3>' +
          '<div class="footrow"><span class="venue">' + esc(e.venue || '場地待定') + '</span><button type="button" class="watch" data-detail="' + e.id + '">睇詳情 →</button></div>' +
        '</div>' +
      '</li>';
    }).join('');
    showsEl.innerHTML = html;
    requestAnimationFrame(() => drawThread(true));
  }

  // ---------- 紅線（書脊裝訂） ----------
  const NS = 'http://www.w3.org/2000/svg';
  let threadRetry = 0;
  function svgEl(tag, attrs) { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; }
  function drawThread(animate) {
    if (state.flipping) { clearTimeout(threadRetry); threadRetry = setTimeout(() => drawThread(false), 560); return; }
    const sr = sheet.getBoundingClientRect();
    if (!sr.width) return;
    const mobile = isMobile();
    threadSvg.setAttribute('viewBox', '0 0 ' + sr.width + ' ' + sr.height);
    threadSvg.setAttribute('width', sr.width);
    threadSvg.setAttribute('height', sr.height);
    while (threadSvg.firstChild) threadSvg.removeChild(threadSvg.firstChild);
    const rows = Array.from(showsEl.querySelectorAll('.show.day-start'));
    if (!rows.length) return;
    const lr = listing.getBoundingClientRect();
    const x = mobile ? lr.left - sr.left + 21 : lr.left - sr.left - 1;
    const wk = document.querySelector('.weekline').getBoundingClientRect();
    const y0 = wk.bottom - sr.top + (mobile ? 9 : 12);
    const nodes = rows.map((li, i) => {
      const r = li.querySelector('.d1').getBoundingClientRect();
      return { x: x + (mobile ? 0 : (i % 2 ? 1.2 : -1.2)), y: r.top + r.height * 0.5 - sr.top };
    });
    const vis = nodes.filter((n) => n.y > 0);
    if (!vis.length) return;
    const y1 = vis[vis.length - 1].y + (mobile ? 44 : 52);
    const pts = [{ x: x, y: y0 }].concat(vis, [{ x: x, y: y1 }]);
    let d = 'M ' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q2 = pts[i], my = (p.y + q2.y) / 2;
      d += ' C ' + p.x.toFixed(1) + ' ' + my.toFixed(1) + ', ' + q2.x.toFixed(1) + ' ' + my.toFixed(1) + ', ' + q2.x.toFixed(1) + ' ' + q2.y.toFixed(1);
    }
    const path = svgEl('path', { d: d, fill: 'none', stroke: '#8C3A2E', 'stroke-width': mobile ? 2.1 : 1.8, 'stroke-linecap': 'round' });
    threadSvg.appendChild(path);
    vis.forEach((n) => {
      threadSvg.appendChild(svgEl('circle', { cx: n.x, cy: n.y, r: mobile ? 3.6 : 4.2, fill: '#FAF9F6', stroke: '#8C3A2E', 'stroke-width': mobile ? 1.9 : 2 }));
    });
    if (animate && !isReduced() && vis.length <= 16 && path.getTotalLength) {
      try {
        const len = path.getTotalLength();
        path.style.strokeDasharray = len; path.style.strokeDashoffset = len;
        path.style.transition = 'stroke-dashoffset .75s cubic-bezier(.4, 0, .2, 1)';
        requestAnimationFrame(() => requestAnimationFrame(() => { path.style.strokeDashoffset = '0'; }));
      } catch (e) {}
    }
  }

  // ---------- 試聽（真 peaks 波形） ----------
  const audio = new Audio();
  audio.preload = 'auto';
  const wave = $('dWave');
  let waveFile = '';
  function renderWave(file) {
    if (!wave || waveFile === file) return;
    waveFile = file;
    const peaks = PEAKS[file] || [];
    wave.innerHTML = peaks.map((p) => '<i style="height:' + Math.max(3, Math.round(p * 28)) + 'px"></i>').join('');
  }
  const DUR = 30;
  function fmtTime(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function syncAudition() {
    const playingId = state.playingId && !audio.paused ? state.playingId : null;
    document.querySelectorAll('.listen').forEach((btn) => {
      const on = btn.dataset.listen === playingId;
      btn.classList.toggle('playing', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.innerHTML = on ? '<span class="pause-ico"></span>暫停' : '試聽 0:30';
    });
    const dPlay = $('dPlay');
    if (dPlay) dPlay.classList.toggle('playing', !!playingId && state.detailId === playingId);
    const t = audio.currentTime || 0;
    if ($('dPlayerTime')) $('dPlayerTime').textContent = fmtTime(t) + ' / ' + fmtTime(DUR);
    if (wave) {
      const bars = wave.children, n = Math.round((Math.min(t, DUR) / DUR) * bars.length);
      for (let i = 0; i < bars.length; i++) bars[i].classList.toggle('on', i < n && !!playingId);
    }
  }
  audio.addEventListener('play', syncAudition);
  audio.addEventListener('pause', syncAudition);
  audio.addEventListener('timeupdate', syncAudition);
  audio.addEventListener('ended', () => { state.playingId = null; audio.currentTime = 0; syncAudition(); });
  function ensureSrc(a) {
    if (audio.dataset.file !== a.file) {
      audio.pause(); audio.dataset.file = a.file; audio.src = 'assets/audio/' + a.file; audio.currentTime = 0;
    }
    renderWave(a.file);
  }
  function toggleListen(id) {
    const e = findEntry(id), a = e && audioFor(e);
    if (!a) return;
    const sid = String(id);
    const same = state.playingId === sid && audio.dataset.file === a.file;
    if (same && !audio.paused) { audio.pause(); syncAudition(); return; }
    ensureSrc(a);
    state.playingId = sid;
    audio.play().catch(() => {});
    syncAudition();
  }
  function stopAudio() { try { audio.pause(); audio.currentTime = 0; } catch (e) {} state.playingId = null; syncAudition(); }

  // ---------- 節目頁 ----------
  const detail = $('detail');
  let lastFocus = null;
  function openDetail(id) {
    const e = findEntry(id);
    if (!e) return;
    const sid = String(id);
    state.detailId = sid; lastFocus = document.activeElement;
    $('dTag').className = 'tag ' + tagClass(e.type);
    $('dTag').innerHTML = '<i></i>' + esc(e.type || '節目');
    $('dDate').textContent = dateRange(e);
    $('dTitle').textContent = e.title;
    const desc = (e.desc || '').trim();
    $('dDesc').textContent = desc; $('dDesc').hidden = !desc;
    $('dVenue').textContent = e.venue || '場地待定';
    $('dTime').textContent = e.time || '—';
    const srcs = (e.sources || []).filter((s) => s && s.source);
    const srcNames = srcs.map((s) => SOURCES[s.source] || s.source);
    $('dSource').textContent = srcNames.length > 1 ? srcNames.join('、') + '（' + srcs.length + ' 個來源，已合併）' : (srcNames[0] || '—');
    const alsoBox = $('dAlso');
    if (alsoBox) {
      const other = srcs.slice(1).filter((s) => s.url);
      if (other.length) {
        alsoBox.hidden = false;
        alsoBox.innerHTML = '<span class="d-also-label">其他來源：</span>' + other.map((s) => '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(SOURCES[s.source] || s.source) + ' <span class="arr">↗</span></a>').join('');
      } else { alsoBox.hidden = true; alsoBox.innerHTML = ''; }
    }
    const link = $('dPrimary'), missing = $('dMissing');
    if (e.url) { link.href = e.url; link.hidden = false; missing.hidden = true; } else { link.hidden = true; missing.hidden = false; link.removeAttribute('href'); }
    const a = audioFor(e);
    $('player').hidden = !a;
    if (a) {
      $('dAudioLabel').textContent = a.label;
      renderWave(a.file);
      if (state.playingId && state.playingId !== sid) stopAudio();
      else if (!state.playingId) { try { if (audio.dataset.file !== a.file) { audio.pause(); audio.dataset.file = a.file; audio.src = 'assets/audio/' + a.file; audio.currentTime = 0; } } catch (err) {} }
    } else if (state.playingId) stopAudio();
    detail.hidden = false; document.body.classList.add('detail-open');
    const cb = detail.querySelector('.detail-close'); if (cb) cb.focus({ preventScroll: true });
    syncAudition();
  }
  function closeDetail(stop) {
    if (detail.hidden) return;
    detail.hidden = true; document.body.classList.remove('detail-open'); state.detailId = null;
    if (stop !== false) stopAudio();
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (e) {} }
  }
  detail.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Tab') return;
    const f = Array.from(detail.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])')).filter((el) => el.getClientRects().length > 0);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (ev.shiftKey && (document.activeElement === first || !detail.contains(document.activeElement))) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  });

  // ---------- 掀頁 ----------
  let paperAudio = null;
  function playPaper() {
    try {
      if (!paperAudio) { paperAudio = new Audio('assets/audio/f03_paper.mp3'); paperAudio.preload = 'auto'; paperAudio.volume = 0.55; }
      paperAudio.currentTime = 0; paperAudio.play().catch(() => {});
    } catch (e) {}
  }
  function flipTo(key) {
    if (state.flipping || !key || key === state.month || !MONTHS[key]) return;
    state.flipping = true; closeDetail(true); stopAudio();
    if (state.sfxOn) playPaper();
    sheet.classList.add('flip-out');
    setTimeout(() => {
      state.month = key;
      state.from = ''; state.to = ''; state.days = []; state.dayNote = '';
      state.manualIndex = false; state.currentDay = null; state.mobileGrid = false;
      $('mobileGridWrap').hidden = true;
      $('dateFrom').value = ''; $('dateTo').value = ''; $('dateNote').textContent = '';
      try { history.replaceState(null, '', '?month=' + key); } catch (e) {}
      $('placeInput').value = ''; state.place = '';
      syncIndexToggle();
      refresh(false);
      window.scrollTo(0, 0);
      sheet.classList.remove('flip-out'); sheet.classList.add('flip-in');
      void sheet.offsetWidth;
      requestAnimationFrame(() => {
        sheet.classList.remove('flip-in');
        setTimeout(() => { state.flipping = false; drawThread(false); applyRail(true); }, isReduced() ? 30 : 360);
      });
    }, isReduced() ? 20 : 300);
  }

  // ---------- 月版 ----------
  function bandEnd(e) {
    if (e.open) return '常設';
    if (e.d > TODAY) return md(e.d) + ' 起';
    return '至 ' + md(effEnd(e));
  }
  function renderCover() {
    const m = MONTHS[state.month], r = rangeBounds();
    $('eyYear').textContent = m.year; $('eyMonth').textContent = m.cn; $('eyEn').textContent = m.en;
    $('monthNum').textContent = m.num; $('monthNum').parentNode.setAttribute('aria-label', m.label);
    $('issue').textContent = m.label + '號';
    $('updated').textContent = CAL.updated || '';
    const q = state.place.trim();
    let base;
    if (r) base = MAPPED.filter((x) => overlap(x, r.start, r.end));
    else if (q) base = MAPPED.filter((x) => !isPast(x));
    else base = monthEntries(state.month);
    base = base.filter((x) => !isPast(x));
    const perf = base.filter((x) => !isExpo(x)).length, expo = base.filter(isExpo).length;
    const srcSet = new Set(base.map((x) => x.source).filter(Boolean));
    $('statPerf').textContent = perf; $('statExpo').textContent = expo; $('statSrc').textContent = srcSet.size;
    $('coverMeta').textContent = (r ? '範圍內 ' : q ? '搜尋範圍 ' : '') + base.length + ' 個節目與展覽 · 資料更新 ' + (CAL.updated || '');
    $('footSources').textContent = Array.from(srcSet).map((s) => SOURCES[s] || s).slice(0, 6).join('、') + (srcSet.size > 6 ? ' 等' : '');
    // 展出中（long-run，≥7 日，未完結；只有「全部」時顯示）
    const band = VIEW.band;
    const block = $('exhibitsBlock');
    const showBand = activeType() === '全部' && band.length > 0;
    block.hidden = !showBand;
    if (showBand) {
      $('expoCount').textContent = band.length + ' 檔';
      $('expoList').innerHTML = band.slice(0, 4).map((e) => '<li><button type="button" class="ex-item" data-id="' + e.id + '"><span class="ex-title">' + esc(e.title) + '</span><span class="ex-end">' + esc(bandEnd(e)) + '</span></button></li>').join('');
      $('expoMore').innerHTML = '全部 ' + VIEW.counts['展覽'] + ' 檔展覽 <span class="arr">→</span>';
    }
    // 下一幕／上一幕
    const nk = m.next || m.prev;
    if (nk) {
      const nm = MONTHS[nk], isNext = !!m.next;
      $('nextLabel').textContent = isNext ? '下一幕' : '上一幕';
      $('nextTitle').innerHTML = nm.label + ' <span class="arr">' + (isNext ? '→' : '←') + '</span>';
      $('nextInline').innerHTML = (isNext ? '下一幕' : '上一幕') + ' · ' + nm.label + ' <span class="arr">' + (isNext ? '→' : '←') + '</span>';
      $('nextTitle').dataset.target = nk; $('nextInline').dataset.target = nk; $('fold').dataset.target = nk;
      $('foldNum').textContent = nm.num; $('foldCn').textContent = nm.cn;
      $('fold').setAttribute('aria-label', (isNext ? '掀頁角：去 ' : '掀返：去 ') + nm.label);
      document.querySelector('.monnav-hint').textContent = isNext ? '或按 ← →' : '按 ← 掀返上一幕';
      $('nextTitle').hidden = false; $('nextLabel').hidden = false; $('nextInline').hidden = false; $('fold').hidden = false;
    } else {
      $('nextTitle').hidden = true; $('nextLabel').hidden = true; $('nextInline').hidden = true; $('fold').hidden = true;
    }
  }

  // ---------- 月曆（companion + mobile inline） ----------
  function renderMonthGrid() {
    const m = MONTHS[state.month];
    const first = new Date(+m.year, m.numInt - 1, 1);
    const start = (first.getDay() + 6) % 7;
    const total = new Date(+m.year, m.numInt, 0).getDate();
    const map = {};
    (VIEW ? VIEW.list : []).forEach((e) => { const day = viewDay(e); map[day] = (map[day] || 0) + 1; });
    let inner = ['一', '二', '三', '四', '五', '六', '日'].map((w) => '<span class="mg-wd" aria-hidden="true">' + w + '</span>').join('');
    for (let i = 0; i < 42; i++) {
      const dn = i - start + 1;
      if (dn < 1 || dn > total) { inner += '<span class="mg-cell is-blank" aria-hidden="true"></span>'; continue; }
      const iso = m.key + '-' + String(dn).padStart(2, '0');
      const count = map[iso] || 0;
      const cls = 'mg-cell' + (count ? ' has' : '') + (iso === TODAY ? ' today' : '') + (iso < TODAY ? ' past' : '') + (count ? '' : ' no-ev');
      if (count) inner += '<button type="button" class="' + cls + '" data-day="' + iso + '" aria-label="' + md(iso) + '，' + wkOf(iso) + '，' + count + ' 場，跳去當日">' + dn + '</button>';
      else inner += '<span class="' + cls + '" aria-hidden="true">' + dn + '</span>';
    }
    $('compGrid').innerHTML = inner; $('mobileGrid').innerHTML = inner;
    $('compGrid').setAttribute('aria-label', m.label + '月曆');
    $('mobileGrid').setAttribute('aria-label', m.label + '月曆');
    $('compMonth').textContent = m.label;
    $('mobileGridMonth').textContent = m.label;
    GRID = { cells: {}, dayKeys: [], days: {} };
    if (state.narrow) { /* nothing */ }
    Array.from($('compGrid').querySelectorAll('.mg-cell[data-day]')).forEach((el) => { GRID.cells[el.dataset.day] = el; });
    let last = '';
    VIEW.list.forEach((e) => { const day = viewDay(e); if (day !== last) { GRID.dayKeys.push(day); last = day; } (GRID.days[day] = GRID.days[day] || []).push(e); });
  }

  function updateCompanionDay(day, force) {
    const keys = GRID.dayKeys;
    if (!keys.length) {
      state.currentDay = null;
      $('compDay').textContent = '—'; $('compCount').textContent = '0 ' + unit(); $('compList').innerHTML = ''; $('compMore').hidden = true;
      $('compProg').textContent = '—';
      Object.keys(GRID.cells).forEach((k) => { GRID.cells[k].classList.remove('is-reading'); GRID.cells[k].removeAttribute('aria-current'); });
      return;
    }
    let target = day && keys.indexOf(day) >= 0 ? day : (day ? keys.find((k) => k >= day) : null) || keys[0];
    if (target === state.currentDay && !force) return;
    state.currentDay = target;
    Object.keys(GRID.cells).forEach((k) => {
      const el = GRID.cells[k], on = k === target;
      el.classList.toggle('is-reading', on);
      if (on) el.setAttribute('aria-current', 'date'); else el.removeAttribute('aria-current');
    });
    const items = GRID.days[target] || [];
    $('compDay').textContent = md(target) + ' · ' + wkOf(target) + (target === TODAY ? ' · 今日' : '');
    $('compCount').textContent = items.length + ' ' + unit();
    $('compList').innerHTML = items.slice(0, 4).map((e) => '<li><span class="cl-time">' + esc(e.time || '—') + '</span><button type="button" class="cl-title cl-open" data-detail="' + e.id + '">' + esc(e.title) + '</button></li>').join('');
    const more = items.length - 4;
    $('compMore').hidden = more <= 0;
    $('compMore').textContent = more > 0 ? '仲有 ' + more + ' ' + unit() + ' →' : '';
    $('compProg').textContent = md(target) + ' / ' + md(keys[keys.length - 1]);
  }

  function renderCompanion() {
    const m = MONTHS[state.month];
    // 「展出中」＝而家真係開緊嘅展覽（唔包未開幕）；「全部」視圖沿用長壽展 band 數目（避免同右頁列表重複）。
    const ongoingExpo = VIEW.u.filter((x) => isExpo(x) && x.d <= TODAY && effEnd(x) >= TODAY).length;
    $('compExpo').textContent = activeType() === '全部' ? (VIEW.band.length + ' 檔') : (ongoingExpo ? ongoingExpo + ' 檔' : '—');
    $('compAllExpo').hidden = VIEW.counts['展覽'] === 0;
    const nk = m.next || m.prev;
    if (nk) {
      const nm = MONTHS[nk], isNext = !!m.next;
      $('compNextLabel').textContent = isNext ? '下一幕' : '上一幕';
      $('compNext').innerHTML = nm.label + ' <span class="arr">' + (isNext ? '→' : '←') + '</span>';
      $('compNext').dataset.target = nk;
      $('compNext').hidden = false; $('compNextLabel').hidden = false;
    } else { $('compNext').hidden = true; $('compNextLabel').hidden = true; }
  }

  // ---------- 月份導航 / 字號 ----------
  function renderMonthNav() {
    const m = MONTHS[state.month];
    if (m.prev) { $('prevMonth').hidden = false; $('prevMonthLabel').textContent = MONTHS[m.prev].short; } else $('prevMonth').hidden = true;
    if (m.next) { $('nextMonth').hidden = false; $('nextMonthLabel').textContent = MONTHS[m.next].short; } else $('nextMonth').hidden = true;
    $('monthList').innerHTML = MONTH_KEYS.map((k) => '<button type="button" class="mon-link' + (k === state.month ? ' on' : '') + '" data-month="' + k + '" aria-pressed="' + (k === state.month) + '">' + esc(MONTHS[k].label) + '</button>').join('');
  }
  function applyFont() {
    document.documentElement.dataset.fs = state.fs;
    document.querySelectorAll('.fs').forEach((b) => { const on = b.dataset.fs === state.fs; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function setFont(v) {
    if (v !== 's' && v !== 'm' && v !== 'l') return;
    state.fs = v; applyFont();
    try { localStorage.setItem('muk_fs', v); } catch (e) {}
    requestAnimationFrame(() => { drawThread(false); if (railShown) updateCurrentByScroll(); });
  }

  // ---------- 篩選 UI ----------
  function syncFilterUI() {
    const any = isAnyFilter();
    $('weekendToggle').setAttribute('aria-checked', state.weekend ? 'true' : 'false');
    const wkr = document.querySelector('.wk-range');
    if (wkr) wkr.textContent = md(WEEKEND.start) + '–' + md(WEEKEND.end);
    $('weekendToggle').classList.toggle('on', state.weekend);
    const fb = $('filterToggle');
    fb.setAttribute('aria-expanded', state.filterOpen ? 'true' : 'false');
    fb.classList.toggle('is-open', state.filterOpen);
    $('filterMark').textContent = state.filterOpen ? '−' : '+';
    $('filterPanel').hidden = !state.filterOpen;
    const sum = filterSummaryText();
    $('filterSummary').textContent = sum; $('filterSummary').hidden = !sum;
    $('filterResetTop').hidden = !any;
    const act = activeType(), counts = VIEW ? VIEW.counts : {}, total = counts[act] || 0;
    const r = rangeBounds();
    const short = r ? '日期範圍' : (state.place.trim() ? '搜尋' : (state.weekend ? '今個週末' : (act === '全部' ? '全月' : act)));
    $('indexCount').textContent = short + ' ' + total + ' ' + (act === '展覽' ? '檔' : '場');
    document.querySelectorAll('#weekdayChips .wchip[data-days]').forEach((ch) => {
      const days = ch.dataset.days.split(',').map(Number);
      const on = days.length === 1 ? state.days.indexOf(days[0]) >= 0 : (days.length === state.days.length && days.every((d) => state.days.indexOf(d) >= 0));
      ch.classList.toggle('on', on); ch.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if ($('weekdayClear')) $('weekdayClear').hidden = !state.days.length;
    if ($('dateFrom').value !== state.from) $('dateFrom').value = state.from;
    if ($('dateTo').value !== state.to) $('dateTo').value = state.to;
    if ($('timeFrom').value !== state.tFrom) $('timeFrom').value = state.tFrom;
    if ($('timeTo').value !== state.tTo) $('timeTo').value = state.tTo;
    if (document.activeElement !== $('placeInput') && $('placeInput').value !== (state.place || '')) $('placeInput').value = state.place || '';
    applyFont();
  }
  function resetFilters() {
    state.type = '全部'; state.weekend = false; state.from = ''; state.to = ''; state.days = []; state.place = ''; state.tFrom = ''; state.tTo = '';
    $('placeInput').value = ''; $('dateFrom').value = ''; $('dateTo').value = ''; $('dateNote').textContent = '';
    refresh(false);
  }
  function applyDate() {
    let a = $('dateFrom').value, b = $('dateTo').value;
    if (!a && !b) { state.from = ''; state.to = ''; $('dateNote').textContent = ''; refresh(false); return; }
    if (!a) a = b; if (!b) b = a;
    if (a > b) { const t = a; a = b; b = t; $('dateFrom').value = a; $('dateTo').value = b; $('dateNote').textContent = '已對調日期'; }
    else $('dateNote').textContent = '';
    state.from = a; state.to = b;
    const mk = a.slice(0, 7);
    if (MONTHS[mk]) state.month = mk;
    state.manualIndex = false; state.currentDay = null;
    refresh(false);
    window.scrollTo({ top: 0, behavior: isReduced() ? 'auto' : 'smooth' });
  }

  // ---------- Rails（月版 ↔ 月曆索引） ----------
  function autoAllowed() {
    if (state.flipping || !VIEW || !VIEW.list.length || isMobile()) return false;
    const vh = window.innerHeight, sB = 0.5 * vh + 0.28 * vh;
    return (document.documentElement.scrollHeight - vh) >= sB + 120;
  }
  function shouldShowRail() {
    if (isMobile()) return false;
    if (state.manualIndex) return true;
    if (!autoAllowed()) return false;
    const vh = window.innerHeight, sA = 0.5 * vh, sB = sA + 0.28 * vh, y = window.scrollY;
    if (y >= sB) return true;
    if (y <= sA - 60) return false;
    return railShown;
  }
  function positionRail() {
    if (isMobile()) return;
    const b = $('indexbar').getBoundingClientRect().bottom;
    const top = Math.max(0, Math.round(b + 8));
    const h = Math.max(300, Math.round(window.innerHeight - top - 8));
    rail.style.setProperty('--railTop', top + 'px');
    rail.style.setProperty('--railH', h + 'px');
  }
  function applyRail(force) {
    positionRail();
    if (isMobile()) {
      if (railShown) { railShown = false; rail.classList.remove('is-index'); }
      $('plate').inert = false; $('plate').removeAttribute('aria-hidden'); $('plate').removeAttribute('inert');
      $('companion').inert = true; $('companion').setAttribute('inert', ''); $('companion').setAttribute('aria-hidden', 'true');
      $('rail').dataset.rail = 'plate';
      return;
    }
    const show = shouldShowRail();
    if (show === railShown && !force) return;
    railShown = show;
    rail.classList.toggle('is-index', show);
    rail.dataset.rail = show ? 'companion' : 'plate';
    const plate = $('plate'), comp = $('companion');
    plate.inert = show; comp.inert = !show;
    if (show) { plate.setAttribute('inert', ''); plate.setAttribute('aria-hidden', 'true'); comp.removeAttribute('inert'); comp.setAttribute('aria-hidden', 'false'); }
    else { plate.removeAttribute('inert'); plate.removeAttribute('aria-hidden', 'false'); comp.setAttribute('inert', ''); comp.setAttribute('aria-hidden', 'true'); }
    if (show) updateCurrentByScroll();
  }
  function updateCurrentByScroll() {
    const rows = Array.from(showsEl.querySelectorAll('.show.day-start'));
    if (!rows.length) return;
    const vh = window.innerHeight;
    const bar = $('indexbar').getBoundingClientRect();
    const base = Math.max(0, Math.min(vh, bar.bottom));
    const line = base + (vh - base) * 0.34;
    let cur = rows[0].dataset.day;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].getBoundingClientRect().top <= line) cur = rows[i].dataset.day; else break;
    }
    updateCompanionDay(cur, false);
  }
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (state.flipping) return;
      applyRail(false);
      if (railShown) updateCurrentByScroll();
    });
  }
  function jumpToDay(iso) {
    const row = showsEl.querySelector('.show[data-day="' + iso + '"]');
    if (!row) return;
    const barBottom = $('indexbar').getBoundingClientRect().bottom;
    const vh = window.innerHeight;
    // 將嗰日第一行擺喺閱讀線（34% 視窗）上面少少，highlight 就會落在嗰日，而唔會被下一日搶走
    const line = barBottom + (vh - barBottom) * 0.34;
    const y = row.getBoundingClientRect().top + window.scrollY - (line - 14);
    window.scrollTo({ top: Math.max(0, y), behavior: isReduced() ? 'auto' : 'smooth' });
    setTimeout(() => updateCompanionDay(iso, true), isReduced() ? 30 : 360);
  }
  function scrollToListing() {
    const barBottom = $('indexbar').getBoundingClientRect().bottom;
    const y = $('listing').getBoundingClientRect().top + window.scrollY - (barBottom + 12);
    window.scrollTo({ top: Math.max(0, y), behavior: isReduced() ? 'auto' : 'smooth' });
  }
  function syncIndexToggle() {
    const b = $('btnIndex');
    if (isMobile()) {
      const on = !!state.mobileGrid;
      $('mobileGridWrap').hidden = !on;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.classList.toggle('on', on);
      $('btnIndexLabel').textContent = on ? '收起' : '月曆';
    } else {
      const on = !!state.manualIndex;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.classList.toggle('on', on);
      $('btnIndexLabel').textContent = '月曆索引';
      $('mobileGridWrap').hidden = true;
    }
  }

  // ---------- 整頁渲染 ----------
  function refresh(animate) {
    VIEW = buildView();
    renderTabs(VIEW.counts);
    renderCover();
    renderMonthNav();
    syncFilterUI();
    renderList(animate);
    renderMonthGrid();
    renderCompanion();
    state.currentDay = null;
    updateCompanionDay(GRID.dayKeys[0] || null, true);
    syncAudition();
    requestAnimationFrame(() => {
      drawThread(animate);
      applyRail(true);
      if (railShown) updateCurrentByScroll();
    });
  }

  // ---------- 事件 ----------
  const sheet = $('sheet'), rail = $('rail'), showsEl = $('shows'), listing = $('listing'), threadSvg = $('thread');

  // tabs
  $('typeTabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('.tab'); if (!b) return;
    state.type = b.dataset.type;
    state.currentDay = null;
    refresh(false);
  });
  // weekend
  $('weekendToggle').addEventListener('click', () => { state.weekend = !state.weekend; state.currentDay = null; refresh(false); });
  // filter panel
  function setFilterOpen(open, focusBack) {
    state.filterOpen = !!open;
    syncFilterUI();
    if (!open && focusBack) { try { $('filterToggle').focus(); } catch (e) {} }
    if (open) { setTimeout(() => { try { $('dateFrom').focus(); } catch (e) {} }, 60); }
  }
  $('filterToggle').addEventListener('click', () => setFilterOpen(!state.filterOpen));
  $('filterDone').addEventListener('click', () => setFilterOpen(false, true));
  $('dateGo').addEventListener('click', applyDate);
  $('dateClear').addEventListener('click', () => { state.from = ''; state.to = ''; $('dateFrom').value = ''; $('dateTo').value = ''; $('dateNote').textContent = ''; state.currentDay = null; refresh(false); });
  ['dateFrom', 'dateTo'].forEach((id) => $(id).addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); applyDate(); } }));
  $('weekdayChips').addEventListener('click', (ev) => {
    const b = ev.target.closest('.wchip'); if (!b) return;
    if (b.id === 'weekdayClear') { state.days = []; }
    else {
      const days = b.dataset.days.split(',').map(Number);
      if (days.length === 1) { const i = state.days.indexOf(days[0]); if (i >= 0) state.days.splice(i, 1); else state.days.push(days[0]); }
      else {
        const all = days.length === state.days.length && days.every((d) => state.days.indexOf(d) >= 0);
        state.days = all ? [] : days.slice();
      }
    }
    state.currentDay = null;
    refresh(false);
  });
  let placeTimer = 0;
  $('placeInput').addEventListener('input', () => {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => { state.place = $('placeInput').value; state.currentDay = null; refresh(false); }, 120);
  });
  $('placeInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(placeTimer); state.place = $('placeInput').value; refresh(false); } if (ev.key === 'Escape') { $('placeInput').value = ''; state.place = ''; refresh(false); } });
  $('timeFrom').addEventListener('change', () => { state.tFrom = $('timeFrom').value; if (state.tFrom && state.tTo && state.tFrom > state.tTo) { state.tTo = state.tFrom; $('timeTo').value = state.tFrom; } refresh(false); });
  $('timeTo').addEventListener('change', () => { state.tTo = $('timeTo').value; if (state.tFrom && state.tTo && state.tFrom > state.tTo) { state.tFrom = state.tTo; $('timeFrom').value = state.tTo; } refresh(false); });
  $('filterReset').addEventListener('click', resetFilters);
  $('filterResetTop').addEventListener('click', resetFilters);

  // 展出中
  $('expoList').addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if (b) openDetail(b.dataset.id); });
  $('expoMore').addEventListener('click', () => { state.type = '展覽'; state.manualIndex = false; refresh(false); scrollToListing(); });
  // 節目列
  showsEl.addEventListener('click', (ev) => {
    const listen = ev.target.closest('[data-listen]');
    if (listen) { ev.stopPropagation(); toggleListen(listen.dataset.listen); return; }
    const clear = ev.target.closest('[data-empty-clear]'); if (clear) { resetFilters(); return; }
    const next = ev.target.closest('[data-empty-next]'); if (next) { flipTo(next.dataset.target); return; }
    const det = ev.target.closest('[data-detail]'); if (det) { ev.preventDefault(); openDetail(det.dataset.detail); return; }
    if (ev.target.closest('a')) return; // 真連結交返瀏覽器
    const row = ev.target.closest('.show'); if (row) openDetail(row.dataset.id);
  });
  // 詳情
  $('dPlay').addEventListener('click', () => { if (state.detailId) toggleListen(state.detailId); });
  detail.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) closeDetail(true); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (!detail.hidden) { closeDetail(true); return; }
      if (state.filterOpen) { setFilterOpen(false, true); return; }
    }
    if (ev.key === 'Tab' && !detail.hidden) return;
    if (!detail.hidden || state.flipping) return;
    if (ev.target && /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'ArrowRight') { const m = MONTHS[state.month]; if (m.next) flipTo(m.next); }
    if (ev.key === 'ArrowLeft') { const m = MONTHS[state.month]; if (m.prev) flipTo(m.prev); }
  });
  // 月份
  $('prevMonth').addEventListener('click', () => flipTo(MONTHS[state.month].prev));
  $('nextMonth').addEventListener('click', () => flipTo(MONTHS[state.month].next));
  $('nextTitle').addEventListener('click', () => flipTo($('nextTitle').dataset.target));
  $('nextInline').addEventListener('click', () => flipTo($('nextInline').dataset.target));
  $('fold').addEventListener('click', () => flipTo($('fold').dataset.target));
  $('monthList').addEventListener('click', (ev) => { const b = ev.target.closest('[data-month]'); if (b) flipTo(b.dataset.month); });
  // 月曆索引
  $('btnIndex').addEventListener('click', () => {
    if (isMobile()) { state.mobileGrid = !state.mobileGrid; syncIndexToggle(); if (state.mobileGrid) { try { $('mobileGridWrap').scrollIntoView({ behavior: isReduced() ? 'auto' : 'smooth', block: 'nearest' }); } catch (e) {} } }
    else { state.manualIndex = !state.manualIndex; syncIndexToggle(); applyRail(true); }
  });
  $('compBack').addEventListener('click', () => {
    state.manualIndex = false; syncIndexToggle();
    window.scrollTo({ top: 0, behavior: isReduced() ? 'auto' : 'smooth' });
    setTimeout(() => { applyRail(true); }, isReduced() ? 30 : 420);
  });
  $('compGrid').addEventListener('click', (ev) => { const b = ev.target.closest('.mg-cell[data-day]'); if (b) jumpToDay(b.dataset.day); });
  $('mobileGrid').addEventListener('click', (ev) => { const b = ev.target.closest('.mg-cell[data-day]'); if (b) jumpToDay(b.dataset.day); });
  $('compMore').addEventListener('click', () => { if (state.currentDay) jumpToDay(state.currentDay); });
  $('compList').addEventListener('click', (ev) => { const b = ev.target.closest('[data-detail]'); if (b) openDetail(b.dataset.detail); });
  $('compAllExpo').addEventListener('click', () => { state.type = '展覽'; state.currentDay = null; refresh(false); scrollToListing(); });
  $('compNext').addEventListener('click', () => flipTo($('compNext').dataset.target));
  // 字號
  document.querySelectorAll('.fs').forEach((b) => b.addEventListener('click', () => setFont(b.dataset.fs)));
  // 聲音 / 重播
  function syncSound() {
    const b = $('btnSound');
    if (!b) return;
    b.textContent = state.sfxOn ? '聲音：開' : '聲音：關';
    b.setAttribute('aria-pressed', state.sfxOn ? 'true' : 'false');
    b.classList.toggle('is-on', state.sfxOn);
    try { localStorage.setItem('muk_sound', state.sfxOn ? '1' : '0'); } catch (e) {}
    if (window.PilotOpening && window.PilotOpening.setSound) window.PilotOpening.setSound(state.sfxOn);
  }
  $('btnSound').addEventListener('click', () => { state.sfxOn = !state.sfxOn; syncSound(); });
  $('btnReplay').addEventListener('click', () => {
    closeDetail(true); stopAudio();
    syncSound();
    if (window.PilotOpening && window.PilotOpening.replay) window.PilotOpening.replay();
  });
  function onOpeningStart() { closeDetail(true); stopAudio(); }
  function onOpeningDone() { requestAnimationFrame(() => { drawThread(false); applyRail(true); }); }
  window.onOpeningStart = onOpeningStart;
  window.onOpeningDone = onOpeningDone;
  document.addEventListener('muk:opening:start', onOpeningStart);
  document.addEventListener('muk:opening:done', onOpeningDone);

  // scroll / resize
  window.addEventListener('scroll', onScroll, { passive: true });
  let rz = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      const n = window.innerWidth < 1280, mob = isMobile();
      if (mob) { state.manualIndex = false; }
      if (n !== state.narrow) {
        if (n && NARROW_TYPES.indexOf(state.type) < 0) state.type = '演出';
        else if (!n && state.type === '演出') state.type = '全部';
        state.narrow = n;
      }
      syncIndexToggle();
      refresh(false);
    }, 160);
  });

  // ---------- 初始化 ----------
  function init() {
    applyFont();
    // 星期 chips
    $('weekdayChips').innerHTML = WEEKDAYS.map((c) => '<button type="button" class="wchip" data-days="' + c.days.join(',') + '" aria-pressed="false">' + c.label + '</button>').join('') + '<button type="button" class="wchip wclear" id="weekdayClear" hidden>清除星期</button>';
    // 時間選項（由真資料）
    const times = Array.from(new Set(MAPPED.map((x) => x.time).filter(Boolean))).sort();
    const opts = '<option value="">任何</option>' + times.map((t) => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join('');
    $('timeFrom').innerHTML = opts; $('timeTo').innerHTML = opts;
    // 場地 datalist
    const places = Array.from(new Set(MAPPED.map((x) => x.venue).filter(Boolean))).sort();
    $('places').innerHTML = places.map((v) => '<option value="' + esc(v) + '"></option>').join('');
    syncIndexToggle();
    refresh(false);
    syncSound();
    setTimeout(syncSound, 350);
    applyRail(true);
    const redraw = () => requestAnimationFrame(() => { drawThread(false); if (railShown) updateCurrentByScroll(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(redraw);
    window.addEventListener('load', redraw);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
