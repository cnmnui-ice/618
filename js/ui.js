/* 小丑模拟器 - 界面与流程
 * 流程：首页选关 → 关卡简报 → 逐日购买(D-10 → 活动日，只进不退) → 活动日结算 → 小丑指数
 */
(function () {
  'use strict';

  var E = window.Engine;
  var Ev = window.Events;
  var Ti = window.Titles;
  var Po = window.Poster;
  var LEVELS = window.LEVELS;
  var EVENT = E.EVENT;
  var money = E.money;
  var FLASH_MS = 30000;   // 限时秒杀的真实倒计时：30 秒
  var $screen = document.getElementById('screen');
  var $topRight = document.getElementById('topbar-right');
  var $toast = document.getElementById('toast');
  var $modal = document.getElementById('modal');
  if (!$modal) {
    $modal = document.createElement('div');
    $modal.id = 'modal';
    $modal.className = 'modal';
    $modal.hidden = true;
    document.body.appendChild($modal);
  }

  /* ---------- 存档 ---------- */
  var KEY = 'clown-sim-v1';
  var P = { best: {}, done: {}, all: false };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && saved.best) { P = saved; }
  } catch (e) { /* 离线本地存储不可用时忽略 */ }
  function savePrefs() {
    try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) { /* ignore */ }
  }
  function unlocked(i) { return i === 0 || P.all || !!P.done[LEVELS[i - 1].id]; }

  /* ---------- 状态 ---------- */
  var S = { screen: 'home', idx: 0, lv: null };

  function resetRun() {
    S.day = 0;
    S.early = {};      // id -> {day, price}
    S.deposits = {};   // id -> {day, amount}
    S.cart = {};       // id -> 'plain' | 'presale'
    S.assign = {};
    S.coupons = {};
    S.todayEarly = {};
    S.todayDep = {};
    S.result = null;
    // 动态事件相关
    S.flash = {};          // id -> {price, until, taken, over}
    S.friendSeen = {};     // 已发过朋友截图的商品
    S.revertSeen = {};     // 已提示过“恢复原价”的商品
    S.queue = [];          // 等待弹出的事件弹窗
    S.log = [];            // 名场面：[{day, icon, text}]
    S.stats = { flashSeen: 0, flashTaken: [], flashMissed: 0, afterDrops: [], friends: [], reverts: [], scarce: {} };
    closeModal(true);
  }

  /* ---------- 弹窗(事件) ---------- */
  function fmtTime(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return '00:' + (s < 10 ? '0' : '') + s;
  }
  function logEvent(icon, text) { S.log.push({ day: S.day, icon: icon, text: text }); }

  function openModal(m) {
    var btns = (m.buttons || [{ label: '知道了', act: 'modal-close', cls: '' }]).map(function (b) {
      return '<button class="btn ' + (b.cls || '') + '" data-act="' + b.act + '"' + (b.id ? ' data-id="' + b.id + '"' : '') + '>' + b.label + '</button>';
    }).join('');
    $modal.innerHTML = '<div class="modal-card"><div class="modal-icon">' + m.icon + '</div><h3>' + esc(m.title) + '</h3>' +
      '<p>' + m.html + '</p><div class="actions-row">' + btns + '</div></div>';
    $modal.hidden = false;
    $modal.setAttribute('data-flash', m.flashId || '');
  }
  function closeModal(silent) {
    $modal.hidden = true;
    $modal.innerHTML = '';
    $modal.removeAttribute('data-flash');
    if (!silent) { setTimeout(pumpQueue, 150); }
  }
  function pumpQueue() {
    if (!$modal.hidden || !S.queue || !S.queue.length) { return; }
    openModal(S.queue.shift());
  }

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    $toast.textContent = msg;
    $toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { $toast.hidden = true; }, 2200);
  }
  function stars(n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }
  function item(id) { return S.lv.itemMap[id]; }
  function cartEntries() {
    return S.lv.items.filter(function (it) { return S.cart[it.id]; })
      .map(function (it) { return { id: it.id, mode: S.cart[it.id] }; });
  }
  function spent() {
    var s = 0;
    Object.keys(S.early).forEach(function (id) { s += S.early[id].price; });
    Object.keys(S.deposits).forEach(function (id) { s += S.deposits[id].amount; });
    return E.r2(s);
  }
  function owned(id) { return !!(S.early[id] || S.cart[id]); }
  function missingMusts() {
    return S.lv.items.filter(function (it) { return it.role === 'must' && !owned(it.id); });
  }

  function go(screen) {
    S.screen = screen;
    render();
    window.scrollTo(0, 0);
  }

  /* ---------- 规则文案 ---------- */
  function rulesHtml(lv) {
    var rows = [];
    lv.pools.forEach(function (p) {
      var d = E.describePool(lv, p);
      rows.push('<li><span class="tag promo">' + esc(d.scope) + '</span><b>' + esc(d.name) + '</b>：' + esc(d.text) + '</li>');
    });
    lv.coupons.forEach(function (c) {
      var d = E.describeCoupon(lv, c);
      rows.push('<li><span class="tag">' + esc(d.scope) + '</span><b>' + esc(d.name) + '</b>：' + esc(d.text) + '</li>');
    });
    (lv.notes || []).forEach(function (n) { rows.push('<li class="muted">' + esc(n) + '</li>'); });
    return '<ul class="rules">' + rows.join('') + '</ul>';
  }

  /* ---------- 首页 ---------- */
  function renderHome() {
    var cards = LEVELS.map(function (lv, i) {
      var ok = unlocked(i);
      var best = P.best[lv.id];
      return '<div class="lvcard' + (ok ? '' : ' locked') + '">' +
        '<div class="no">第 ' + lv.id + ' 关</div>' +
        '<h3>' + esc(lv.name) + '</h3>' +
        '<div class="stars">' + stars(lv.stars) + '</div>' +
        '<div class="best">' + (best === undefined ? '<span class="muted">尚未通关</span>' :
          '最佳小丑指数：<b>' + best + '</b>') + '</div>' +
        '<div style="margin-top:auto"><button class="btn small" data-act="start" data-lv="' + i + '"' + (ok ? '' : ' disabled') + '>' +
        (ok ? '进入' : '🔒 通关上一关解锁') + '</button></div></div>';
    }).join('');
    return '<section class="hero"><span class="nose">🤡</span>' +
      '<h1>小丑模拟器</h1>' +
      '<p>距离大促还有 10 天。清单上只有几样东西，但平台为你准备了满减、优惠券、预售定金和“先涨后降”。</p>' +
      '<p>每天决定买不买，只进不退。活动结束后，系统会告诉你——你到底是精明买手，还是年度小丑。</p></section>' +
      '<h2>选择关卡</h2><div class="levels">' + cards + '</div>';
  }

  /* ---------- 关卡简报 ---------- */
  function renderBriefing() {
    var lv = S.lv;
    var list = lv.items.filter(function (it) { return it.role !== 'extra'; }).map(function (it) {
      return '<tr><td>' + it.icon + ' ' + esc(it.name) + '</td><td>' +
        (it.role === 'must' ? '<span class="tag must">必买</span>' : '<span class="tag optional">可买</span>') +
        '</td><td class="num">' + money(it.base) + '</td></tr>';
    }).join('');
    return '<div class="panel"><h2>第 ' + lv.id + ' 关 · ' + esc(lv.name) + ' <span class="stars" style="color:var(--orange)">' + stars(lv.stars) + '</span></h2>' +
      '<p>' + esc(lv.story) + '</p></div>' +
      '<div class="cols2">' +
      '<div class="panel"><h3>你的购物清单</h3>' +
      '<table class="tbl"><tr><th>商品</th><th>类型</th><th class="num">日常价</th></tr>' + list + '</table>' +
      '<p class="small muted">必买品必须买到；可买品买不买随意，买了不算浪费。店里清单以外的商品，买了就算“凑单”。</p></div>' +
      '<div class="panel"><h3>📢 大促预告</h3>' +
      '<p><b>活动内容：未公布。</b>商家只说“有惊喜”，具体有什么优惠、门槛是多少，要到<b>活动当天</b>才知道。</p>' +
      '<p class="muted">小道消息（不一定准）：' + esc(lv.rumor || '暂无') + '</p></div></div>' +
      '<div class="panel"><h3>玩法</h3><ul class="rules">' +
      '<li>从 <b>D-10</b> 开始，每天可以决定买不买哪些商品，然后进入下一天。<b>只能往后，不能回头</b>。</li>' +
      '<li>非活动日购买：按当天价格<b>立即付款，没有任何优惠</b>。商品价格每天都在波动，请留意走势。</li>' +
      '<li><b>活动当天</b>才公布优惠内容，价格也可能涨、可能降、也可能和平时一样——早买有早买的把握，晚买有晚买的风险。</li>' +
      '<li>结算后，系统会算出<b>最优买法</b>，并给你打出“小丑指数”（0 最聪明，100 最小丑）。</li></ul>' +
      '<p><b>提示：</b>' + esc(lv.tip) + '</p></div>' +
      '<div class="actions-row"><button class="btn gray" data-act="home">返回</button>' +
      '<button class="btn big" data-act="begin">开始购物 ▶</button></div>';
  }

  /* ---------- 游戏界面 ---------- */
  function timelineHtml() {
    var chips = [];
    for (var i = 0; i < E.DAYS; i++) {
      var cls = 'chip' + (i < S.day ? ' past' : '') + (i === S.day ? ' now' : '') + (i === EVENT ? ' event' : '');
      chips.push('<div class="' + cls + '">' + (i === EVENT ? '🔥 ' : '') + E.dayLabel(i) + '</div>');
    }
    return '<div class="timeline">' + chips.join('') + '</div>';
  }

  function sparkHtml(it, day) {
    var arr = it.prices.slice(0, day + 1);
    arr[day] = Ev.displayPrice(it, day);
    var min = Math.min.apply(null, arr);
    var max = Math.max.apply(null, arr);
    var range = Math.max(max - min, 0.01);
    var w = 220, h = 30, pad = 4;
    var pts = arr.map(function (v, i) {
      var x = pad + i * (w - 2 * pad) / (E.DAYS - 1);
      var y = h - pad - (v - min) / range * (h - 2 * pad);
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    var last = pts[pts.length - 1].split(',');
    var line = pts.length > 1 ? '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#e8342a" stroke-width="2"/>' : '';
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + line +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="3.5" fill="#e8342a"/></svg>';
  }

  function trendHtml(it, day) {
    if (day === 0) { return ''; }
    var d = Ev.displayPrice(it, day) - it.prices[day - 1];
    var pct = d / it.prices[day - 1] * 100;
    if (Math.abs(pct) < 0.05) { return '<span class="trend-flat">较昨日持平</span>'; }
    return d > 0 ? '<span class="trend-up">▲ 较昨日 +' + pct.toFixed(1) + '%</span>'
      : '<span class="trend-down">▼ 较昨日 ' + pct.toFixed(1) + '%</span>';
  }

  // 活动内容在活动当天才公布：之前不显示任何优惠标签
  function promoTags(lv, it) {
    if (S.day !== EVENT) { return ''; }
    return it.promos.map(function (id) {
      return '<span class="tag promo">' + esc(lv.poolMap[id].name) + '</span>';
    }).join('') + (it.noCoupon ? '<span class="tag bad">特价·不可用券</span>' : '');
  }

  function itemActions(it) {
    var day = S.day;
    var ev = day === EVENT;
    var early = S.early[it.id];
    var id = it.id;
    var dep = S.deposits[id];
    var ps = it.presale;
    if (early) {
      return '<span class="tag good">已入手 · ' + E.dayLabel(early.day) + ' ' + money(early.price) + '</span>' +
        (S.todayEarly[id] ? '<button class="btn ghost small" data-act="undo" data-id="' + id + '">撤销</button>' : '');
    }
    if (!ev) {
      var html = '';
      if (dep) {
        html += '<span class="tag presale">已付定金 ' + money(dep.amount) + ' · ' + E.dayLabel(dep.day) + '</span>';
        if (S.todayDep[id]) { html += '<button class="btn ghost small" data-act="undodep" data-id="' + id + '">撤销定金</button>'; }
        return html;
      }
      var fl = flashLive(id);
      if (fl) {
        html += '<button class="btn small flash" data-act="flashbuy" data-id="' + id + '">⚡ 秒杀 ' + money(fl.price) +
          ' <span data-flash-timer="' + id + '">' + fmtTime(fl.until - Date.now()) + '</span></button>';
      }
      html += '<button class="btn small' + (fl ? ' gray' : '') + '" data-act="buy" data-id="' + id + '">今日入手 ' + money(it.prices[day]) + '</button>';
      if (ps && day >= ps.from && day <= ps.to) {
        html += '<button class="btn small green" data-act="deposit" data-id="' + id + '">付定金 ' + money(ps.deposit) + '</button>';
      }
      return html;
    }
    var mode = S.cart[id];
    if (mode === 'presale') {
      return '<span class="tag presale">尾款待付</span><button class="btn ghost small" data-act="forfeit" data-id="' + id + '">放弃尾款(定金不退)</button>';
    }
    if (mode === 'plain') {
      return '<span class="tag promo">已在购物车</span><button class="btn ghost small" data-act="remove" data-id="' + id + '">移出</button>';
    }
    if (dep) {
      return '<span class="tag bad">已放弃尾款，定金 ' + money(dep.amount) + ' 打水漂</span>' +
        '<button class="btn ghost small" data-act="regret" data-id="' + id + '">后悔了，补付尾款</button>';
    }
    return '<button class="btn small" data-act="add" data-id="' + id + '">加入购物车 ' + money(Ev.displayPrice(it, EVENT)) + '</button>';
  }

  /* 限时秒杀：仍在倒计时、且还没被抢走的才算“有效” */
  function flashLive(id) {
    var f = S.flash[id];
    if (!f || f.taken || f.over || Date.now() >= f.until) { return null; }
    return f;
  }

  function presaleNote(it) {
    var ps = it.presale;
    if (!ps) { return ''; }
    var dep = S.deposits[it.id];
    var win = E.dayLabel(ps.from) + ' ~ ' + E.dayLabel(ps.to);
    var tail = E.r2(ps.price - ps.k * ps.deposit);
    var txt = '预售价 ' + money(ps.price) + '；定金 ' + money(ps.deposit) + ' 抵 ' + money(ps.k * ps.deposit) +
      '，活动日付尾款 ' + money(tail) + '；定金窗口 ' + win;
    if (!dep && S.day < ps.from) { txt += '（尚未开启）'; }
    if (!dep && S.day > ps.to && S.day < EVENT) { txt += '（已结束）'; }
    return '<div class="presale-note">' + esc(txt) + '</div>';
  }

  function itemCard(it) {
    var day = S.day;
    var ev = day === EVENT;
    var price = Ev.displayPrice(it, day);
    var role = it.role === 'must' ? '<span class="tag must">必买</span>' : (it.role === 'optional' ? '<span class="tag optional">可买</span>' : '');
    var cls = 'item' + (S.early[it.id] ? ' owned' : '') + (S.cart[it.id] ? ' incart' : '');
    var off = Math.round((1 - price / it.list) * 100);
    var left = (!owned(it.id) && !S.deposits[it.id]) ? Ev.scarce(S.lv, it, day) : 0;
    var scarceTag = left ? '<span class="tag hot">🔥 仅剩 ' + left + ' 件</span>' : '';
    var fl = flashLive(it.id);
    var flashNote = fl ? '<div class="flash-note">⚡ 限时秒杀 <b>' + money(fl.price) + '</b>，仅剩 <span data-flash-timer="' + it.id + '">' + fmtTime(fl.until - Date.now()) + '</span></div>' : '';
    return '<div class="' + cls + '"><div class="item-top"><div class="icon">' + it.icon + '</div>' +
      '<div><div class="item-name">' + esc(it.name) + '</div><div>' + role + promoTags(S.lv, it) + scarceTag +
      (it.presale ? '<span class="tag presale">预售</span>' : '') + '</div></div></div>' + flashNote +
      '<div class="price-row"><span class="price"><small>¥</small>' + price + '</span>' +
      '<span class="strike">划线价 ' + money(it.list) + '</span>' +
      '<span class="tag bad">' + (ev ? '活动价 ' : '') + '“省' + off + '%”</span></div>' +
      '<div>' + trendHtml(it, day) + '</div>' + sparkHtml(it, day) + presaleNote(it) +
      '<div class="actions">' + itemActions(it) + '</div></div>';
  }

  function storesHtml() {
    var lv = S.lv;
    return lv.stores.map(function (st) {
      var its = lv.items.filter(function (it) { return it.store === st.id; });
      var pools = lv.pools.filter(function (p) { return p.store === st.id; }).map(function (p) {
        return '<span class="tag promo">' + esc(E.describePool(lv, p).name + '：' + E.describePool(lv, p).text) + '</span>';
      }).join('');
      var cps = lv.coupons.filter(function (c) { return c.store === st.id; }).map(function (c) {
        return '<span class="tag">' + esc(c.name + ' 满' + c.min + '减' + c.off) + '</span>';
      }).join('');
      var head = S.day === EVENT ? pools + cps : '<span class="tag">活动内容活动当天公布</span>';
      return '<div class="store"><div class="store-head"><b>🏬 ' + esc(st.name) + '</b>' + head + '</div>' +
        '<div class="items">' + its.map(itemCard).join('') + '</div></div>';
    }).join('');
  }

  function checklistHtml() {
    var lv = S.lv;
    var rows = lv.items.filter(function (it) { return it.role !== 'extra'; }).map(function (it) {
      var has = owned(it.id);
      var mark = has ? '<span class="ok">✔</span>' : (it.role === 'must' ? '<span class="no">✘</span>' : '<span class="opt">○</span>');
      return '<li>' + mark + '<span>' + it.icon + ' ' + esc(it.name) + '</span>' +
        (it.role === 'must' ? '<span class="tag must">必买</span>' : '<span class="tag optional">可买</span>') + '</li>';
    }).join('');
    return '<div class="panel"><h3>购物清单</h3><ul class="checklist">' + rows + '</ul></div>';
  }

  function checkoutHtml() {
    var lv = S.lv;
    var entries = cartEntries();
    var co = E.checkout(lv, entries, S.assign, S.coupons);
    var rows = entries.map(function (e) {
      var it = item(e.id);
      var price = E.entryPrice(it, e.mode);
      var el = E.eligiblePools(lv, it);
      var sel = '';
      if (el.length > 1) {
        sel = '参与：<select data-assign="' + it.id + '">' + el.map(function (pid) {
          return '<option value="' + pid + '"' + (co.poolOf[it.id] === pid ? ' selected' : '') + '>' + esc(lv.poolMap[pid].name) + '</option>';
        }).join('') + '<option value="none"' + (co.poolOf[it.id] === '' ? ' selected' : '') + '>不参与优惠</option></select>';
      } else if (el.length === 1) {
        sel = '<span class="tag promo">' + esc(lv.poolMap[el[0]].name) + '</span>';
      } else {
        sel = '<span class="tag">无可用优惠</span>';
      }
      return '<div class="cart-row"><span>' + it.icon + ' ' + esc(it.name) + (e.mode === 'presale' ? ' <span class="tag presale">尾款</span>' : '') +
        (it.noCoupon && e.mode !== 'presale' ? ' <span class="tag bad">特价·不可用券</span>' : '') +
        (S.revertSeen[it.id] && e.mode !== 'presale' ? ' <span class="tag bad">已恢复原价</span>' : '') +
        '</span><b>' + money(price) + '</b><div class="sub">' + sel + '</div></div>';
    }).join('');

    var poolRows = co.pools.filter(function (p) { return p.count > 0; }).map(function (p) {
      var line = '<div class="line-row' + (p.discount ? ' minus' : '') + '"><span>' + esc(p.name) + '（' + p.count + '件 / ' + money(p.amount) + '）</span><span>' +
        (p.discount ? '-' + money(p.discount) : '未满足') + '</span></div>';
      if (p.next) {
        var def = lv.poolMap[p.id];
        var need = def.metric === 'count' ? p.next.need + ' 件' : money(p.next.need);
        line += '<div class="hint">再凑 ' + need + ' 可' + (def.step ? '多' : '') + '减 ' + money(p.next.off) + '</div>';
      }
      return line;
    }).join('');

    // 优惠券选择
    var couponBox = '';
    lv.stores.forEach(function (st) {
      var cps = lv.coupons.filter(function (c) { return c.scope === 'store' && c.store === st.id; });
      if (!cps.length) { return; }
      couponBox += '<div class="coupon-box"><label>' + esc(st.name) + ' · 店铺券</label>' + couponSelect(st.id, cps) + '</div>';
    });
    var plats = lv.coupons.filter(function (c) { return c.scope === 'platform'; });
    if (plats.length) {
      couponBox += '<div class="coupon-box"><label>平台券</label>' + couponSelect('platform', plats) + '</div>';
    }

    var couponLines = co.coupons.items.map(function (c) {
      return '<div class="line-row' + (c.ok ? ' minus' : '') + '"><span>' + esc(c.name) + '</span><span>' +
        (c.ok ? '-' + money(c.off) : '不生效') + '</span></div>';
    }).join('');
    var warns = co.coupons.errors.map(function (m) { return '<div class="warn">⚠ ' + esc(m) + '</div>'; }).join('');

    var miss = missingMusts();
    var paidBefore = spent();
    var depLine = co.credit ? '<div class="line-row minus"><span>定金抵扣</span><span>-' + money(co.credit) + '</span></div>' : '';
    return '<div class="panel"><h3>🛒 活动日结算</h3>' +
      (rows || '<p class="muted small">购物车是空的，从左边选商品加入购物车。</p>') +
      (entries.length ? '<div style="margin-top:8px"><div class="line-row"><span>商品原价合计</span><span>' + money(co.raw) + '</span></div>' +
        poolRows + depLine + couponBox + couponLines + warns +
        '<div class="line-row total"><span>本次应付</span><span>' + money(co.cash) + '</span></div>' +
        '<div class="muted small">此前已支出（提前购买 + 定金）：' + money(paidBefore) + '</div></div>' : couponBox) +
      (miss.length ? '<div class="warn" style="margin-top:8px">还差必买品：' + miss.map(function (m) { return esc(m.name); }).join('、') + '</div>' : '') +
      '<div class="actions-row" style="margin:12px 0 0"><button class="btn big green" data-act="settle"' + (miss.length ? ' disabled' : '') + '>确认支付 · 结算</button></div></div>';
  }

  function couponSelect(key, cps) {
    var cur = S.coupons[key] || '';
    return '<select data-coupon="' + key + '"><option value="">不使用</option>' + cps.map(function (c) {
      return '<option value="' + c.id + '"' + (cur === c.id ? ' selected' : '') + '>' +
        esc(c.name + ' · 满' + c.min + '减' + c.off + (c.alone ? '（独占）' : '')) + '</option>';
    }).join('') + '</select>';
  }

  function renderGame() {
    var lv = S.lv;
    var ev = S.day === EVENT;
    var left = EVENT - S.day;
    var banner = ev
      ? '<div class="banner event">🔥 <b>活动日到了，今天的优惠内容公布了！</b>先看右侧“活动规则”，再选商品加入购物车、选择优惠后结算。<br>注意：商品的活动价可能涨、可能降、也可能和平时一样，对比一下“较昨日”走势。</div>'
      : '<div class="banner">距离大促还有 <b>' + left + '</b> 天。今天买的东西按当天价格<b>立即付款，没有任何优惠</b>；决定好后点“进入下一天”，<b>不能回头</b>。</div>';
    var side = checklistHtml();
    if (ev) {
      side += checkoutHtml();
    } else {
      side += '<div class="panel"><h3>钱包</h3><div class="wallet"><span>已支出</span><b>' + money(spent()) + '</b></div>' +
        '<div class="muted small">提前购买和预售定金都算已支出。</div></div>' +
        '<div class="actions-row" style="margin:0"><button class="btn big" data-act="next">进入下一天（' + E.dayLabel(S.day + 1) + '） ▶</button></div>';
    }
    if (ev) {
      side += '<details class="panel" open><summary><b>今日公布的活动规则</b></summary>' + rulesHtml(lv) + '</details>';
    } else {
      side += '<div class="panel"><h3>📢 大促预告</h3><div class="muted small">活动内容未公布，活动当天才知道。</div>' +
        (lv.rumor ? '<div class="small" style="margin-top:6px">小道消息：' + esc(lv.rumor) + '</div>' : '') + '</div>';
    }
    return timelineHtml() + banner + '<div class="gamebody"><section class="shop">' + storesHtml() + '</section><aside class="side">' + side + '</aside></div>';
  }

  /* ---------- 结果页 ---------- */
  function lowest(it) {
    var m = Infinity, d = 0;
    it.prices.forEach(function (p, i) { if (p < m - 1e-9) { m = p; d = i; } });
    if (it.flash && it.flash.price < m - 1e-9) { m = it.flash.price; d = it.flash.day; }
    return { price: m, day: d };
  }

  function buyNote(it, ob) {
    var low = lowest(it);
    if (ob.mode === 'presale') {
      var ps = it.presale;
      return '<span class="tag presale">预售</span>定金 ' + money(ps.deposit) + ' + 尾款，折后约 ' + money(E.r2(ps.price - (ps.k - 1) * ps.deposit));
    }
    if (ob.mode === 'early') {
      if (ob.price <= low.price + 0.05) { return '<span class="tag good">买在全程最低价</span>'; }
      return '<span class="tag bad">多花 ' + money(E.r2(ob.price - low.price)) + '</span>' + E.dayLabel(low.day) + ' 只要 ' + money(low.price);
    }
    var earlyMin = it.minPrice;
    var prev = it.prices[EVENT - 1];
    var hike = it.eventPrice / prev - 1;
    var hikeTag = (hike >= 0.04 ? '<span class="tag bad">活动当天悄悄涨价 +' + Math.round(hike * 100) + '%</span>' : '') +
      (it.noCoupon ? '<span class="tag bad">特价商品·不可用券</span>' : '');
    if (it.eventPrice > earlyMin + 0.05) {
      return hikeTag + '<span class="tag bad">活动价比 ' + E.dayLabel(it.minDay) + ' 还贵 ' + money(E.r2(it.eventPrice - earlyMin)) + '</span>' + E.dayLabel(it.minDay) + ' 只要 ' + money(earlyMin);
    }
    return hikeTag + '<span class="tag good">活动价不高于此前价格</span>';
  }

  function planHtml(opt) {
    var lv = S.lv;
    var p = opt.plan;
    var rows = [];
    Object.keys(p.early).forEach(function (id) {
      rows.push('<li>' + esc(item(id).name) + '：<b>' + E.dayLabel(p.early[id].day) + '</b> 入手，' + money(p.early[id].price) + '</li>');
    });
    var entries = Object.keys(p.cart).map(function (id) { return { id: id, mode: p.cart[id] }; });
    var co = E.checkout(lv, entries, p.assign, p.coupons);
    entries.forEach(function (e) {
      var it = item(e.id);
      var pool = co.poolOf[e.id] ? '，参与「' + esc(lv.poolMap[co.poolOf[e.id]].name) + '」' : '';
      if (e.mode === 'presale') {
        rows.push('<li>' + esc(it.name) + '：<b>' + E.dayLabel(p.deposits[e.id].day) + '</b> 付定金，<b>活动日</b>付尾款' + pool + '</li>');
      } else {
        rows.push('<li>' + esc(it.name) + '：<b>活动日</b>购买，' + money(it.prices[EVENT]) + pool + '</li>');
      }
    });
    var cps = Object.keys(p.coupons).map(function (k) { return esc(lv.couponMap[p.coupons[k]].name); });
    rows.push('<li>优惠券：' + (cps.length ? cps.join('、') : '一张都不用') + '</li>');
    return '<ul class="rules">' + rows.join('') + '</ul>';
  }

  function purchasesHtml(sum) {
    var rows = S.lv.items.filter(function (it) { return sum.obtained[it.id]; }).map(function (it) {
      var ob = sum.obtained[it.id];
      var role = it.role === 'must' ? '<span class="tag must">必买</span>' : it.role === 'optional' ? '<span class="tag optional">可买</span>' : '<span class="tag bad">凑单</span>';
      return '<tr><td>' + it.icon + ' ' + esc(it.name) + '</td><td>' + role + '</td><td>' +
        (ob.mode === 'early' ? E.dayLabel(ob.day) : (ob.mode === 'presale' ? '预售' : '活动日')) + '</td>' +
        '<td class="num">' + money(ob.price) + '</td><td>' + buyNote(it, ob) + '</td></tr>';
    }).join('');
    return '<table class="tbl"><tr><th>商品</th><th>类型</th><th>入手</th><th class="num">成交价</th><th>点评</th></tr>' + rows + '</table>' +
      (sum.forfeit ? '<p class="warn">⚠ 你付了定金却没付尾款，' + money(sum.forfeit) + ' 定金打了水漂。</p>' : '');
  }

  function renderResult() {
    var r = S.result;
    var sum = r.sum;
    var ci = r.ci;
    var saved = E.r2(sum.B - sum.P);
    var saveCls = saved > 0.005 ? 'good' : (saved < -0.005 ? 'bad' : '');
    var saveText = saved > 0.005 ? '实际省钱' : (saved < -0.005 ? '实际多花' : '实际省钱');
    var vs = E.r2(sum.P - sum.L);          // >0：比平时分开买还贵(未折算凑单品)
    var vsText = vs > 0.005 ? '比平时分开买多花' : '比平时分开买省了';
    var wPct = Math.round(E.extraWeight() * 100) + '%';
    var veff = E.r2(vs - sum.V);           // 扣掉凑单品的“使用价值”之后
    var hasExtra = sum.E > 0.005;
    var extraNote = hasExtra
      ? '你多买了日常价共 ' + money(sum.E) + ' 的清单外商品，它们不是你要的，只按日常价的 ' + wPct + ' 算作有 ' + money(sum.V) + ' 的价值。'
      : '';
    var verdict;
    if (veff > 0.005) {
      verdict = '<div class="banner event" style="margin:12px 0 0">🤡 <b>实锤：</b>你一共付了 ' + money(sum.P) + '，平时每件都在最低价单独买，只要 ' +
        money(sum.L) + '（差 ' + money(vs) + '）。' + extraNote + '折算后，参加活动反而<b>多花了 ' + money(veff) + '</b>。</div>';
    } else if (vs > 0.005) {
      verdict = '<div class="banner" style="margin:12px 0 0">🤔 你比平时分开买多付了 ' + money(vs) + '，但' + extraNote +
        '折算后差不多打平，只是你得到的是你并不需要的东西。</div>';
    } else {
      verdict = '<div class="banner" style="margin:12px 0 0">✅ 这次活动确实比平时分开买更划算：你付了 ' + money(sum.P) + '，平时最低价分开买要 ' + money(sum.L) + '，省了 <b>' + money(-vs) + '</b>' +
        (hasExtra ? '（还多拿了日常价 ' + money(sum.E) + ' 的凑单品）' : '') + '。</div>';
    }
    var gapText = (r.gopt.sum.Ne < r.opt.sum.Ne - 0.5)
      ? '<p class="small muted">另外：如果愿意把「可买品」也买下来，全局最优还能把净成本压到 ' + money(r.gopt.sum.Ne) + '。</p>' : '';
    var next = S.idx < LEVELS.length - 1;
    return '<div class="panel gauge-wrap"><div class="muted">第 ' + S.lv.id + ' 关 · ' + esc(S.lv.name) + '</div>' +
      '<div class="score">' + ci.score + '<small> / 100</small></div>' +
      '<div class="title-badge">' + (ci.score >= 50 ? '🤡 ' : '') + esc(ci.title.name) + '</div>' +
      '<p>' + esc(ci.title.text) + '</p>' +
      '<div class="bar"><span class="mark" style="left:' + ci.score + '%">▼</span></div>' +
      '<div class="bar-scale"><span>0 精明</span><span>50</span><span>100 小丑</span></div></div>' +
      titlesHtml(r) + posterHtml(r) +

      '<div class="panel"><h3>账单：平台说你赚了，真的吗？</h3><div class="bill">' +
      stat('划线价总额', money(sum.listTotal), '你买到的商品，平台展示的“原价”之和') +
      stat('平台说你省了', money(sum.claimed), '划线价总额 − 实付', saved < 0 ? 'bad' : '') +
      stat('你实际支付', money(sum.P), '含提前购买、定金、活动日应付') +
      stat('清单商品日常价', money(sum.B), '清单上买到的商品，平时的价格') +
      stat(saveText, money(Math.abs(saved)), '清单商品日常价 − 你实际支付（已计入凑单支出）', saveCls) +
      stat('凑单多买', money(sum.E), '清单以外商品的日常价总额；按 ' + wPct + ' 折算，算你得到 ' + money(sum.V) + ' 的使用价值', sum.E > 0 ? 'bad' : '') +
      stat('平时分开买的最低总价', money(sum.L), '清单里这些商品，平时每件都在最低价单独买，不凑单、不等活动') +
      stat(vsText, money(Math.abs(vs)), '你的实际支付 − 平时分开买的最低总价', vs > 0.005 ? 'bad' : 'good') +
      (hasExtra ? stat(veff > 0.005 ? '折算凑单品后多花' : '折算凑单品后省了', money(Math.abs(veff)), '上一项 − 凑单品的使用价值 ' + money(sum.V), veff > 0.005 ? 'bad' : 'good') : '') +
      '</div>' + verdict + '</div>' +

      '<div class="cols2"><div class="panel"><h3>小丑指数拆解</h3>' +
      part('距最优方案的差距', ci.parts.gap, 50, '同样的清单下(凑单品按 ' + wPct + ' 折价)，最优方案净成本 ' + money(r.opt.sum.Ne) + '，你是 ' + money(sum.Ne)) +
      part('比平时分开买还贵的钱', ci.parts.loss, 25, veff > 0.005 ? '平时最低价分开买只要 ' + money(sum.L) + '，折算凑单品价值后你多花了 ' + money(veff) : '没有比平时分开买更贵') +
      part('凑单 / 定金浪费', ci.parts.waste, 25, '多买清单外商品 ' + money(sum.E) + '，其中 ' + (100 - Math.round(E.extraWeight() * 100)) + '% 算浪费' + (sum.forfeit ? '；定金打水漂 ' + money(sum.forfeit) : '')) +
      '</div>' +
      '<div class="panel"><h3>最优买法（同样的清单）</h3>' + planHtml(r.opt) +
      '<p>最优实付 <b>' + money(r.opt.sum.P) + '</b>，比你' + (sum.P - r.opt.sum.P >= 0 ? '少花 <b>' + money(sum.P - r.opt.sum.P) + '</b>' : '多花 ' + money(r.opt.sum.P - sum.P) + '（因为你少买了东西）') + '。</p>' + gapText + '</div></div>' +

      '<div class="panel"><h3>你的购买明细</h3>' + purchasesHtml(sum) + '</div>' +
      logHtml() +
      '<div class="actions-row"><button class="btn gray" data-act="home">返回选关</button>' +
      '<button class="btn ghost" data-act="retry">再玩一次</button>' +
      (next ? '<button class="btn big" data-act="nextlevel">下一关 ▶</button>' : '') + '</div>' +
      (next ? '' : '<p class="muted small" style="text-align:center">你已通关全部关卡。愿你下个双十一，依然清醒。</p>');
  }

  function titlesHtml(r) {
    var ts = r.share.titles;
    if (!ts.length) { return ''; }
    return '<div class="panel"><h3>🏷 你的专属称号</h3><div class="titles">' + ts.map(function (t) {
      return '<div class="ttl"><div class="ttl-ic">' + t.icon + '</div><div><b>' + esc(t.name) + '</b><div class="small muted">' + esc(t.text) + '</div></div></div>';
    }).join('') + '</div></div>';
  }

  function posterHtml(r) {
    var sh = r.share;
    if (!sh.poster) { return ''; }
    return '<div class="panel poster-panel"><h3>📣 分享你的战绩</h3>' +
      '<img class="poster-img" alt="小丑模拟器结果海报" src="' + sh.poster + '">' +
      '<div class="actions-row"><button class="btn big" data-act="savepng">保存海报</button>' +
      '<button class="btn ghost" data-act="copytext">复制分享文案</button></div>' +
      '<p class="small muted" style="text-align:center">手机上也可以直接长按图片保存</p></div>';
  }

  function logHtml() {
    if (!S.log.length) { return ''; }
    return '<div class="panel"><h3>🎬 名场面回顾</h3><ul class="log">' + S.log.map(function (l) {
      return '<li><span class="muted small">' + E.dayLabel(l.day) + '</span> ' + l.icon + ' ' + esc(l.text) + '</li>';
    }).join('') + '</ul></div>';
  }

  function savePoster() {
    var sh = S.result && S.result.share;
    if (!sh || !sh.poster) { return; }
    var a = document.createElement('a');
    a.href = sh.poster;
    a.download = '小丑模拟器-第' + S.lv.id + '关-' + S.result.ci.score + '分.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast('海报已保存（若无反应请长按图片）');
  }

  function copyShare() {
    var text = S.result && S.result.share.share;
    if (!text) { return; }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      toast(ok ? '分享文案已复制' : '复制失败，请手动复制');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('分享文案已复制'); }, fallback);
    } else { fallback(); }
  }

  function stat(k, v, d, cls) {
    return '<div class="stat"><div class="k">' + k + '</div><div class="v ' + (cls || '') + '">' + v + '</div><div class="d">' + d + '</div></div>';
  }
  function part(name, pts, max, note) {
    return '<div class="part"><div><b>' + name + '</b>：' + Math.round(pts) + ' / ' + max + '</div>' +
      '<div class="meter"><i style="width:' + Math.round(pts / max * 100) + '%"></i></div><div class="small muted">' + esc(note) + '</div></div>';
  }

  /* ---------- 渲染入口 ---------- */
  function render() {
    var html = '';
    var right = '';
    if (S.screen === 'home') {
      html = renderHome();
      right = '<button class="link" data-act="unlock">解锁全部关卡</button>';
    } else if (S.screen === 'briefing') {
      html = renderBriefing();
    } else if (S.screen === 'game') {
      html = renderGame();
      right = '<span>第 ' + S.lv.id + ' 关 · ' + esc(S.lv.name) + '</span><button class="link" data-act="restart">重新开始</button>';
    } else if (S.screen === 'result') {
      html = renderResult();
    }
    $screen.innerHTML = html;
    $topRight.innerHTML = right;
  }

  /* ---------- 行为 ---------- */
  function startLevel(i) {
    if (!unlocked(i)) { return; }
    S.idx = i;
    S.lv = E.prepare(LEVELS[i]);
    resetRun();
    go('briefing');
  }

  /* 下单时若页面上挂着“仅剩 N 件”，记为被催单 */
  function noteScarce(it) {
    var left = Ev.scarce(S.lv, it, S.day);
    if (left && !S.stats.scarce[it.id]) {
      S.stats.scarce[it.id] = true;
      logEvent('🔥', '看到「仅剩 ' + left + ' 件」，你立刻下单了「' + it.name + '」');
    }
  }

  function buyEarly(id, flash) {
    var it = item(id);
    if (owned(id) || S.deposits[id]) { return; }
    var f = flash ? flashLive(id) : null;
    var price = f ? f.price : it.prices[S.day];
    S.early[id] = { day: S.day, price: price, flash: !!f };
    S.todayEarly[id] = true;
    noteScarce(it);
    if (f) {
      f.taken = true;
      S.stats.flashTaken.push({ id: id, price: price });
      logEvent('⚡', '抢到限时秒杀「' + it.name + '」 ' + money(price));
      toast('⚡ 秒杀成功 ' + money(price));
    }
    render();
  }

  function undoEarly(id) {
    if (!S.todayEarly[id]) { return; }
    var f = S.flash[id];
    if (S.early[id] && S.early[id].flash && f) {
      f.taken = false;
      S.stats.flashTaken = S.stats.flashTaken.filter(function (x) { return x.id !== id; });
    }
    delete S.early[id];
    delete S.todayEarly[id];
    render();
  }

  /* 加入购物车：若是“恢复原价”套路，弹出提示 */
  function addToCart(id) {
    var it = item(id);
    if (owned(id)) { return; }
    S.cart[id] = 'plain';
    noteScarce(it);
    var r = Ev.revertInfo(it);
    if (r && !S.revertSeen[id]) {
      S.revertSeen[id] = true;
      S.stats.reverts.push({ id: id, shown: r.shown, real: r.real });
      var d = Ev.describe(S.lv, { type: 'revert', itemId: id });
      logEvent(d.icon, d.log);
      S.queue.push({ icon: d.icon, title: d.title, html: esc(d.text) });
    }
    render();
    pumpQueue();
  }

  /* 限时秒杀倒计时：每 250ms 刷新倒计时文字，到点就作废 */
  setInterval(function () {
    if (S.screen !== 'game' || !S.flash) { return; }
    var now = Date.now();
    var changed = false;
    Object.keys(S.flash).forEach(function (id) {
      var f = S.flash[id];
      if (f.taken || f.over) { return; }
      if (now >= f.until) {
        f.over = true;
        S.stats.flashMissed += 1;
        logEvent('⌛', '「' + item(id).name + '」的限时秒杀结束了，你没抢');
        toast('⌛ 秒杀已结束');
        if ($modal.getAttribute('data-flash') === id) { closeModal(); }
        changed = true;
      }
    });
    if (changed) { render(); return; }
    var spans = document.querySelectorAll('[data-flash-timer]');
    Array.prototype.forEach.call(spans, function (sp) {
      var f = S.flash[sp.getAttribute('data-flash-timer')];
      if (f) { sp.textContent = fmtTime(f.until - now); }
    });
  }, 250);

  function payDeposit(id) {
    var it = item(id);
    var ps = it.presale;
    if (!ps || S.day < ps.from || S.day > ps.to || S.deposits[id] || S.early[id]) { return; }
    S.deposits[id] = { day: S.day, amount: ps.deposit };
    S.todayDep[id] = true;
    toast('已付定金 ' + money(ps.deposit) + '，活动日需要付尾款，不付定金不退哦');
    render();
  }

  function undoDeposit(id) {
    if (!S.todayDep[id]) { return; }
    delete S.deposits[id];
    delete S.todayDep[id];
    render();
  }

  function nextDay() {
    if (S.day >= EVENT) { return; }
    // 过夜：还没抢的秒杀直接作废(没过期也算错过)
    Object.keys(S.flash).forEach(function (id) {
      var f = S.flash[id];
      if (!f.taken && !f.over) {
        f.over = true;
        S.stats.flashMissed += 1;
        logEvent('⌛', '你没抢「' + item(id).name + '」的限时秒杀，睡了一觉');
      }
    });
    closeModal(true);
    S.day += 1;
    S.todayEarly = {};
    S.todayDep = {};
    if (S.day === EVENT) {
      Object.keys(S.deposits).forEach(function (id) { S.cart[id] = 'presale'; });
      toast('🔥 活动日到了！优惠今天才生效');
    }
    S.queue = [];
    Ev.dayEvents(S.lv, S.day, { early: S.early, deposits: S.deposits, friendSeen: S.friendSeen }).forEach(function (e) {
      var d = Ev.describe(S.lv, e);
      if (e.type === 'flash') {
        S.flash[e.itemId] = { price: e.price, until: Date.now() + FLASH_MS, taken: false, over: false };
        S.stats.flashSeen += 1;
        S.queue.push({
          icon: d.icon, title: d.title, flashId: e.itemId,
          html: esc(d.text) + '<br><b class="countdown">⏱ 剩余 <span data-flash-timer="' + e.itemId + '">' + fmtTime(FLASH_MS) + '</span></b>',
          buttons: [
            { label: '⚡ 马上抢 ' + money(e.price), act: 'flashbuy', id: e.itemId, cls: 'flash' },
            { label: '再想想', act: 'modal-close', cls: 'ghost' }
          ]
        });
      } else {
        if (e.type === 'afterdrop') { S.stats.afterDrops.push({ id: e.itemId, paid: e.paid, now: e.now, diff: e.diff }); }
        if (e.type === 'friend') { S.friendSeen[e.itemId] = true; S.stats.friends.push({ id: e.itemId, paid: e.paid, price: e.price, diff: e.diff }); }
        logEvent(d.icon, d.log);
        S.queue.push({ icon: d.icon, title: d.title, html: esc(d.text) });
      }
    });
    render();
    window.scrollTo(0, 0);
    pumpQueue();
  }

  /* 结算页的称号、名场面、海报、分享文案 */
  function buildShare(sum, opt, ci) {
    var lv = S.lv;
    var ctx = { sum: sum, opt: opt, ci: ci, stats: S.stats };
    var titles = Ti.compute(lv, ctx);
    var moments = Ti.moments(lv, ctx);
    var url = /^https?:/.test(location.protocol) ? location.origin + location.pathname : '';
    var vs = E.r2(sum.P - sum.L);
    var stats = [
      ['平台宣称“已省”', money(sum.claimed), '#e53935'],
      ['我实际花了', money(sum.P)],
      ['平时分开买只要', money(sum.L)],
      [vs > 0 ? '比平时多花' : '比平时省了', money(Math.abs(vs)), vs > 0 ? '#e53935' : '#2e9e5b'],
      ['凑单多买', money(sum.E)],
      ['最优方案只需', money(opt.sum.P)]
    ];
    var data = {
      levelNo: lv.id, levelName: lv.name, score: ci.score, rank: ci.title,
      titles: titles, stats: stats, moments: moments,
      dateText: new Date().toLocaleDateString('zh-CN'), url: url
    };
    var posterUrl = '';
    try { posterUrl = Po.make(data).toDataURL('image/png'); } catch (e) { posterUrl = ''; }
    var share = '🤡 我在《小丑模拟器》第' + lv.id + '关拿到 ' + ci.score + ' 分（' + ci.title.name + '）。' +
      (titles.length ? '称号「' + titles[0].name + '」：' + titles[0].text + ' ' : '') + '你也来测测？' + url;
    return { titles: titles, moments: moments, poster: posterUrl, share: share };
  }

  function settle() {
    if (S.day !== EVENT || missingMusts().length) { return; }
    var st = { early: S.early, deposits: S.deposits, cart: S.cart, assign: S.assign, coupons: S.coupons };
    var sum = E.summarize(S.lv, st);
    var opt = E.optimum(S.lv, E.optionalSet(S.lv, sum));
    var gopt = E.optimum(S.lv, null);
    var ci = E.clownIndex(S.lv, sum, opt);
    closeModal(true);
    S.queue = [];
    S.result = { sum: sum, opt: opt, gopt: gopt, ci: ci };
    S.result.share = buildShare(sum, opt, ci);
    var id = S.lv.id;
    P.done[id] = true;
    if (P.best[id] === undefined || ci.score < P.best[id]) { P.best[id] = ci.score; }
    savePrefs();
    go('result');
  }

  function act(name, d) {
    switch (name) {
      case 'home': go('home'); break;
      case 'start': startLevel(+d.lv); break;
      case 'begin': resetRun(); go('game'); break;
      case 'buy': buyEarly(d.id); break;
      case 'undo': undoEarly(d.id); break;
      case 'deposit': payDeposit(d.id); break;
      case 'undodep': undoDeposit(d.id); break;
      case 'next': nextDay(); break;
      case 'add': addToCart(d.id); break;
      case 'flashbuy': closeModal(true); buyEarly(d.id, true); setTimeout(pumpQueue, 150); break;
      case 'modal-close': closeModal(); break;
      case 'savepng': savePoster(); break;
      case 'copytext': copyShare(); break;
      case 'remove': delete S.cart[d.id]; render(); break;
      case 'forfeit': delete S.cart[d.id]; toast('你放弃了尾款，定金不退'); render(); break;
      case 'regret': if (S.deposits[d.id]) { S.cart[d.id] = 'presale'; render(); } break;
      case 'settle': settle(); break;
      case 'retry': startLevel(S.idx); break;
      case 'nextlevel': startLevel(Math.min(S.idx + 1, LEVELS.length - 1)); break;
      case 'unlock': P.all = true; savePrefs(); render(); toast('已解锁全部关卡'); break;
      case 'restart':
        if (window.confirm('确定重新开始本关吗？当前进度会丢失。')) { resetRun(); go('game'); }
        break;
      default: break;
    }
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act]');
    if (!el || el.disabled) { return; }
    ev.preventDefault();
    act(el.getAttribute('data-act'), {
      id: el.getAttribute('data-id'), lv: el.getAttribute('data-lv')
    });
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.hasAttribute('data-assign')) {
      S.assign[t.getAttribute('data-assign')] = t.value;
      render();
    } else if (t.hasAttribute('data-coupon')) {
      S.coupons[t.getAttribute('data-coupon')] = t.value;
      render();
    }
  });

  // 暴露给自动化测试
  window.ClownGame = { S: S, act: act, render: render, P: P };

  render();
})();
