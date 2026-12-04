// node build.mjs            → writes index.html cnc.html banjin.html chanxian.html next to this file
// PREVIEW=1 node build.mjs  → same, with <meta name="robots" content="noindex"> (unlisted preview)
// Pages are plain static HTML; shared header / footer / form live here so the four pages cannot drift.
import fs from "fs"; import path from "path"; import { execFileSync } from "child_process";
const ROOT = path.dirname(decodeURIComponent(new URL(import.meta.url).pathname));
const PREVIEW = !!process.env.PREVIEW;
const V = String(Math.floor(fs.statSync(`${ROOT}/s/site.css`).mtimeMs / 1000)).slice(-6); // cache-bust

const DEMO_LINE = "https://demo.siyue.ai/";
const DEMO_CNC = "https://yuenong.siyue.ai/demo";

// numbers pulled 2026-12-04 from the systems in use (see the commit message for the method)
const N = { scans: "200,000", orders: "18,000", ships: "1,000" };

function dims(file) {
  try {
    const o = execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", `${ROOT}/${file}`], { encoding: "utf8" });
    return ` width="${o.match(/pixelWidth: (\d+)/)[1]}" height="${o.match(/pixelHeight: (\d+)/)[1]}"`;
  } catch { console.warn("! missing image", file); return ""; }
}
const img = (file, alt, eager) => `<img src="${file}?${V}" alt="${alt}"${dims(file)}${eager ? "" : ' loading="lazy"'} decoding="async">`;

const leadForm = (note) => `
<form class="lead" novalidate>
  <div class="lead-row">
    <input type="tel" name="phone" inputmode="tel" autocomplete="tel" placeholder="手机号" aria-label="手机号" maxlength="20">
    <input class="hp" type="text" name="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn" type="submit">预约演示</button>
  </div>
  <p class="lead-err" role="alert"></p>
  <p class="lead-ok">已收到，我们会回电约时间。</p>
  ${note ? `<p class="lead-note">${note}</p>` : ""}
</form>`;

const head = ({ title, desc, file }) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${desc}">${PREVIEW ? '\n<meta name="robots" content="noindex, nofollow">' : ""}
<meta name="theme-color" content="#ffffff">
<meta name="format-detection" content="telephone=no">
<link rel="icon" href="s/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="思跃">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="https://siyue.ai/s/img/og.png">
<meta property="og:url" content="https://siyue.ai/${file === "index.html" ? "" : file}">
<link rel="preload" href="s/f/plex-600.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="s/site.css?${V}">
</head>
<body>`;

const header = (cur) => `
<header class="top">
  <div class="wrap top-in">
    <a class="logo" href="./" aria-label="思跃 首页"><i></i>思跃<small>SIYUE</small></a>
    <nav class="nav" aria-label="主导航">
      <a href="cnc.html"${cur === "cnc" ? ' class="cur"' : ""}>机加工</a>
      <a href="banjin.html"${cur === "banjin" ? ' class="cur"' : ""}>钣金</a>
      <a href="chanxian.html"${cur === "chanxian" ? ' class="cur"' : ""}>自动化产线</a>
      <a href="./#ai">AI 员工</a>
      <a href="./#jiaofu">交付</a>
      <a class="m-only" href="${DEMO_LINE}" target="_blank" rel="noopener">在线演示</a>
    </nav>
    <div class="top-r">
      <a class="demo" href="${DEMO_LINE}" target="_blank" rel="noopener">在线演示</a>
      <a class="btn sm" href="#yuyue">预约演示</a>
      <button class="menu-btn" aria-label="菜单" aria-expanded="false"><span></span></button>
    </div>
  </div>
</header>`;

const cta = (h, p) => `
<section class="cta" id="yuyue">
  <div class="wrap cta-grid">
    <div>
      <h2>${h}</h2>
      <p>${p}</p>
    </div>
    ${leadForm(`也可以先自己点一遍 <a href="${DEMO_LINE}" target="_blank" rel="noopener">在线演示</a>，不用注册。`)}
  </div>
