/* 小丑模拟器 - 战绩海报(Canvas 绘制，纯前端，无依赖)
 *
 * Poster.make(data) -> canvas
 * data: {
 *   levelNo, levelName, score, rank:{name,text},
 *   titles:[{icon,name,text}], stats:[[label,value,color?]], moments:[string],
 *   dateText, url
 * }
 * 先用一个离屏 canvas 量出总高度，再按真实高度绘制，因此内容多少都不会被截断。
 */
(function (root) {
  'use strict';

  var W = 750;
  var PAD = 44;
  var CARD_X = 28;
  var CARD_W = W - CARD_X * 2;
  var FONT = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrap(ctx, text, maxW) {
    var lines = [];
    var line = '';
    Array.from(String(text)).forEach(function (ch) {
      var t = line + ch;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = ch; }
      else { line = t; }
    });
    if (line) { lines.push(line); }
    return lines;
  }

  function scoreColor(s) {
    if (s < 30) { return '#1fa463'; }
    if (s < 60) { return '#ff8a1f'; }
    return '#e8342a';
  }

  /* draw=false 时只测量，返回总高度；draw=true 时真正绘制 */
  function render(ctx, data, draw, H) {
    var innerX = CARD_X + PAD - 12;
    var innerW = CARD_W - (PAD - 12) * 2;
    var y;

    function font(size, weight) { ctx.font = (weight || 'normal') + ' ' + size + 'px ' + FONT; }
    function text(str, x, yy, size, weight, color, align) {
      font(size, weight);
      if (!draw) { return; }
      ctx.fillStyle = color || '#23201f';
      ctx.textAlign = align || 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(str, x, yy);
    }
    function para(str, x, yy, size, weight, color, maxW, lineH) {
      font(size, weight);
      var lines = wrap(ctx, str, maxW);
      lines.forEach(function (ln, i) { text(ln, x, yy + i * lineH, size, weight, color, 'left'); });
      return lines.length * lineH;
    }

    if (draw) {
      var g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#e8342a');
      g.addColorStop(1, '#ff8a1f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // 白色卡片：高度 = 测量得到的总高度 - 底部留白
      ctx.save();
      ctx.shadowColor = 'rgba(120,50,30,.25)';
      ctx.shadowBlur = 24;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, CARD_X, 184, CARD_W, H - 28 - 184, 28);
      ctx.fill();
      ctx.restore();
    }

    // 标题
    text('🤡 小丑模拟器', W / 2, 96, 56, 'bold', '#ffffff', 'center');
    text('双十一特供版 · 第 ' + data.levelNo + ' 关「' + data.levelName + '」', W / 2, 146, 26, 'normal', 'rgba(255,255,255,.92)', 'center');

    var cardTop = 184;
    y = cardTop + 56;
    text('我的小丑指数', W / 2, y, 28, 'normal', '#7a726f', 'center');
    y += 150;
    text(String(data.score), W / 2 - 36, y, 168, 'bold', scoreColor(data.score), 'center');
    font(168, 'bold');
    var sw = ctx.measureText(String(data.score)).width;
    text('/100', W / 2 - 36 + sw / 2 + 8, y, 34, 'normal', '#7a726f', 'left');
    y += 44;

    // 评级徽章
    font(34, 'bold');
    var bw = ctx.measureText(data.rank.name).width + 64;
    if (draw) {
      ctx.fillStyle = '#23201f';
      roundRect(ctx, W / 2 - bw / 2, y, bw, 62, 31);
      ctx.fill();
    }
    text(data.rank.name, W / 2, y + 43, 34, 'bold', '#ffd23f', 'center');
    y += 62 + 40;
    font(26, 'normal');
    var rankLines = wrap(ctx, data.rank.text, innerW - 20);
    rankLines.forEach(function (ln, i) { text(ln, W / 2, y + i * 38, 26, 'normal', '#4a4340', 'center'); });
    y += rankLines.length * 38 + 20;

    // 专属称号
    text('我的专属称号', innerX, y + 30, 30, 'bold', '#23201f', 'left');
    y += 52;
    (data.titles || []).forEach(function (t) {
      font(24, 'normal');
      var lines = wrap(ctx, t.text, innerW - 56);
      var h = 28 + 46 + lines.length * 36 + 16;
      if (draw) {
        ctx.fillStyle = '#fff3ec';
        roundRect(ctx, innerX, y, innerW, h, 18);
        ctx.fill();
        ctx.fillStyle = '#e8342a';
        roundRect(ctx, innerX, y, 8, h, 4);
        ctx.fill();
      }
      text(t.icon + ' ' + t.name, innerX + 28, y + 56, 34, 'bold', '#b8241c', 'left');
      lines.forEach(function (ln, i) { text(ln, innerX + 28, y + 56 + 44 + i * 36, 24, 'normal', '#4a4340', 'left'); });
      y += h + 16;
    });

    // 数据格
    y += 8;
    var cellW = (innerW - 16) / 2;
    (data.stats || []).forEach(function (s, i) {
      var cx = innerX + (i % 2) * (cellW + 16);
      var cy = y + Math.floor(i / 2) * 118;
      if (draw) {
        ctx.fillStyle = '#fbf4ef';
        roundRect(ctx, cx, cy, cellW, 104, 14);
        ctx.fill();
      }
      text(s[0], cx + 18, cy + 36, 22, 'normal', '#7a726f', 'left');
      text(s[1], cx + 18, cy + 84, 38, 'bold', s[2] || '#23201f', 'left');
    });
    y += Math.ceil((data.stats || []).length / 2) * 118 + 8;

    // 名场面
    if (data.moments && data.moments.length) {
      text('名场面回顾', innerX, y + 30, 30, 'bold', '#23201f', 'left');
      y += 56;
      data.moments.slice(0, 5).forEach(function (mo) {
        var h = para(mo, innerX, y + 22, 24, 'normal', '#4a4340', innerW, 34);
        y += h + 8;
      });
      y += 8;
    }

    // 页脚
    if (draw) {
      ctx.strokeStyle = '#eadfda';
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(innerX, y + 6);
      ctx.lineTo(innerX + innerW, y + 6);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    y += 52;
    text('你也来测测：你是精明买手，还是年度小丑？', W / 2, y, 28, 'bold', '#e8342a', 'center');
    y += 40;
    if (data.url) {
      text(data.url, W / 2, y, 20, 'normal', '#7a726f', 'center');
      y += 32;
    }
    text(data.dateText || '', W / 2, y, 20, 'normal', '#9a918d', 'center');
    y += 40;

    return y + 28;   // 卡片底部 + 外边距 = 画布总高度
  }

  function make(data) {
    var probe = document.createElement('canvas');
    probe.width = W;
    probe.height = 10;
    var H = render(probe.getContext('2d'), data, false, 0);
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    render(canvas.getContext('2d'), data, true, H);
    return canvas;
  }

  root.Poster = { make: make, width: W };
})(typeof window !== 'undefined' ? window : global);
