// node desktop/mascot/peek/make.cjs: draws desktop/ui/v2/peek.webp again (6 frames in a row, see tabs/peek.js for what each one is).
const { chromium } = require('playwright'), esbuild = require('esbuild'), path = require('path'), { execFileSync } = require('child_process');
const SIZE = 300, ROW = 6, OUT = path.resolve(__dirname, '../../ui/v2/peek.webp');

(async () => {
  const { outputFiles: [js] } = await esbuild.build({ entryPoints: [path.join(__dirname, 'page.js')], bundle: true, format: 'iife', write: false });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  await page.setContent('<body style="margin:0"><div style="width:400px;height:400px"></div>');
  await page.addScriptTag({ content: js.text });
  const list = [];
  for (let i = 0, n = await page.evaluate(() => frames.length); i < n; i++) list.push(await page.evaluate((k) => shot(frames[k]), i));
  await browser.close();
  execFileSync('python3', ['-c', `import sys,io,base64
from PIL import Image
a=[Image.open(io.BytesIO(base64.b64decode(x.split(',')[1]))).convert('RGBA').resize((${SIZE},${SIZE}),3) for x in sys.stdin.read().split()]
s=Image.new('RGBA',(${ROW}*${SIZE},-(-len(a)//${ROW})*${SIZE}))
for i,m in enumerate(a): s.paste(m,(i%${ROW}*${SIZE},i//${ROW}*${SIZE}))
s.save(sys.argv[1],quality=82,method=6)`, OUT], { input: list.join('\n') });
})();
