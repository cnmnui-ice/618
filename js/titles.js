/* 小丑模拟器 - 黑色幽默称号(纯逻辑，可在 Node 中测试)
 * 根据玩家这一局的“行为”生成专属称号，最多 3 个，按嘲讽程度排序。
 *
 * ctx: {
 *   sum,    Engine.summarize 的结果
 *   ci,     Engine.clownIndex 的结果
 *   stats:  { flashTaken:[{id,price}], flashMissed:n, afterDrops:[{id,paid,now,diff}],
 *             friends:[{id,paid,price,diff}], reverts:[{id,shown,real}], scarce:{id:true} }
 * }
 */
(function (root) {
  'use strict';

  var E = root.Engine;
  var m = E.money;

  function metrics(level, ctx) {
    var sum = ctx.sum;
    var st = ctx.stats || {};
    var co = sum.co;
    var disc = E.r2((co.poolDisc || 0) + (co.couponDisc || 0));
    var lag = 0;      // 买得比“平时最低价”贵出来的钱(只算清单商品)
    level.items.forEach(function (it) {
      var ob = sum.obtained[it.id];
      if (!ob || it.role === 'extra' || ob.mode === 'presale') { return; }
      if (ob.price > it.minPrice) { lag += ob.price - it.minPrice; }
    });
    var cartReverts = (st.reverts || []).filter(function (r) {
      var ob = sum.obtained[r.id];
      return ob && ob.mode === 'plain';
    });
    var trapFlash = (st.flashTaken || []).filter(function (f) {
      var it = level.itemMap[f.id];
      return it && f.price > it.base * 0.98;
    });
    return {
      disc: disc,
      vs: E.r2(sum.P - sum.L),
      saved: E.r2(sum.B - sum.P),
      lag: E.r2(lag),
      usedCoupons: co.coupons.items.filter(function (c) { return c.ok; }).length,
      totalCoupons: level.coupons.length,
      revertCount: cartReverts.length,
      revertExtra: E.r2(cartReverts.reduce(function (s, r) { return s + (r.real - r.shown); }, 0)),
      trapFlash: trapFlash,
      dropCount: (st.afterDrops || []).length,
      dropLoss: E.r2((st.afterDrops || []).reduce(function (s, d) { return s + d.diff; }, 0)),
      friendCount: (st.friends || []).length,
      scarceCount: Object.keys(st.scarce || {}).length
    };
  }

  function compute(level, ctx) {
    var sum = ctx.sum;
    var ci = ctx.ci;
    var x = metrics(level, ctx);
    var list = [];
    function add(pri, icon, name, text) { list.push({ pri: pri, icon: icon, name: name, text: text }); }

    if (ci.score >= 85) {
      add(100, '🏆', '终极消费者', '商家感谢你为今年业绩作出的贡献。');
    }
    if (sum.forfeit > 0.005) {
      add(95, '🎰', '预售型赌徒', '定金 ' + m(sum.forfeit) + ' 付了，尾款不想付了。');
    }
    if (x.disc > 0.005 && sum.E > 0.005 && x.vs > 0.005) {
      add(90, '🤡', '满减型小丑', '为了省 ' + m(x.disc) + '，多花了 ' + m(x.vs) + '。');
    }
    if (x.totalCoupons >= 3 && x.usedCoupons === 0) {
      add(85, '🎫', '优惠券收藏家', '领了 ' + x.totalCoupons + ' 张券，一张都没用上。');
    }
    if (x.lag >= Math.max(5, sum.L * 0.03)) {
      add(80, '🔎', '价格追踪大师', '每天盯着价格，最后还是买贵了：比最低价多花 ' + m(x.lag) + '。');
    }
    if (x.trapFlash.length) {
      var f = x.trapFlash[0];
      var it = level.itemMap[f.id];
      add(78, '⚡', '秒杀受害者', '「' + it.name + '」限时 ' + m(f.price) + '，其实比日常价 ' + m(it.base) + ' 还贵。');
    }
    if (x.revertCount > 0) {
      add(74, '🛒', '购物车幻觉患者', x.revertCount + ' 件商品在购物车里悄悄恢复了原价，一共多付 ' + m(x.revertExtra) + '。');
    }
    if (x.dropCount > 0) {
      add(72, '📉', '刚买就降价专业户', x.dropCount + ' 次刚买完就降价，累计亏 ' + m(x.dropLoss) + '（商家：不支持价保）。');
    }
    if (sum.claimed > 0.005 && x.saved < -0.005) {
      add(70, '🧾', '划线价信徒', '平台说你省了 ' + m(sum.claimed) + '，实际多花 ' + m(-x.saved) + '。');
    }
    if (x.scarceCount >= 2) {
      add(66, '📦', '囤货焦虑症', '“仅剩 2 件”你信了 ' + x.scarceCount + ' 次——库存其实从来没少过。');
    }
    if (x.friendCount > 0) {
      add(60, '📱', '朋友圈比价输家', '朋友的截图，比你的账单诚实。');
    }

    if (!list.length) {
      if (ci.score <= 9) { add(50, '🥷', '价格刺客', '你把平台的算术题全做对了，商家连夜把你拉黑。'); }
      else if (ci.score < 30) { add(50, '🧠', '理性剁手侠', '该省的省了，该买的买了，商家很失望。'); }
      else { add(50, '🛍️', '普通消费者', '没踩到什么大坑，但也没占到什么便宜。'); }
    }
    list.sort(function (a, b) { return b.pri - a.pri; });
    return list.slice(0, 3);
  }

  /* “名场面回顾”：把这一局里被套路的瞬间列出来(用于结果页和海报) */
  function moments(level, ctx) {
    var x = metrics(level, ctx);
    var st = ctx.stats || {};
    var out = [];
    (st.flashTaken || []).forEach(function (f) {
      var it = level.itemMap[f.id];
      out.push('⚡ 30 秒内抢下「' + it.name + '」' + m(f.price) + (f.price > it.base * 0.98 ? '——其实比日常价还贵' : ''));
    });
    if (st.flashMissed) { out.push('⏳ 错过了 ' + st.flashMissed + ' 次限时秒杀，心里一直惦记'); }
    if (x.dropCount) { out.push('📉 ' + x.dropCount + ' 次刚买完就降价，累计亏 ' + m(x.dropLoss)); }
    if (x.friendCount) { out.push('📱 朋友晒单 ' + x.friendCount + ' 次，每次都比你便宜'); }
    if (x.revertCount) { out.push('🛒 ' + x.revertCount + ' 件商品加入购物车后恢复原价，多付 ' + m(x.revertExtra)); }
    if (x.scarceCount) { out.push('📦 被“仅剩 N 件”催着下单 ' + x.scarceCount + ' 次'); }
    if (ctx.sum.forfeit > 0.005) { out.push('🎰 定金 ' + m(ctx.sum.forfeit) + ' 打了水漂'); }
    return out;
  }

  var api = { compute: compute, moments: moments, metrics: metrics };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.Titles = api; }
})(typeof window !== 'undefined' ? window : global);
