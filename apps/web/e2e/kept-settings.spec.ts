import { expect, test } from '@jackofsome/e2e';

// What a tool keeps from one visit to the next lies where anything can damage it, or put something else in its place. A tool
// that stumbles over it would do so on every visit.
const KEPT = {
  resize: ['form', '{"type":"constructor","bytes":5,"unit":[],"side":null}'],
  'pdf-compress': ['form', '{"bytes":{"length":1},"unit":"__proto__"}'],
  'pdf-sign': ['signature', '{"src":{}}'],
  shell: ['lang', 'constructor'],
} as const;

for (const [tool, [name, odd]] of Object.entries(KEPT)) {
  test(`opens whatever lies among the kept settings: ${tool}`, async ({ page, site }) => {
    for (const kept of ['null', '5', '"text"', '[[]]', '{', odd]) {
      await site.open(tool === 'shell' ? '/' : `/${tool}`, { storage: { [`jackofsome:${tool}:${name}`]: kept } });
      await expect(page.locator('.dropzone'), kept).toBeVisible();
    }
  });
}