</section>`;

const footer = () => `
<footer class="foot">
  <div class="wrap">
    <div class="foot-grid">
      <div>
        <a class="logo" href="./"><i></i>思跃<small>SIYUE</small></a>
        <p class="foot-about">非标制造工厂的生产管理系统。机加工、钣金、手板、自动化产线。</p>
      </div>
      <div>
        <h4>行业方案</h4>
        <ul>
          <li><a href="cnc.html">CNC 机加工 · 手板</a></li>
          <li><a href="banjin.html">钣金</a></li>
          <li><a href="chanxian.html">自动化产线 · 装配</a></li>
        </ul>
      </div>
      <div>
        <h4>在线演示</h4>
        <ul>
          <li><a href="${DEMO_CNC}" target="_blank" rel="noopener">机加工演示</a></li>
          <li><a href="${DEMO_LINE}" target="_blank" rel="noopener">产线演示</a></li>
        </ul>
      </div>
      <div>
        <h4>了解更多</h4>
        <ul>
          <li><a href="./#ai">AI 员工</a></li>
          <li><a href="./#jiaofu">交付与服务</a></li>
          <li><a href="#yuyue">预约演示</a></li>
        </ul>
      </div>
    </div>
    <div class="foot-base"><span>© 2026 思跃 siyue.ai</span><span>工厂生产管理系统 · MES</span></div>
  </div>
</footer>
<script src="s/site.js?${V}" defer></script>
</body>
</html>
`;

// ------------------------------------------------------------------ home
const home = () => head({
  file: "index.html",
  title: "思跃 — 非标制造工厂的生产管理系统（MES）",
  desc: "机加工、钣金、手板、自动化产线的生产管理系统。接单、排产、报工、外协、出货、对账在一套系统里，按你厂的流程配置，标准版签约后 7 天内上线。",
}) + header("home") + `
<main>
<section class="hero">
  <div class="wrap">
    <p class="eyebrow">工厂生产管理系统 · MES</p>
    <div class="hero-grid">
      <h1>非标制造工厂的<br>生产系统</h1>
      <div>
        <p class="lede">机加工、钣金、手板、自动化产线。接单、排产、报工、外协、出货、对账，在一套系统里。按你厂的流程配置，标准版签约后 <b>7 天内上线</b>。</p>
        <div class="hero-cta">${leadForm(`留下手机号，我们回电约时间。`)}</div>
      </div>
    </div>
    <div class="frame film">
      <video preload="none" playsinline poster="s/img/film-poster.jpg?${V}" src="s/v/siyue-demo.mp4?${V}"></video>
      <button class="film-play" type="button" aria-label="播放产品演示"><b><span>产品演示<small>70 秒 · 金蝶工单、手机报工、溯源、车间大屏</small></span></b></button>
    </div>
    <div class="stats">
      <div class="stats-grid">
        <div class="stat"><b class="num">${N.scans}<sup>+</sup></b><span>次车间报工</span></div>
        <div class="stat"><b class="num">${N.orders}<sup>+</sup></b><span>条生产订单</span></div>
        <div class="stat"><b class="num">${N.ships}<sup>+</sup></b><span>次按工厂需求修改上线</span></div>
        <div class="stat"><b class="num">7<em>天</em></b><span>标准版签约到上线</span></div>
      </div>
    </div>
    <p class="stats-note">截至 2026 年 12 月，在用工厂的系统记录。</p>
  </div>
</section>

