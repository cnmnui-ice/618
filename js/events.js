/* 小丑模拟器 - 商家套路动态事件(纯逻辑，无 DOM，可在 Node 中测试)
 *
 * 事件种类：
 *   flash     限时秒杀：某天只有一小段时间的低价(关卡数据 item.flash)
 *   afterdrop 刚买完就降价：昨天入手，今天价格比你买的低
 *   friend    朋友发来截图：同一件商品，别人买得比你便宜
 *   revert    购物车商品恢复原价：商品页展示的价格 < 加入购物车后的真实价格(item.bait)
 *   scarce    库存告急：“仅剩 N 件”——假的，只用来催单(scarce() 只给文案，不影响库存)
 */
(function (root) {
  'use strict';

  var E = root.Engine;
  var EVENT = E.EVENT;

  /* 确定性伪随机：同一关、同一商品、同一天，结果永远一样(便于复盘和测试) */
  function hash(a, b, c) {
    var h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h = h ^ (h >>> 16);
    return (h >>> 0) / 4294967296;
  }

  /* 库存告急：返回“仅剩几件”(2~4)，0 表示今天没有这个提示。活动日更频繁。 */
  function scarce(level, it, day) {
    var idx = level.items.indexOf(it);
    var p = day === EVENT ? 0.4 : 0.2;
    if (hash(level.id, idx + 1, day + 7) >= p) { return 0; }
    return 2 + Math.floor(hash(level.id, idx + 11, day + 3) * 3);
  }

  /* 活动日商品页展示的价格(可能比加入购物车后的真实价格低) */
  function displayPrice(it, day) {
    return day === EVENT && it.baitPrice ? it.baitPrice : it.prices[day];
  }

  /* 购物车恢复原价的信息；没有这个套路则返回 null */
  function revertInfo(it) {
    if (!it.baitPrice || it.eventPrice <= it.baitPrice) { return null; }
    return { shown: it.baitPrice, real: it.eventPrice, extra: E.r2(it.eventPrice - it.baitPrice) };
  }

  /* 进入某一天时触发的事件。st: {early:{id:{day,price}}, deposits, friendSeen:{id:true}}
   * 顺序：限时秒杀 → 刚买就降价 → 朋友截图(每天最多一条)。 */
  function dayEvents(level, day, st) {
    var out = [];
    var early = st.early || {};
    var seen = st.friendSeen || {};
    var deposits = st.deposits || {};
    var dropped = {};

    level.items.forEach(function (it) {
      if (it.flash && it.flash.day === day && !early[it.id] && !deposits[it.id]) {
        out.push({ type: 'flash', itemId: it.id, price: it.flash.price, today: it.prices[day] });
      }
    });

    level.items.forEach(function (it) {
      var e = early[it.id];
      if (!e || e.day !== day - 1) { return; }
      var now = it.prices[day];
      if (now <= e.price * 0.97 - 1e-9) {
        dropped[it.id] = true;
        out.push({ type: 'afterdrop', itemId: it.id, paid: e.price, now: now, diff: E.r2(e.price - now), at: day });
      }
    });

    var friend = null;
    level.items.forEach(function (it) {
      var e = early[it.id];
      if (friend || !e || e.day >= day || seen[it.id] || dropped[it.id]) { return; }
      var best = null;
      for (var d = 0; d <= day; d++) {
        if (d === e.day) { continue; }
        if (best === null || it.prices[d] < best.price) { best = { day: d, price: it.prices[d] }; }
      }
      if (best && best.price <= e.price * 0.96 - 1e-9) {
        friend = { type: 'friend', itemId: it.id, paid: e.price, price: best.price, atDay: best.day, diff: E.r2(e.price - best.price) };
      }
    });
    if (friend) { out.push(friend); }
    return out;
  }

  /* 事件文案：{icon, title, text, log}。name 为商品名 */
  function describe(level, ev) {
    var it = level.itemMap[ev.itemId];
    var name = '「' + it.name + '」';
    var m = E.money;
    switch (ev.type) {
      case 'flash':
        return {
          icon: '⚡', title: '限时秒杀',
          text: name + '限时特价 ' + m(ev.price) + '（今日价 ' + m(ev.today) + '）。手慢无！',
          log: '限时秒杀' + name + ' ' + m(ev.price)
        };
      case 'afterdrop':
        return {
          icon: '🔔', title: '商家通知',
          text: '你昨天刚买的' + name + '今天降价了：' + m(ev.now) + '（你付了 ' + m(ev.paid) + '，差 ' + m(ev.diff) + '）。本店不支持价保，祝您购物愉快。',
          log: '刚买完' + name + '就降价，亏 ' + m(ev.diff)
        };
      case 'friend':
        return {
          icon: '📱', title: '朋友发来一张截图',
          text: '「我' + E.dayLabel(ev.atDay) + '买的，' + it.name + '才 ' + m(ev.price) + '。」你买的是 ' + m(ev.paid) + '，多花了 ' + m(ev.diff) + '。',
          log: '朋友晒出' + name + ' ' + m(ev.price) + '，你多花 ' + m(ev.diff)
        };
      case 'revert': {
        var r = revertInfo(it);
        return {
          icon: '⚠️', title: '购物车更新',
          text: name + '的活动价已结束，已恢复原价：' + m(r.shown) + ' → ' + m(r.real) + '（+' + m(r.extra) + '）。',
          log: name + '加入购物车后恢复原价，多 ' + m(r.extra)
        };
      }
      default:
        return { icon: '📣', title: '通知', text: '', log: '' };
    }
  }

  var api = {
    scarce: scarce, displayPrice: displayPrice, revertInfo: revertInfo,
    dayEvents: dayEvents, describe: describe
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  else { root.Events = api; }
})(typeof window !== 'undefined' ? window : global);
