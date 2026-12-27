// 手动运行：pnpm --filter @koiro/web subset-fonts
// 从 Google Fonts 拉取 Noto Serif JP 原始可变字体，按首页标题实际用到的字符与字重裁剪为 woff2，
// 并将 OFL 许可证一并写入 public/fonts/ 随站点分发。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const NOTO_SERIF_JP_URL =
  'https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifjp/NotoSerifJP%5Bwght%5D.ttf';
const NOTO_SERIF_JP_OFL_URL =
  'https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifjp/OFL.txt';

// 仅覆盖 apps/web/src/components/layout/home-hero.tsx 标题「声の色」及其振假名
const TEXT = '「」声の色こえいろ';

// 标题正文用 700，振假名用 900
const WEIGHTS = { min: 700, max: 900 };

// 按 OFL 要求保留字体内的版权、许可说明与许可 URL 元数据
const NAME_IDS = [0, 13, 14];

const FONT_OUT = fileURLToPath(
  new URL('../src/assets/fonts/koiro-display-jp.woff2', import.meta.url),
);
const LICENSE_OUT = fileURLToPath(
  new URL('../public/fonts/noto-serif-jp/OFL.txt', import.meta.url),
);

async function fetchBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `Failed to download ${url}: ${res.status} ${res.statusText}`,
    );
  }
  return Buffer.from(await res.arrayBuffer());
}

console.log('Downloading NotoSerifJP[wght].ttf and OFL.txt...');
const [ttf, ofl] = await Promise.all([
  fetchBuffer(NOTO_SERIF_JP_URL),
  fetchBuffer(NOTO_SERIF_JP_OFL_URL),
]);

console.log(`Subsetting "${TEXT}" (wght ${WEIGHTS.min}–${WEIGHTS.max})...`);
const subset = await subsetFont(ttf, TEXT, {
  targetFormat: 'woff2',
  variationAxes: { wght: WEIGHTS },
  preserveNameIds: NAME_IDS,
});

await mkdir(dirname(FONT_OUT), { recursive: true });
await mkdir(dirname(LICENSE_OUT), { recursive: true });
await writeFile(FONT_OUT, subset);
await writeFile(LICENSE_OUT, ofl);

console.log(`Wrote ${FONT_OUT} (${(subset.byteLength / 1024).toFixed(2)} KB)`);
console.log(`Wrote ${LICENSE_OUT} (${ofl.byteLength} bytes)`);