<section class="sec" id="hangye">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">01</span>行业方案</p><h2>三个行业，<br>各有一套在产的版本</h2></div>
      <p>每个行业的工序、单据、算法都不一样，通用系统套不上。下面三类，都有工厂每天在车间里用。</p>
    </div>
    <div class="inds">
      <article class="ind">
        <a class="cover" href="cnc.html" aria-label="CNC 机加工 · 手板"></a>
        <p class="ind-no num">01</p>
        <div class="ind-shot">${img("s/img/ind-cnc.webp", "机加工商务总览")}</div>
        <h3>CNC 机加工 · 手板</h3>
        <p>多品种、小批量、交期紧。每个工段一张按交期排好的队列，全厂进度在一行表头里。</p>
        <ul class="ticks"><li>排产表粘贴建单</li><li>工段报工与进度</li><li>外协跟踪与催货</li><li>订单毛利与应收</li></ul>
        <span class="arrow">查看方案</span>
      </article>
      <article class="ind">
        <a class="cover" href="banjin.html" aria-label="钣金"></a>
        <p class="ind-no num">02</p>
        <div class="ind-shot">${img("s/img/ind-banjin.webp", "钣金生产表")}</div>
        <h3>钣金</h3>
        <p>图纸上的工艺章直接读成工序。激光、折弯、焊接、表面处理，扫码流转。</p>
        <ul class="ticks"><li>图纸工艺章识别</li><li>流转卡扫码报工</li><li>整单外协</li><li>库存与送货单</li></ul>
        <span class="arrow">查看方案</span>
      </article>
      <article class="ind">
        <a class="cover" href="chanxian.html" aria-label="自动化产线 · 装配"></a>
        <p class="ind-no num">03</p>
        <div class="ind-shot">${img("s/img/ind-line.webp", "车间生产总览大屏")}</div>
        <h3>自动化产线 · 装配</h3>
        <p>工单从金蝶下来，产品进站校验、出站上传数据，一物一码可追溯。</p>
        <ul class="ticks"><li>金蝶云星空双向对接</li><li>设备进站、出站接口</li><li>一物一码溯源</li><li>车间大屏</li></ul>
        <span class="arrow">查看方案</span>
      </article>
    </div>
    <p class="also">也交付过 <span>非标设备选配与 PLM</span><span>财务对账 ERP</span><span>机台数据采集</span><span>采购与库存</span></p>
  </div>
</section>

<section class="sec" id="liucheng">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">02</span>全流程</p><h2>一张单，<br>从接单到回款</h2></div>
      <p>每个岗位只看到自己该做的那一屏。办公室用电脑，车间用手机，老板在手机和大屏上看同一份数据。</p>
    </div>
    <table class="spec">
      <thead><tr><th>环节</th><th>系统里怎么做</th><th>谁在用</th></tr></thead>
      <tbody>
        <tr><td><span class="num">01</span>接单</td><td>现有的 Excel 排产表复制粘贴，或把订单文件拖进来，按你的表头建单。图纸随单挂上。</td><td>文员、商务</td></tr>
        <tr><td><span class="num">02</span>排产</td><td>按交期排队，逾期和今天到期的排最上面。每个工段只有自己该做的单。</td><td>生产主管</td></tr>
        <tr><td><span class="num">03</span>报工</td><td>手机扫流转卡上的二维码，开始点一下，完成点一下。数量、人、时间自动记录。</td><td>车间工人</td></tr>
        <tr><td><span class="num">04</span>外协</td><td>外发的件按供应商分组，说好的回厂日期一过就变红。供应商用一条链接回报交期，不装 App。</td><td>外协员</td></tr>
        <tr><td><span class="num">05</span>检验</td><td>合格、返工、报废分开记，不良数进报表，返工的件回到对应工序。</td><td>质检</td></tr>
        <tr><td><span class="num">06</span>出货</td><td>手机上点数量、拍装车照片，办公室按你现在的格式打印送货单。</td><td>仓库、文员</td></tr>
        <tr><td><span class="num">07</span>对账</td><td>订单金额、外发金额、毛利、应收按单汇总，任何一张表都能导出 Excel。</td><td>老板、财务</td></tr>
      </tbody>
    </table>
  </div>
</section>

<section class="sec" id="duijie">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">03</span>对接</p><h2>接进你现有的<br>软件、设备和单据</h2></div>
      <p>不用换掉已有的东西。ERP 留着，表格留着，纸质单据的格式也留着。</p>
    </div>
    <div class="cells">
      <div class="cell"><span class="tag">ERP</span><h3>金蝶云星空</h3><p>销售订单、生产工单下推到车间；工时、领料、入库、不良回传金蝶。</p></div>
      <div class="cell"><span class="tag">PLC / 上位机</span><h3>产线设备</h3><p>进站校验、出站数据上传、报警上传。HTTP 接口，按设备厂商的协议对接。</p></div>
      <div class="cell"><span class="tag">PDF / DWG</span><h3>图纸</h3><p>图纸挂在订单上，车间手机直接看。钣金图纸上的工艺章自动读出材质、板厚、数量、工序。</p></div>
      <div class="cell"><span class="tag">EXCEL / WPS</span><h3>表格</h3><p>现有的排产表原样导入，表头不用改。系统里的每张表都能导回 Excel。</p></div>
      <div class="cell"><span class="tag">打印</span><h3>单据</h3><p>流转卡、送货单、外协单，按你现在的纸质格式套打，支持针式打印机。</p></div>
      <div class="cell"><span class="tag">手机 / 电脑 / 电视</span><h3>屏幕</h3><p>浏览器打开就用，不装 App。车间电视挂看板，微信里点开就是报工。</p></div>
    </div>
  </div>
