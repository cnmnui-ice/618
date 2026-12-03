/* 小丑模拟器 - 规则引擎
 * 纯函数、无 DOM 依赖，浏览器与 Node 均可运行（便于自动化验证）。
 *
 * 时间：共 11 天，下标 0..10，0 = D-10，10 = 活动当天(D-Day)。
 * 非活动日购买：按当天价格立即成交，不享受任何活动优惠。
 * 活动当天结算：参与满减/直降（“池”）、店铺券、平台券；预售商品在活动日付尾款。
 *
 * 结算顺序：
 *   1) 优惠池(pool)：按商品活动价(预售品按预售价)计件/计额，同一商品一次只能进一个池
 *   2) 店铺券：基数 = 该店商品原额 - 该店专属池优惠
 *   3) 平台券：基数 = 总额 - 所有池优惠 - 店铺券优惠
 *   预售：定金 d 抵 k*d，即尾款 = 预售价 - k*d；定金在活动日前任意可售日支付。
 */
(function (root) {
  'use strict';

  var DAYS = 11;
  var EVENT = 10;
  var EPS = 1e-9;

  // 凑单品价值折算：清单外买来的东西不是纯浪费，多少有点用。
  // 按其日常价的 EXTRA_W 折算成“使用价值”，计算多花/少花和小丑指数时都会扣除。
  var EXTRA_W = 0.3;
  // 凑单/定金浪费占「必买品日常价总额」达到该比例，浪费项即拿满 25 分
  var WASTE_DIV = 0.18;
  function setExtraWeight(w) { EXTRA_W = w; }
  function extraWeight() { return EXTRA_W; }

  function r2(x) { return Math.round(x * 100) / 100; }

  function rng(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- 价格序列 ---------- */

  // 每个形状是 11 天的价格倍率(相对日常价)；叠加的随机波动见 series()
  var SHAPES = {
    flat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    // 先涨价、再“降价”：活动价看着像直降，其实比日常价还高
    rise: [1, 1, 1, 1.04, 1.09, 1.13, 1.16, 1.18, 1.18, 1.17, 1.05],
    // 真便宜：活动日确实比日常价低
    honest: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.88],
    // 一路缓降
    fall: [1.10, 1.09, 1.07, 1.05, 1.04, 1.02, 1.01, 1, 1, 0.99, 0.95]
  };

  function shapeOf(spec) {
    if (Array.isArray(spec)) { return spec.slice(); }
    if (typeof spec === 'string' && spec.indexOf('dip') === 0) {
      // dip:天数[:活动日倍率]  某天出现明显低价(前后两天也略低)
      var parts = spec.split(':');
      var d = +parts[1];
      var ev = parts[2] ? +parts[2] : 1.0;
      var m = SHAPES.flat.slice();
      m[d] = 0.80;
      if (d > 0) { m[d - 1] = 0.93; }
      if (d < EVENT - 1) { m[d + 1] = 0.93; }
      m[EVENT] = ev;
      return m;
    }
    return (SHAPES[spec] || SHAPES.flat).slice();
  }

  /* 价格序列 = 形状倍率 × 随机游走波动(最大约 ±12%)；活动日不加随机波动，只乘 hike。
   * hike：活动日“突然提价”倍率(商家套路：活动当天悄悄涨价，再配上划线价显示“立省”)。
   * 价格 >=100 取整，否则保留 1 位小数。 */
  function series(base, spec, seed, hike, vol) {
    var m = shapeOf(spec);
    var rnd = rng(seed);
    var span = vol === undefined ? 0.17 : vol;
    var cap = span * 0.72;       // 随机游走的上下限(默认约 ±12%)
    var walk = (rnd() - 0.5) * span;
    var out = [];
    for (var i = 0; i < DAYS; i++) {
      // 带惯性的随机游走：价格会连着涨几天或连着跌几天，而不是每天乱跳
      walk = Math.max(-cap, Math.min(cap, walk * 0.6 + (rnd() - 0.5) * span));
      var noise = 1 + walk;
      var mult = i === EVENT ? m[i] * (hike || 1) : m[i] * noise;
      var v = base * mult;
      out.push(base >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
    }
    return out;
  }
  function dayLabel(i) { return i === EVENT ? '活动日' : 'D-' + (EVENT - i); }

  /* ---------- 关卡预处理 ---------- */

  function prepare(level) {
    if (level._ready) { return level; }
    level.pools = level.pools || [];
    level.coupons = level.coupons || [];
    level.itemMap = {};
    level.storeMap = {};
    level.poolMap = {};
    level.couponMap = {};
    level.stores.forEach(function (s) { level.storeMap[s.id] = s; });
    level.pools.forEach(function (p) {
      p.tiers.sort(function (a, b) { return a.min - b.min; });
      level.poolMap[p.id] = p;
    });
    level.coupons.forEach(function (c) { level.couponMap[c.id] = c; });
    level.items.forEach(function (it) {
      it.promos = it.promos || [];
      it.eventPrice = it.prices[EVENT];
      // 高难度关卡规则：活动日价格比日常价低 4% 以上的“特价商品”，不能使用优惠券(也不计入券的使用门槛)
      it.noCoupon = !!(level.noCouponOnMarkdown && it.eventPrice <= it.base * 0.96 + EPS);
      var minP = Infinity, minD = 0;
      for (var d = 0; d < EVENT; d++) {
        if (it.prices[d] < minP - EPS) { minP = it.prices[d]; minD = d; }
      }
      // 限时秒杀价：只在某一天、限时可买；玩家如果抢到，就是那天的实际成交价
      if (it.flash && it.flash.price < minP - EPS) { minP = it.flash.price; minD = it.flash.day; }
      it.minPrice = minP;
      it.minDay = minD;
      // 购物车恢复原价：活动日商品页展示的“活动价”(baitPrice)比加入购物车后的真实价格(eventPrice)低
      it.baitPrice = it.bait ? (it.base >= 100 ? Math.round(it.eventPrice * it.bait) : Math.round(it.eventPrice * it.bait * 10) / 10) : 0;
      level.itemMap[it.id] = it;
    });
    level._ready = true;
    return level;
  }

  /* ---------- 优惠池 ---------- */

  function entryPrice(item, mode) {
    return mode === 'presale' ? item.presale.price : item.prices[EVENT];
  }

  function eligiblePools(level, item) {
    return item.promos.filter(function (id) { return level.poolMap[id]; });
  }

  function poolDiscount(pool, metric) {
    var t = pool.tiers;
    if (pool.step) {
      var off = Math.floor(metric / t[0].min + EPS) * t[0].off;
      return pool.cap ? Math.min(off, pool.cap) : off;
    }
    var res = 0;
    for (var i = 0; i < t.length; i++) {
      if (metric + EPS >= t[i].min) { res = t[i].off; }
    }
    return res;
  }

  function poolNext(pool, metric) {
    var t = pool.tiers;
    if (pool.step) {
      var need = t[0].min - (metric % t[0].min);
      if (pool.cap && poolDiscount(pool, metric) >= pool.cap) { return null; }
      return { need: r2(need), off: t[0].off };
    }
    for (var i = 0; i < t.length; i++) {
      if (metric + EPS < t[i].min) { return { need: r2(t[i].min - metric), off: t[i].off }; }
    }
    return null;
  }

  // entries: [{id, mode:'plain'|'presale'}]；assign: {itemId: poolId|'none'}
  function poolStage(level, entries, assign) {
    var raw = 0;
    var credit = 0;
    var byStore = {};
    var members = {};
    var poolOf = {};
    var nc = 0;
    entries.forEach(function (e) {
      var it = level.itemMap[e.id];
      var price = entryPrice(it, e.mode);
      raw += price;
      var bs = byStore[it.store] || (byStore[it.store] = { raw: 0, disc: 0, nc: 0 });
      bs.raw += price;
      if (it.noCoupon && e.mode !== 'presale') { bs.nc += price; nc += price; }
      if (e.mode === 'presale') { credit += it.presale.k * it.presale.deposit; }
      var el = eligiblePools(level, it);
      var pid = '';
      if (el.length) {
        var a = assign && assign[e.id];
        if (a === 'none') { pid = ''; }
        else if (a && el.indexOf(a) >= 0) { pid = a; }
        else { pid = el[0]; }
      }
      poolOf[e.id] = pid;
      if (pid) {
        var m = members[pid] || (members[pid] = { count: 0, amount: 0, ids: [] });
        m.count += 1;
        m.amount += price;
        m.ids.push(e.id);
      }
    });
    var pools = [];
    var discTotal = 0;
    level.pools.forEach(function (p) {
      var m = members[p.id] || { count: 0, amount: 0, ids: [] };
      var metric = p.metric === 'count' ? m.count : m.amount;
      var d = poolDiscount(p, metric);
      if (p.store && byStore[p.store]) { byStore[p.store].disc += d; }
      discTotal += d;
      pools.push({
        id: p.id, name: p.name, metric: r2(metric), discount: d,
        count: m.count, amount: r2(m.amount), ids: m.ids, next: poolNext(p, metric)
      });
    });
    return { raw: r2(raw), credit: credit, byStore: byStore, pools: pools, discTotal: discTotal, poolOf: poolOf, nc: nc };
  }

  /* ---------- 优惠券 ---------- */

  // sel: {storeId: couponId|'', platform: couponId|''}
  function couponStage(level, ps, sel) {
    var res = { total: 0, items: [], errors: [], valid: true };
    var chosen = [];
    Object.keys(sel || {}).forEach(function (k) {
      var c = level.couponMap[sel[k]];
      if (c) { chosen.push({ key: k, c: c }); }
    });
    var alone = chosen.filter(function (x) { return x.c.alone; })[0];
    if (alone && chosen.length > 1) {
      res.valid = false;
      res.errors.push('「' + alone.c.name + '」不能与其他优惠券同时使用');
      return res;
    }
    var storeTotal = 0;
    chosen.forEach(function (x) {
      if (x.c.scope !== 'store') { return; }
      var bs = ps.byStore[x.c.store];
      var base = bs ? Math.max(0, bs.raw - bs.disc - bs.nc) : 0;
      var ok = x.key === x.c.store && base + EPS >= x.c.min;
      res.items.push({ key: x.key, id: x.c.id, name: x.c.name, base: r2(base), min: x.c.min, off: ok ? x.c.off : 0, ok: ok });
      if (ok) { storeTotal += x.c.off; }
      else { res.errors.push('「' + x.c.name + '」未满足使用条件（需' + x.c.min + '元，当前' + r2(base) + '元' + (bs && bs.nc ? '，已扣除不能用券的特价商品 ' + r2(bs.nc) + ' 元' : '') + '）'); }
    });
    chosen.forEach(function (x) {
      if (x.c.scope !== 'platform') { return; }
      var base = Math.max(0, ps.raw - ps.discTotal - storeTotal - ps.nc);
      var ok = x.key === 'platform' && base + EPS >= x.c.min;
      res.items.push({ key: x.key, id: x.c.id, name: x.c.name, base: r2(base), min: x.c.min, off: ok ? x.c.off : 0, ok: ok });
      if (!ok) { res.errors.push('「' + x.c.name + '」未满足使用条件（需' + x.c.min + '元，当前' + r2(base) + '元' + (ps.nc ? '，已扣除不能用券的特价商品 ' + r2(ps.nc) + ' 元' : '') + '）'); }
    });
    res.total = res.items.reduce(function (s, i) { return s + i.off; }, 0);
    return res;
  }

  function couponCombos(level) {
    if (level._combos) { return level._combos; }
    var storeIds = Object.keys(level.storeMap);
    var combos = [{}];
    storeIds.forEach(function (sid) {
      var opts = [''].concat(level.coupons.filter(function (c) { return c.scope === 'store' && c.store === sid; })
        .map(function (c) { return c.id; }));
      var next = [];
      combos.forEach(function (cb) {
        opts.forEach(function (cid) { var n = {}; Object.keys(cb).forEach(function (k) { n[k] = cb[k]; }); n[sid] = cid; next.push(n); });
      });
      combos = next;
    });
    var plat = [''].concat(level.coupons.filter(function (c) { return c.scope === 'platform'; })
      .map(function (c) { return c.id; }));
    var all = [];
    combos.forEach(function (cb) {
      plat.forEach(function (pid) {
        var n = {}; Object.keys(cb).forEach(function (k) { n[k] = cb[k]; }); n.platform = pid;
        var chosen = Object.keys(n).filter(function (k) { return n[k]; }).map(function (k) { return level.couponMap[n[k]]; });
        var hasAlone = chosen.some(function (c) { return c.alone; });
        if (hasAlone && chosen.length > 1) { return; }
        all.push(n);
      });
    });
    level._combos = all;
    return all;
  }

  /* ---------- 活动日结算 ---------- */

  function checkout(level, entries, assign, sel) {
    var ps = poolStage(level, entries, assign);
    var cp = couponStage(level, ps, sel);
    var cash = ps.raw - ps.discTotal - (cp.valid ? cp.total : 0) - ps.credit;
    return {
      raw: ps.raw, pools: ps.pools, poolDisc: ps.discTotal, poolOf: ps.poolOf,
      byStore: ps.byStore, credit: ps.credit, coupons: cp,
      couponDisc: cp.valid ? cp.total : 0, cash: r2(Math.max(0, cash))
    };
  }

  /* ---------- 整局汇总 ---------- */

  // st: {early:{id:{day,price}}, deposits:{id:{day,amount}}, cart:{id:'plain'|'presale'}, assign, coupons}
  function summarize(level, st) {
    var entries = Object.keys(st.cart || {}).map(function (id) { return { id: id, mode: st.cart[id] }; });
    var co = checkout(level, entries, st.assign, st.coupons);
    var early = 0;
    var obtained = {};
    Object.keys(st.early || {}).forEach(function (id) {
      early += st.early[id].price;
      obtained[id] = { mode: 'early', day: st.early[id].day, price: st.early[id].price };
    });
    entries.forEach(function (e) {
      var it = level.itemMap[e.id];
      obtained[e.id] = { mode: e.mode, day: EVENT, price: entryPrice(it, e.mode) };
    });
    var deposits = 0;
    var forfeit = 0;
    Object.keys(st.deposits || {}).forEach(function (id) {
      var d = st.deposits[id].amount;
      deposits += d;
      if (!(st.cart && st.cart[id])) { forfeit += d; }
    });
    var B = 0, E = 0, L = 0, listTotal = 0;
    var missing = [];
    level.items.forEach(function (it) {
      if (obtained[it.id]) {
        if (it.role === 'extra') { E += it.base; } else { B += it.base; L += it.minPrice; }
        listTotal += it.list;
      } else if (it.role === 'must') { missing.push(it.id); }
    });
    var P = early + deposits + co.cash;
    // L：清单里买到的这些商品，如果平时(非活动日)每件都在最低价单独买，一共要花多少
    return {
      P: r2(P), B: r2(B), L: r2(L), E: r2(E), V: r2(EXTRA_W * E), Ne: r2(P - B - EXTRA_W * E), N: r2(P - B), early: r2(early), deposits: r2(deposits),
      forfeit: r2(forfeit), co: co, obtained: obtained, missing: missing,
      listTotal: r2(listTotal), claimed: r2(listTotal - P)
    };
  }

  /* ---------- 最优解搜索 ---------- */

  // 每件商品：0=不在活动日买(必买品→区间最低价提前买；可买品→低于日常价才买)、1=活动日原价买、2=预售(付定金+活动日尾款)
  // 搜索专用的快速券结算：任一已选券不满足条件即视为该组合不可用(等价组合会被另行枚举)
  function fastCombos(level) {
    if (level._fast) { return level._fast; }
    level._fast = couponCombos(level).map(function (sel) {
      var stores = [];
      var plat = null;
      Object.keys(sel).forEach(function (k) {
        if (!sel[k]) { return; }
        var c = level.couponMap[sel[k]];
        if (c.scope === 'store') { stores.push(c); } else { plat = c; }
      });
      return { sel: sel, stores: stores, plat: plat };
    });
    return level._fast;
  }

  function couponCashFast(ps, cb) {
    var total = 0;
    var i, c, bs, base;
    for (i = 0; i < cb.stores.length; i++) {
      c = cb.stores[i];
      bs = ps.byStore[c.store];
      base = bs ? Math.max(0, bs.raw - bs.disc - bs.nc) : 0;
      if (base + EPS < c.min) { return -1; }
      total += c.off;
    }
    if (cb.plat) {
      base = Math.max(0, ps.raw - ps.discTotal - total - ps.nc);
      if (base + EPS < cb.plat.min) { return -1; }
      total += cb.plat.off;
    }
    return total;
  }

  // optSet 为空：可买品自由选择(全局最优)；
  // optSet 非空：只能买其中列出的可买品且必须买到(“同样的清单下的最优解”，用来公平地给玩家打分)
  function optimum(level, optSet) {
    prepare(level);
    var items = level.items;
    var n = items.length;
    var combos = fastCombos(level);
    var state = new Array(n);
    var best = null;

    function leaf() {
      var earlyP = 0, B = 0, E = 0, dep = 0;
      var plan = { early: {}, deposits: {}, cart: {}, assign: {}, coupons: {} };
      var entries = [];
      var i, it, s;
      for (i = 0; i < n; i++) {
        it = items[i];
        s = state[i];
        if (s === 0) {
          var take = it.role === 'must' ||
            (it.role === 'optional' && (optSet ? !!optSet[it.id] : it.minPrice < it.base - EPS));
          if (take) {
            earlyP += it.minPrice;
            B += it.base;
            plan.early[it.id] = { day: it.minDay, price: it.minPrice };
          }
        } else {
          entries.push({ id: it.id, mode: s === 2 ? 'presale' : 'plain' });
          plan.cart[it.id] = s === 2 ? 'presale' : 'plain';
          if (s === 2) { dep += it.presale.deposit; plan.deposits[it.id] = { day: it.presale.from, amount: it.presale.deposit }; }
          if (it.role === 'extra') { E += it.base; } else { B += it.base; }
        }
      }
      var amb = entries.filter(function (e) { return eligiblePools(level, level.itemMap[e.id]).length > 1; });
      var assign = {};
      function tryAssign(k) {
        if (k === amb.length) {
          var ps = poolStage(level, entries, assign);
          for (var c = 0; c < combos.length; c++) {
            var off = couponCashFast(ps, combos[c]);
            if (off < 0) { continue; }
            var cash = ps.raw - ps.discTotal - off - ps.credit;
            var N = earlyP + dep + cash - B - EXTRA_W * E;
            if (best === null || N < best.N - EPS || (Math.abs(N - best.N) < EPS && E < best.E - EPS)) {
              var cps = {};
              Object.keys(combos[c].sel).forEach(function (k) { if (combos[c].sel[k]) { cps[k] = combos[c].sel[k]; } });
              best = {
                N: N, E: E,
                plan: {
                  early: plan.early, deposits: plan.deposits, cart: plan.cart,
                  assign: JSON.parse(JSON.stringify(assign)), coupons: cps
                }
              };
            }
          }
          return;
        }
        var el = eligiblePools(level, level.itemMap[amb[k].id]);
        for (var j = 0; j < el.length; j++) {
          assign[amb[k].id] = el[j];
          tryAssign(k + 1);
        }
      }
      tryAssign(0);
    }

    function dfs(i) {
      if (i === n) { leaf(); return; }
      var it = items[i];
      state[i] = 0; dfs(i + 1);
      // 不在 optSet 里的可买品：只能“不买”
      if (optSet && it.role === 'optional' && !optSet[it.id]) { return; }
      state[i] = 1; dfs(i + 1);
      if (it.presale) { state[i] = 2; dfs(i + 1); }
    }
    dfs(0);

    var sum = summarize(level, best.plan);
    return { plan: best.plan, sum: sum };
  }

  /* ---------- 小丑指数 ---------- */

  var TITLES = [
    { max: 9, name: '价格刺客', text: '你把平台的算术题全做对了，商家连夜给你拉黑。' },
    { max: 29, name: '精明买手', text: '偶尔吃点亏，但大体没被套路绕进去。' },
    { max: 49, name: '半只小丑', text: '红鼻子已经戴上了一半，自己还没发现。' },
    { max: 69, name: '合格小丑', text: '你以为薅到了羊毛，其实是羊在薅你。' },
    { max: 89, name: '资深小丑', text: '凑单、囤货、抢券，每一步都踩在套路上。' },
    { max: 100, name: '年度最佳小丑', text: '恭喜，你给平台贡献了 GMV，还觉得自己赚了。' }
  ];

  function mustBase(level) {
    return level.items.filter(function (i) { return i.role === 'must'; })
      .reduce(function (s, i) { return s + i.base; }, 0);
  }

  // 玩家实际拿到的可买品集合，用于求“同样清单下的最优解”
  function optionalSet(level, sum) {
    var set = {};
    level.items.forEach(function (it) {
      if (it.role === 'optional' && sum.obtained[it.id]) { set[it.id] = true; }
    });
    return set;
  }

  /* 小丑指数 = 距最优解的差距(0~50) + 比“平时分开买”还贵的钱(0~25) + 凑单/定金浪费(0~25)
   * 三项都以“必买商品日常价总额”为基数，保证各关卡之间可比；opt 为同样清单下的最优解，最优必为 0 分。 */
  function clownIndex(level, sum, opt) {
    var ref = Math.max(mustBase(level), 1);
    var gap = Math.max(0, sum.Ne - opt.sum.Ne) / ref;
    // 活动日买得比“平时每件都在最低价单独买”还贵的部分(含凑单花的钱)，最优解这一项为 0
    var loss = (Math.max(0, sum.P - sum.L - sum.V) - Math.max(0, opt.sum.P - opt.sum.L - opt.sum.V)) / ref;
    var waste = (((1 - EXTRA_W) * sum.E + sum.forfeit) - ((1 - EXTRA_W) * opt.sum.E + opt.sum.forfeit)) / ref;
    var a = Math.min(gap / 0.35, 1) * 50;
    var b = Math.min(Math.max(loss, 0) / 0.15, 1) * 25;
    var c = Math.min(Math.max(waste, 0) / WASTE_DIV, 1) * 25;
    var score = Math.max(0, Math.min(100, Math.round(a + b + c)));
    var title = TITLES.filter(function (t) { return score <= t.max; })[0];
    return { score: score, ref: ref, gap: gap, loss: loss, waste: waste, parts: { gap: a, loss: b, waste: c }, title: title };
  }

  /* ---------- 规则文案 ---------- */

  function money(x) {
    var v = Math.round(x * 100) / 100;
    return (v < 0 ? '-¥' : '¥') + Math.abs(v);
  }

  function describePool(level, p) {
    var scope = p.store ? level.storeMap[p.store].name : '跨店';
    var t = p.tiers.map(function (x) {
      return p.metric === 'count' ? '买满' + x.min + '件减' + money(x.off) : '满' + money(x.min) + '减' + money(x.off);
    });
    var txt;
    if (p.step) {
      txt = (p.metric === 'count' ? '每买满' + p.tiers[0].min + '件减' + money(p.tiers[0].off) : '每满' + money(p.tiers[0].min) + '减' + money(p.tiers[0].off)) +
        (p.cap ? '，最多减' + money(p.cap) : '');
    } else {
      txt = t.join('；');
    }
    return { scope: scope, name: p.name, text: txt };
  }

  function describeCoupon(level, c) {
    var scope = c.scope === 'platform' ? '平台券' : level.storeMap[c.store].name + '店铺券';
    return { scope: scope, name: c.name, text: '满' + money(c.min) + '减' + money(c.off) + (c.alone ? '（不可与其他券同用）' : '') };
  }

  var api = {
    DAYS: DAYS, EVENT: EVENT, r2: r2, money: money, setExtraWeight: setExtraWeight, extraWeight: extraWeight,
    series: series, dayLabel: dayLabel, prepare: prepare,
    eligiblePools: eligiblePools, entryPrice: entryPrice,
    poolStage: poolStage, couponStage: couponStage, couponCombos: couponCombos,
    checkout: checkout, summarize: summarize, optimum: optimum,
    clownIndex: clownIndex, mustBase: mustBase, optionalSet: optionalSet, TITLES: TITLES,
    describePool: describePool, describeCoupon: describeCoupon
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.Engine = api; }
})(typeof window !== 'undefined' ? window : this);

