/* 小丑模拟器 - 五个关卡的数据
 * role: must=必买  optional=可买(在清单上，买了不算浪费)  extra=清单外(买了就是凑单浪费)
 * base: 日常价；list: 平台展示的“划线原价”；prices: 11 天的当日价(最后一天=活动日标价)
 * promos: 该商品可参与的优惠池，多于一个时“同一商品一次只能参加其中一种”
 */
(function (root) {
  'use strict';
  var E = root.Engine;

  function item(lv, idx, id, name, icon, store, role, base, shape, opt) {
    opt = opt || {};
    var it = {
      id: id, name: name, icon: icon, store: store, role: role, base: base,
      list: Math.round(base * (opt.listMul || 1.38)),
      prices: E.series(base, shape || 'flat', lv * 100 + idx),
      promos: opt.promos || []
    };
    if (opt.presale) { it.presale = opt.presale; }
    return it;
  }

  function build(lv, meta, defs) {
    meta.id = lv;
    meta.items = defs.map(function (d, i) {
      return item(lv, i, 'i' + lv + '_' + i, d[0], d[1], d[2], d[3], d[4], d[5], d[6]);
    });
    return meta;
  }

  var levels = [];

  /* ========== 第 1 关：满件直降 ========== */
  levels.push(build(1, {
    name: '第一次剁手',
    stars: 1,
    story: '你的保温杯盖子不见了，数据线也被猫咬断了。全场“买满几件立减”，听起来很良心——但清单上只有 2 件。',
    tip: '直降要求的件数，清单里的商品凑不够。想想：多买一件便宜的，值不值？',
    notes: ['活动当天才能享受优惠，提前下单只能按当天价格付款。', '价格每天会小幅波动，注意看走势。'],
    stores: [{ id: 'S1', name: '喵选自营' }],
    pools: [
      { id: 'p1', name: '满件直降', store: 'S1', metric: 'count', tiers: [{ min: 3, off: 20 }, { min: 5, off: 45 }] }
    ],
    coupons: []
  }, [
    ['保温杯', '🥤', 'S1', 'must', 79, 'flat', { promos: ['p1'] }],
    ['数据线', '🔌', 'S1', 'must', 25.9, 'flat', { promos: ['p1'] }],
    ['便签本', '📒', 'S1', 'extra', 9.9, 'flat', { promos: ['p1'] }],
    ['洗脸巾', '🧻', 'S1', 'extra', 12.9, 'flat', { promos: ['p1'] }],
    ['运动袜三双装', '🧦', 'S1', 'extra', 29.9, 'flat', { promos: ['p1'] }],
    ['零食大礼包', '🍪', 'S1', 'extra', 48, 'flat', { promos: ['p1'] }]
  ]));

  /* ========== 第 2 关：阶梯满减 + 先涨后降 ========== */
  levels.push(build(2, {
    name: '满减的艺术',
    stars: 2,
    story: '“满 250 减 35，满 400 减 70！”键盘早就在涨价，现在突然“直降”，你确定是真的降？',
    tip: '阶梯满减看的是总额。先看价格走势，再决定是提前买，还是活动日一起凑。',
    notes: ['满减按“活动当天”下单的商品总额计算。', '键盘在活动前几天悄悄涨过价。'],
    stores: [{ id: 'S1', name: '喵选自营' }],
    pools: [
      { id: 'p1', name: '阶梯满减', store: 'S1', metric: 'amount', tiers: [{ min: 150, off: 10 }, { min: 250, off: 35 }, { min: 400, off: 70 }] }
    ],
    coupons: []
  }, [
    ['机械键盘', '⌨️', 'S1', 'must', 169, 'rise', { promos: ['p1'] }],
    ['超大鼠标垫', '🖱️', 'S1', 'must', 39, 'flat', { promos: ['p1'] }],
    ['显示器支架', '🖥️', 'S1', 'optional', 119, 'dip:4:1.0', { promos: ['p1'] }],
    ['手机支架', '📱', 'S1', 'extra', 15.9, 'flat', { promos: ['p1'] }],
    ['擦屏布', '🧽', 'S1', 'extra', 9.9, 'flat', { promos: ['p1'] }],
    ['氮化镓充电头', '🔋', 'S1', 'extra', 35, 'dip:6:1.0', { promos: ['p1'] }],
    ['蓝牙耳机', '🎧', 'S1', 'extra', 59, 'rise', { promos: ['p1'] }],
    ['护眼台灯', '💡', 'S1', 'extra', 79, 'flat', { promos: ['p1'] }]
  ]));

  /* ========== 第 3 关：店铺券 + 平台券 + 互斥券 ========== */
  levels.push(build(3, {
    name: '券比货还多',
    stars: 3,
    story: '两家店、四种券、三套满减。每张券的使用条件都写在你看不清的小字里，而且有一张“大额券”不能和别的券一起用。',
    tip: '券的门槛按“优惠后”的金额算。大额券很诱人，但要看和店铺券比，到底谁更划算。',
    notes: ['店铺券看该店优惠后的金额；平台券看全部优惠后的金额。', '「平台大额券」不能与其他任何券同时使用。', '每个店铺最多用一张店铺券，平台券最多一张。'],
    stores: [{ id: 'S1', name: '喵选自营' }, { id: 'S2', name: '极客数码旗舰店' }],
    pools: [
      { id: 'p1', name: '家居满减', store: 'S1', metric: 'amount', tiers: [{ min: 200, off: 20 }] },
      { id: 'p2', name: '数码每满减', store: 'S2', metric: 'amount', step: true, tiers: [{ min: 100, off: 10 }], cap: 40 }
    ],
    coupons: [
      { id: 'c1', name: '喵选店铺券', scope: 'store', store: 'S1', min: 180, off: 25 },
      { id: 'c2', name: '极客店铺券', scope: 'store', store: 'S2', min: 150, off: 20 },
      { id: 'c3', name: '平台满减券', scope: 'platform', min: 300, off: 40 },
      { id: 'c4', name: '平台大额券', scope: 'platform', min: 500, off: 80, alone: true }
    ]
  }, [
    ['蓝牙耳机', '🎧', 'S2', 'must', 249, 'rise', { promos: ['p2'] }],
    ['大容量充电宝', '🔋', 'S2', 'must', 129, 'dip:6:1.0', { promos: ['p2'] }],
    ['六条装纯棉毛巾', '🧼', 'S1', 'must', 39.9, 'flat', { promos: ['p1'] }],
    ['纯棉四件套', '🛏️', 'S1', 'optional', 189, 'honest', { promos: ['p1'] }],
    ['数据线套装', '🔌', 'S2', 'extra', 39.9, 'flat', { promos: ['p2'] }],
    ['手机钢化膜', '📱', 'S2', 'extra', 25.9, 'flat', { promos: ['p2'] }],
    ['洗衣液大桶', '🧴', 'S1', 'extra', 59.9, 'flat', { promos: ['p1'] }],
    ['加厚垃圾袋', '🗑️', 'S1', 'extra', 15.9, 'flat', { promos: ['p1'] }],
    ['保温杯', '🥤', 'S1', 'extra', 79, 'rise', { promos: ['p1'] }]
  ]));

  /* ========== 第 4 关：预售定金 + 二选一优惠 ========== */
  levels.push(build(4, {
    name: '预售的陷阱',
    stars: 4,
    story: '“定金 50 抵 100，先付先得！”空气炸锅开了预售，家居馆又给了两套满减，同一件商品只能二选一。',
    tip: '预售品先付定金、活动日付尾款；付了定金不要尾款，定金不退。预售品只能参加跨店满减。',
    notes: ['预售：定金可在开售窗口内任意一天支付，抵扣额 = 定金 × 抵扣倍数。', '预售品不能参加店铺满减/直降，只能参加跨店满减。', '家居馆的商品可在「家居满减」和「三件直降」里二选一，也可以按需分配给跨店满减。'],
    stores: [{ id: 'S1', name: '暖居家居馆' }, { id: 'S2', name: '极客数码旗舰店' }],
    pools: [
      { id: 'p1', name: '家居满减', store: 'S1', metric: 'amount', tiers: [{ min: 199, off: 30 }, { min: 399, off: 80 }] },
      { id: 'p2', name: '三件直降', store: 'S1', metric: 'count', tiers: [{ min: 3, off: 45 }] },
      { id: 'p3', name: '跨店每满500减50', metric: 'amount', step: true, tiers: [{ min: 500, off: 50 }], cap: 150 }
    ],
    coupons: [
      { id: 'c1', name: '家居店铺券', scope: 'store', store: 'S1', min: 150, off: 15 },
      { id: 'c2', name: '数码店铺券', scope: 'store', store: 'S2', min: 300, off: 30 },
      { id: 'c3', name: '平台满减券', scope: 'platform', min: 600, off: 60 }
    ]
  }, [
    ['空气炸锅（预售）', '🍟', 'S2', 'must', 399, 'rise',
      { promos: ['p3'], presale: { price: 359, deposit: 50, k: 2, from: 2, to: 8 } }],
    ['全棉四件套', '🛏️', 'S1', 'must', 169, 'rise', { promos: ['p1', 'p2'] }],
    ['收纳箱三件套', '📦', 'S1', 'must', 59, 'flat', { promos: ['p1', 'p2'] }],
    ['破壁机（预售）', '🥛', 'S1', 'optional', 299, 'rise',
      { promos: ['p3'], presale: { price: 269, deposit: 30, k: 2, from: 1, to: 8 } }],
    ['蓝牙音箱', '🔊', 'S2', 'optional', 199, 'dip:3:1.0', { promos: ['p3'] }],
    ['乳胶枕', '😴', 'S1', 'extra', 99, 'flat', { promos: ['p1', 'p2'] }],
    ['香薰蜡烛', '🕯️', 'S1', 'extra', 49, 'flat', { promos: ['p1', 'p2'] }],
    ['棉拖鞋', '🥿', 'S1', 'extra', 29.9, 'flat', { promos: ['p1', 'p2'] }],
    ['玻璃杯四件套', '🥛', 'S1', 'extra', 25.9, 'flat', { promos: ['p1', 'p2'] }],
    ['千兆路由器', '📡', 'S2', 'extra', 129, 'flat', { promos: ['p3'] }],
    ['快充数据线', '🔌', 'S2', 'extra', 19.9, 'flat', { promos: ['p3'] }]
  ]));

  /* ========== 第 5 关：终极大促 ========== */
  levels.push(build(5, {
    name: '终极大促·年度小丑评选',
    stars: 5,
    story: '三家店、五套优惠、五张券，外加预售和先涨后降。恭喜，你来到了套路的最深处——清单上的东西不贵，贵的是你的“划算”。',
    tip: '同一件商品能进的优惠不止一种，每种都要算。别忘了先看走势：有些“活动价”还没你在 D-5 看到的低。',
    notes: ['店铺优惠、跨店满减、店铺券、平台券可以按规则叠加。', '「平台大额券」不能与其他任何券同时使用。', '预售品只参加跨店满减；定金不退。', '家居馆商品可在「每满减」与「多件直降」间二选一；数码馆商品可在「数码满减」与「跨店满减」间二选一。'],
    stores: [{ id: 'S1', name: '暖居家居馆' }, { id: 'S2', name: '极客数码旗舰店' }, { id: 'S3', name: '悦己美妆个护' }],
    pools: [
      { id: 'a1', name: '家居每满减', store: 'S1', metric: 'amount', step: true, tiers: [{ min: 100, off: 12 }], cap: 48 },
      { id: 'a2', name: '家居三件直降', store: 'S1', metric: 'count', tiers: [{ min: 3, off: 35 }] },
      { id: 'b1', name: '数码满减', store: 'S2', metric: 'amount', tiers: [{ min: 300, off: 35 }, { min: 600, off: 90 }] },
      { id: 'c1', name: '美妆件数直降', store: 'S3', metric: 'count', tiers: [{ min: 2, off: 12 }, { min: 4, off: 40 }] },
      { id: 'x1', name: '跨店满减', metric: 'amount', tiers: [{ min: 400, off: 40 }, { min: 800, off: 110 }] }
    ],
    coupons: [
      { id: 'k1', name: '家居店铺券', scope: 'store', store: 'S1', min: 120, off: 15 },
      { id: 'k2', name: '数码店铺券', scope: 'store', store: 'S2', min: 280, off: 30 },
      { id: 'k3', name: '美妆店铺券', scope: 'store', store: 'S3', min: 99, off: 10 },
      { id: 'k4', name: '平台满减券', scope: 'platform', min: 300, off: 35 },
      { id: 'k5', name: '平台大额券', scope: 'platform', min: 600, off: 90, alone: true }
    ]
  }, [
    ['电动牙刷', '🪥', 'S2', 'must', 299, 'rise', { promos: ['b1', 'x1'] }],
    ['空气炸锅（预售）', '🍟', 'S1', 'must', 359, 'rise',
      { promos: ['x1'], presale: { price: 329, deposit: 40, k: 2, from: 1, to: 8 } }],
    ['记忆棉枕头', '😴', 'S1', 'must', 129, 'dip:5:1.0', { promos: ['a1', 'a2'] }],
    ['温和洗面奶', '🧴', 'S3', 'must', 79, 'fall', { promos: ['c1'] }],
    ['无线鼠标', '🖱️', 'S2', 'optional', 99, 'honest', { promos: ['b1', 'x1'] }],
    ['补水面膜', '🎭', 'S3', 'optional', 59.9, 'dip:7:1.0', { promos: ['c1'] }],
    ['收纳盒', '📦', 'S1', 'extra', 35.9, 'flat', { promos: ['a1', 'a2'] }],
    ['纯棉浴巾', '🛁', 'S1', 'extra', 49.9, 'flat', { promos: ['a1', 'a2'] }],
    ['快充数据线', '🔌', 'S2', 'extra', 29.9, 'flat', { promos: ['b1', 'x1'] }],
    ['护手霜', '🧴', 'S3', 'extra', 39.9, 'flat', { promos: ['c1'] }],
    ['防晒喷雾', '☀️', 'S3', 'extra', 49, 'flat', { promos: ['c1'] }]
  ]));

  root.LEVELS = levels;
  if (typeof module !== 'undefined' && module.exports) { module.exports = levels; }
})(typeof window !== 'undefined' ? window : global);