</section>

<section class="night" id="ai">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">04</span>AI 员工</p><h2>系统之外，<br>还有三个岗位的 AI 员工</h2></div>
      <p>每个 AI 员工顶一个岗位，做完整的一份工作，做出来的东西交给你的人审核。</p>
    </div>
    <div class="roles">
      <div class="role">
        <p class="post">实施 · 运维</p>
        <h3>系统管理员</h3>
        <p>在你厂的微信群里值班。加一列、改一张单据、调一个流程，群里说一句，改完上线后在群里回复。</p>
        <p class="fact"><b>${N.ships}+</b>次修改已上线</p>
      </div>
      <div class="role">
        <p class="post">商务</p>
        <h3>报价员</h3>
        <p>读询价单和图纸，按你厂的算法出报价表，放回报价员平时用的文件夹，由报价员确认后发出。</p>
        <p class="fact">在工厂的报价电脑上运行</p>
      </div>
      <div class="role">
        <p class="post">工程</p>
        <h3>CNC 编程员</h3>
        <p>夜间在编程电脑上打开 NX 或 Mastercam，按本厂的刀库和加工模板出刀路和程序单，早上交编程师傅审核。</p>
        <p class="fact">机加工厂试点中</p>
      </div>
    </div>
    <div class="chat">
      <div class="chat-copy">
        <h3>改系统，<br>在微信群里说一句</h3>
        <p>不用提工单，不用等排期。需求说清楚，改好的功能当天就在系统里。</p>
      </div>
      <div class="wx" aria-label="微信群对话示意">
        <p class="wx-title">生产系统对接群</p>
        <p class="wx-time">上午 10:42</p>
        <div class="msg"><span class="av">王</span><div><p class="who">王总</p><p class="bub">外协单加一列“回厂日期”，过期的标红</p></div></div>
        <p class="wx-time">上午 10:58</p>
        <div class="msg ai"><span class="av">思</span><div><p class="who">思 · AI 员工</p><p class="bub">加好了，已上线。外协单每行多了<b>回厂日期</b>，过了日期整行变红。您刷新看一下。</p></div></div>
      </div>
    </div>
  </div>
</section>

<section class="sec" id="jiaofu">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">05</span>交付</p><h2>签约到上线，<br>7 天</h2></div>
      <p>标准版按下面四步走。带设备接口和 ERP 对接的定制项目，工期写进合同。</p>
    </div>
    <div class="deliver">
      <ol class="steps">
        <li><p class="when"><b>调研</b>第 1 天</p><p>拿你现在的排产表、流转卡、送货单，把车间怎么走看一遍。</p></li>
        <li><p class="when"><b>配置</b>第 2–5 天</p><p>工序、岗位、单据、打印格式按你厂配好，在产的订单导进去。</p></li>
        <li><p class="when"><b>上线</b>第 7 天内</p><p>现场或远程培训。每个岗位一段教学视频，新人照着做。</p></li>
        <li><p class="when"><b>之后</b>每年</p><p>微信群里提需求，持续修改。年服务费固定。</p></li>
      </ol>
      <div class="terms">
        <h3>写进合同的</h3>
        <ul>
          <li>正式合同，开增值税专用发票</li>
          <li>可以部署在你自己的服务器上</li>
          <li>所有数据随时导出 Excel</li>
          <li>不续约，系统转只读，数据照常导出</li>
        </ul>
      </div>
    </div>
  </div>
