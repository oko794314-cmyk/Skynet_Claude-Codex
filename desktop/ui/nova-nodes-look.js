/* Вигляд редактора сценаріїв: вузли як наліпки з кольоровою шапкою, товсті дроти, тепле полотно, плитки в палітрі. Логіку не чіпає. */
(() => {
  "use strict";
  const css = document.createElement("style");
  css.textContent = `
.skn .skn-cv{background-image:radial-gradient(circle,color-mix(in srgb,var(--ink,#fff) 14%,transparent) 1.3px,transparent 1.8px)}
.skn .skn-cv::before{content:"";position:absolute;inset:0;pointer-events:none;background:
  radial-gradient(520px 380px at 82% 12%,color-mix(in srgb,#c99bff 13%,transparent),transparent),
  radial-gradient(600px 420px at 12% 92%,color-mix(in srgb,#6fb6ff 11%,transparent),transparent),
  radial-gradient(700px 500px at 55% 55%,color-mix(in srgb,var(--acc,#e7b38a) 9%,transparent),transparent)}
.skn .skn-node{border-radius:20px;border:0;background:color-mix(in srgb,var(--surf,#1c1814) 92%,#fff 4%);box-shadow:0 0 0 1.5px color-mix(in srgb,var(--c) 45%,transparent),0 7px 0 -1px color-mix(in srgb,var(--c) 34%,#000),0 20px 30px -14px #000}
.skn .skn-node.sel{box-shadow:0 0 0 3px var(--c),0 7px 0 -1px color-mix(in srgb,var(--c) 34%,#000),0 0 34px -4px var(--c)}
.skn .skn-nh{background:var(--c);color:#1d130c;border-radius:20px 20px 0 0;padding:10px 12px}
.skn .skn-nh .ico{width:28px;height:28px;border-radius:50%;background:#1d130c;color:var(--c)}
.skn .skn-nh b{font-size:13.5px;font-weight:700}.skn .skn-nh .bd{color:#1d130ccc}
.skn .skn-nb{padding:9px 14px 10px;font-size:12px;color:var(--ink,#f3ece4)}
.skn .skn-in,.skn .skn-out .dot{width:16px;height:16px;border-width:3px;background:var(--surf,#1c1814)}
.skn .skn-in{top:16px;left:-9px}.skn .skn-node.single .skn-out{top:17px}.skn .skn-node.single .skn-out .dot{right:-9px}
.skn .skn-wire{stroke-width:4;opacity:.9;filter:drop-shadow(0 4px 3px #0009)}
.skn .skn-wire.live{stroke-dasharray:10 9}
.skn .skn-it{margin-bottom:4px;padding:6px 8px;background:color-mix(in srgb,var(--c) 9%,transparent);border-radius:12px;transition:translate .2s cubic-bezier(.3,1.7,.5,1),background .15s}
.skn .skn-it:hover{translate:4px 0;background:color-mix(in srgb,var(--c) 22%,transparent)}
.skn .skn-it svg{box-sizing:content-box;width:14px;height:14px;padding:6px;border-radius:9px;background:var(--c);color:#1d130c}
.skn .skn-pal{border-radius:22px}
.skn .skn-top{background:linear-gradient(90deg,color-mix(in srgb,var(--acc,#e7b38a) 14%,transparent),transparent 45%,color-mix(in srgb,#c99bff 9%,transparent))}
.skn .skn-b.p{box-shadow:0 4px 0 color-mix(in srgb,var(--acc,#e7b38a) 45%,#000);translate:0 -2px}.skn .skn-b.p:active{box-shadow:0 0 0 #000;translate:0 2px}
.skn .skn-mini{border-radius:16px}`;
  document.head.append(css);
})();
