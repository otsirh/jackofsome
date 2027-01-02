// Which way of leaving room beside a wide page works in an old WebKit, from left to right and from right to left.
import { createRequire } from 'node:module';
const { PW, ENGINE = 'webkit' } = process.env;
const { [ENGINE]: engine } = createRequire(`${PW}/package.json`)(PW);
const browser = await engine.launch({ headless: !process.env.HEADED });
console.log(`== ${ENGINE} ${browser.version()}`);
const page = await (await browser.newContext({ viewport: { width: 390, height: 600 } })).newPage();
const FLEX = '.v{display:flex;flex-direction:column;padding:16px 16px 80px;overflow-x:auto}.p{position:relative;flex:none;margin-inline:auto;width:552px;height:200px;background:#09c}';
const WAYS = {
  'as it is': [FLEX],
  'hidden after': [FLEX + ".p::after{content:'';position:absolute;top:0;inset-inline:-16px;visibility:hidden}"],
  'seen after': [FLEX + ".p::after{content:'';position:absolute;top:0;inset-inline:-16px}"],
  'seen after with a height': [FLEX + ".p::after{content:'';position:absolute;top:0;inset-inline:-16px;height:1px}"],
  'hidden after with a height': [FLEX + ".p::after{content:'';position:absolute;top:0;inset-inline:-16px;height:1px;visibility:hidden}"],
  'after by left alone': [FLEX + ".p::after{content:'';position:absolute;top:0;left:-16px;width:16px;height:1px}"],
  'margins instead of the padding': [FLEX.replace('16px 16px 80px', '16px 0 80px') + '.p{margin-inline:16px}'],
  'block': [FLEX.replace('display:flex;flex-direction:column;', '')],
  'grid': [FLEX.replace('display:flex;flex-direction:column;', 'display:grid;justify-items:start;')],
  'a row inside that is as wide as it has to be': [FLEX.replace('.v{display:flex;flex-direction:column;padding:16px 16px 80px;overflow-x:auto}', '.v{overflow-x:auto}.i{display:flex;flex-direction:column;box-sizing:border-box;width:max-content;min-width:100%;padding:16px 16px 80px}'), true],
  'a border of the paper': [FLEX + '.p{box-sizing:content-box;border-inline:16px solid transparent;background-clip:padding-box;margin-inline:-16px}'],
  'a child of its own at the end': [FLEX + '.v::after{content:"";flex:none;width:584px;height:1px;margin-inline:-16px}'],
};
for (const [name, [style, inner]] of Object.entries(WAYS)) {
  const said = [];
  for (const dir of ['ltr', 'rtl']) {
    await page.setContent(`<!doctype html><html dir="${dir}"><style>*{box-sizing:border-box}body{margin:0}${style}</style><div class="v">${inner ? '<div class="i">' : ''}<div class="p"></div>${inner ? '</div>' : ''}</div>`);
    said.push(`${dir} ${JSON.stringify(await page.evaluate(() => {
      const [v, p] = [document.querySelector('.v'), document.querySelector('.p')];
      const end = (side, towards) => { v.scrollLeft = towards; return Math.round(Math.abs(p.getBoundingClientRect()[side] - v.getBoundingClientRect()[side]) * 10) / 10; };
      return [end('left', -9999), end('right', 9999), v.scrollWidth];
    }))}`);
  }
  console.log(`  ${name}: ${said.join('   ')}`);
}
await browser.close();