</section>
${cta("用你厂的订单表，<br>看一次演示", "留下手机号，我们回电约时间。演示用你自己的排产表和单据。")}
</main>` + footer();

// ------------------------------------------------------------------ CNC
const cnc = () => head({
  file: "cnc.html",
  title: "CNC 机加工 · 手板 生产管理系统 — 思跃",
  desc: "为 CNC 非标机加工和手板厂做的生产管理系统：排产表粘贴建单，工段队列报工，外协跟踪，订单毛利与应收。",
}) + header("cnc") + `
<main>
<section class="phero">
  <div class="wrap">
    <p class="eyebrow">行业方案 · CNC 机加工 · 手板</p>
    <h1>机加工厂的生产系统</h1>
    <p class="lede">多品种、小批量、交期紧、工序长。每个工段一张按交期排好的队列，老板在一行表头里看全厂。</p>
    <div class="phero-cta"><a class="btn" href="#yuyue">预约演示</a><a class="arrow" href="${DEMO_CNC}" target="_blank" rel="noopener">进入机加工在线演示</a></div>
    <div class="frame">${img("s/img/cnc-board.webp", "商务总览：每张工单在各工段的进度", true)}</div>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">01</span>工段</p><h2>工段按你厂的<br>实际流程设置</h2></div>
      <p>下面是一家手板厂的设置。工段的名字、顺序、数量都可以改，每个工段有自己的一屏。</p>
    </div>
    <ol class="chain">
      <li><small>01</small>工程</li><li><small>02</small>编程</li><li><small>03</small>操机</li><li><small>04</small>检验</li><li><small>05</small>手工</li><li><small>06</small>打磨</li><li><small>07</small>喷漆</li><li><small>08</small>丝印</li><li><small>09</small>质量</li><li><small>10</small>出货</li>
    </ol>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="feat">
      <div>
        <p class="feat-no num">01 · 开单</p>
        <h3>排产表粘贴进来，就是工单</h3>
        <p>在 Excel 或 WPS 里复制那几行，回到系统粘贴，名称、数量、交期、图片原样落进表格。</p>
        <ul class="ticks"><li>带表头粘贴，整单生成</li><li>可以原样复制回 Excel</li><li>零件图片直接拖进单元格</li></ul>
      </div>
      <div class="frame">${img("s/img/cnc-sheet.webp", "生产表：粘贴生成的工单")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">02 · 报工</p>
        <h3>每个工段一张队列，点一下就是报工</h3>
        <p>按交期排好，该做什么不用问。开始点一下，做完点一下，几件就是几分之几。</p>
        <ul class="ticks"><li>逾期的排最上面，红字标出</li><li>还在上游手里的看得见，不会催错人</li><li>名字和时间自动记，月底导出</li></ul>
      </div>
      <div class="frame">${img("s/img/cnc-station.webp", "操机工段的队列")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">03 · 外协</p>
        <h3>外发出去的件，进度自己回来</h3>
        <p>在外的零件按供应商分组，该催谁一眼就有。给供应商一条链接，他点一下承诺交期、发货，你的表上就更新。</p>
        <ul class="ticks"><li>逾期自动标红</li><li>催货的话一键复制，粘到微信</li><li>外协单印二维码，供应商扫码回话</li><li>回厂点收，钱和件对得上</li></ul>
      </div>
      <div class="frame">${img("s/img/cnc-waixie.webp", "外协台：按供应商分组的在外零件")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">04 · 经营</p>
        <h3>每个工段压了多少钱，打开就是答案</h3>
        <p>全厂在制金额、每个工段的单数和件数、刚刚谁报了什么工，一屏看完。不用在微信群里问这单到哪了。</p>
        <ul class="ticks"><li>逾期、今日、在产单数常驻表头</li><li>每单金额、外发金额、毛利</li><li>应收和逾期应收</li></ul>
      </div>
      <div class="frame">${img("s/img/cnc-money.webp", "现场：各工段在制金额与最新报工")}</div>
    </div>
  </div>
</section>
${cta("用你厂的排产表，<br>看一次演示", "留下手机号，我们回电约时间。把你现在的表带上，当场导进去。")}
</main>` + footer();

// ------------------------------------------------------------------ 钣金
const banjin = () => head({
  file: "banjin.html",
  title: "钣金生产管理系统 — 思跃",
  desc: "为钣金加工厂做的生产管理系统：图纸工艺章自动识别成工序，激光、折弯、焊接、表面处理扫码流转，整单外协、库存、送货单。",
}) + header("banjin") + `
<main>
<section class="phero">
  <div class="wrap">
    <p class="eyebrow">行业方案 · 钣金</p>
    <h1>钣金厂的生产系统</h1>
    <p class="lede">图纸上盖的工艺章，系统直接读成工序。激光、折弯、焊接、表面处理，每一步扫码流转，外协和库存在同一张表里。</p>
    <div class="phero-cta"><a class="btn" href="#yuyue">预约演示</a></div>
    <div class="frame">${img("s/img/bj-sheet.webp", "钣金生产表：每张单的工序和进度", true)}</div>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">01</span>工序</p><h2>工序从图纸来，<br>不用人再录一遍</h2></div>
      <p>每张图走哪几道，按工艺章上写的排。下面是常见的一条，实际以每张图为准。</p>
    </div>
    <ol class="chain">
      <li><small>01</small>激光</li><li><small>02</small>折弯</li><li><small>03</small>焊接</li><li><small>04</small>打磨</li><li><small>05</small>表面处理</li><li><small>06</small>检验</li><li><small>07</small>包装</li><li><small>08</small>出货</li>
    </ol>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="feat">
      <div>
        <p class="feat-no num">01 · 图纸</p>
        <h3>工艺章读成工序</h3>
        <p>订单表导入，图纸 PDF 拖进来。系统读出工艺章上的字，按图号自动挂到对应的单上，工序一并排好。</p>
        <ul class="ticks"><li>材质、板厚、数量、套数</li><li>工序和先后顺序</li><li>订单号、图号自动匹配</li><li>一份 PDF 多页，逐页拆开</li></ul>
      </div>
      <div class="frame">${img("s/img/bj-drawing.webp", "订单行展开：图纸与识别出的工序")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">02 · 报工</p>
        <h3>扫流转卡，报这一道</h3>
        <p>流转卡上印二维码，工人用手机微信扫，只看到自己这道工序，填数量，点完成。</p>
        <ul class="ticks"><li>不装 App，不用记密码</li><li>报错了可以撤销</li><li>报废数单独记</li></ul>
      </div>
      <div class="frame phone">${img("s/img/bj-scan-phone.webp", "手机扫码报工")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">03 · 外协</p>
        <h3>发出去的工序，说好哪天回</h3>
        <p>喷粉、电镀这类发出去做的工序，发出时登记说好哪天回，过了日期就变红，写明超了几天。整张单都给外面做的，单独归在“外协”一格，不混进在产。</p>
        <ul class="ticks"><li>看板上直接显示哪天回</li><li>回厂扫码，接着走后面的工序</li><li>外协单按你的格式打印</li></ul>
      </div>
      <div class="frame">${img("s/img/bj-waixie.webp", "发出去做表面处理的订单")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">04 · 库存与出货</p>
        <h3>一样东西一行，送货单直接打</h3>
        <p>板材和成品在同一个库存里，一样东西只有一行。出货时选单、填数量，按客户要的格式打印送货单。</p>
        <ul class="ticks"><li>同名同规格自动合并</li><li>每个客户一套送货单模板</li><li>出货记录可查、可导出</li></ul>
      </div>
      <div class="frame">${img("s/img/bj-kucun.webp", "库存")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">05 · 看板</p>
        <h3>车间电视上，每道工序压了多少</h3>
        <p>在制订单、各工序在制数量、今天的报工，电视上自动刷新。哪道工序堵了，抬头就看到。</p>
      </div>
      <div class="frame">${img("s/img/bj-kanban.webp", "钣金车间看板")}</div>
    </div>
  </div>
</section>
${cta("拿一份带工艺章的图纸，<br>看一次演示", "留下手机号，我们回电约时间。把你的订单表和图纸带上，当场导进去。")}
</main>` + footer();

// ------------------------------------------------------------------ 产线
const chanxian = () => head({
  file: "chanxian.html",
  title: "自动化产线 · 装配 MES — 思跃",
  desc: "与金蝶云星空和产线设备对接的 MES：工单下推、进站校验、出站数据上传、一物一码溯源、车间大屏。",
}) + header("chanxian") + `
<main>
<section class="phero">
  <div class="wrap">
    <p class="eyebrow">行业方案 · 自动化产线 · 装配</p>
    <h1>产线的 MES，<br>接金蝶，接设备</h1>
    <p class="lede">工单从金蝶下来，产品进站校验、出站上传数据，完工回传金蝶。每件产品一个码，从物料批次查到出货。</p>
    <div class="phero-cta"><a class="btn" href="#yuyue">预约演示</a><a class="arrow" href="${DEMO_LINE}" target="_blank" rel="noopener">进入产线在线演示</a></div>
    <div class="frame">${img("s/img/line-kanban.webp", "车间生产总览大屏", true)}</div>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="sec-head">
      <div><p class="kicker"><span class="num">01</span>数据流</p><h2>一张工单，<br>在三套系统之间走一圈</h2></div>
      <p>金蝶管订单和物料，设备管加工和检测，MES 在中间把每一件产品在每一站的记录接起来。</p>
    </div>
    <ol class="chain">
      <li><small>01</small>金蝶工单</li><li><small>02</small>排产</li><li><small>03</small>进站校验</li><li><small>04</small>出站上传</li><li><small>05</small>检验</li><li><small>06</small>包装</li><li><small>07</small>入库回传</li>
    </ol>
  </div>
</section>

<section class="sec">
  <div class="wrap">
    <div class="feat">
      <div>
        <p class="feat-no num">01 · ERP</p>
        <h3>金蝶云星空，双向</h3>
        <p>销售订单和生产工单从金蝶下推到车间，不用再录。车间做完的数据回传金蝶，两边的数对得上。</p>
        <ul class="ticks"><li>下推：销售订单、生产工单</li><li>回传：工时、领料、入库、不良</li><li>每一条同步都有记录可查</li></ul>
      </div>
      <div class="frame">${img("s/img/line-jindie.webp", "金蝶对接：下推工单记录")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">02 · 设备</p>
        <h3>进站校验，出站上传</h3>
        <p>设备的上位机通过 HTTP 接口调用 MES。产品扫码进站时校验上一站有没有做完、结果是否合格；出站时上传本站的检测数据。</p>
        <ul class="ticks"><li>按设备厂商的接口文档对接</li><li>校验可以按站开关，调试期不卡线</li><li>同型号设备增加，接口复用</li></ul>
      </div>
      <div>
        <table class="spec api">
          <thead><tr><th>接口</th><th>作用</th><th>方向</th></tr></thead>
          <tbody>
            <tr><td>工单信息</td><td>下发当前工单、产品型号、工艺路线</td><td>MES → 设备</td></tr>
            <tr><td>进站校验</td><td>产品扫码进站，校验前序工站是否完成且合格</td><td>设备 → MES</td></tr>
            <tr><td>出站上传</td><td>上传本站检测数据和合格 / 不合格结果</td><td>设备 → MES</td></tr>
            <tr><td>报警上传</td><td>设备报警的时间、代码、内容</td><td>设备 → MES</td></tr>
            <tr><td>条码登记</td><td>产品码登记与重码检查</td><td>设备 → MES</td></tr>
          </tbody>
        </table>
      </div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">03 · 溯源</p>
        <h3>一物一码，查到每一站</h3>
        <p>扫产品码，查这一件在每一站的时间、操作人和结果；输物料批次，查这批料用在了哪些产品上。</p>
        <ul class="ticks"><li>产品码 → 全部工站记录</li><li>物料批次 → 用在哪些产品</li><li>客户投诉时，按码定位到站和人</li></ul>
      </div>
      <div class="frame">${img("s/img/line-trace.webp", "一物一码溯源")}</div>
    </div>
    <div class="feat">
      <div>
        <p class="feat-no num">04 · 报工</p>
        <h3>没接设备的工站，手机扫码</h3>
        <p>人工上料、包装这类工站不用接设备。工人手机扫码，进站、出站各点一下，数据和设备站在同一张表里。</p>
      </div>
      <div class="frame">${img("s/img/line-list.webp", "在产订单：每张单当前在哪一站")}</div>
    </div>
  </div>
</section>
${cta("带上设备接口文档，<br>看一次演示", "留下手机号，我们回电约时间。金蝶的版本和设备厂商的接口文档带上，当场对一遍。")}
</main>` + footer();

for (const [f, html] of Object.entries({ "index.html": home(), "cnc.html": cnc(), "banjin.html": banjin(), "chanxian.html": chanxian() })) {
  fs.writeFileSync(`${ROOT}/${f}`, html); console.log("wrote", f, html.length);
}
