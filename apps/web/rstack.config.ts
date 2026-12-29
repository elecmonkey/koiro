// Configuration guide: https://rstack.rs/config
import { define } from 'rstack';
import type { RsbuildPlugin } from 'rstack/app';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

/** 与 apps/android 中 UpdateManager.SHELL_VERSION 对齐；仅在新增前端强依赖的原生接口时递增 */
const ANDROID_MIN_SHELL_VERSION = 1;

function currentGitShortSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'local';
  }
}

async function collectFiles(root: string, dir = root): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const result: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...(await collectFiles(root, full)));
    } else if (entry.isFile() && entry.name !== 'manifest.json') {
      result.push(relative(root, full).replace(/\\/g, '/'));
    }
  }
  return result;
}

/** 为 Android 构建产物生成 manifest.json，供客户端差量热更新与覆盖安装版本比对 */
const pluginAndroidOtaManifest: RsbuildPlugin = {
  name: 'android-ota-manifest',
  setup(api) {
    api.onAfterBuild(async () => {
      const distRoot = resolve(import.meta.dirname, 'dist-android');
      const relPaths = (await collectFiles(distRoot)).sort();
      const files: Record<string, { sha256: string; bytes: number }> = {};
      for (const rel of relPaths) {
        const full = join(distRoot, rel);
        const [buf, info] = await Promise.all([readFile(full), stat(full)]);
        files[rel] = {
          sha256: createHash('sha256').update(buf).digest('hex'),
          bytes: info.size,
        };
      }
      const builtAt = Date.now();
      const stamp = new Date(builtAt)
        .toISOString()
        .replace(/[-:T]/g, '')
        .slice(0, 12);
      const manifest = {
        version: `${stamp}-${currentGitShortSha()}`,
        builtAt,
        minShellVersion: ANDROID_MIN_SHELL_VERSION,
        files,
      };
      await writeFile(
        join(distRoot, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf8',
      );
    });
  },
};

// 非 variable 的 @fontsource 包同时声明了 woff2 和旧版 woff 回退，
// 现代浏览器与 Android WebView 均原生支持 woff2，构建时裁掉 woff 回退可省 ~13.5 MB 冗余资源
const pluginFontsourceWoff2Only: RsbuildPlugin = {
  name: 'fontsource-woff2-only',
  setup(api) {
    api.transform({ test: /@fontsource[\\/].*\.css$/ }, ({ code }) =>
      code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, ''),
    );
  },
};

define.app(async ({ command }) => {
  const { pluginReact } = await import('@rsbuild/plugin-react');
  const isAndroidBuild = process.env.KOIRO_ANDROID_BUILD === '1';

  return {
    plugins: [
      pluginReact({ reactCompiler: true }),
      pluginFontsourceWoff2Only,
      ...(command === 'build' && isAndroidBuild
        ? [pluginAndroidOtaManifest]
        : []),
    ],
    source: {
      define: {
        // 线上 Web 构建折叠为 false，彻底裁掉 Android 壳专用的缓存管理页与 JS Bridge
        __ANDROID_SHELL__: JSON.stringify(isAndroidBuild),
      },
    },
    ...(command === 'build'
      ? {
          output: isAndroidBuild
            ? {
                distPath: { root: 'dist-android' },
              }
            : {
                // 线上 Web 构建附带 Agent Skill 安装包，个人中心里的安装命令从本站下载它
                copy: [
                  {
                    from: resolve(
                      import.meta.dirname,
                      '../../packages/installer/dist/koiro-installer.tgz',
                    ),
                    to: 'downloads/koiro-installer.tgz',
                  },
                ],
              },
        }
      : {}),
    html: {
      title: 'Koiro',
      favicon: './public/icon.svg',
      meta: {
        viewport: isAndroidBuild
          ? 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover'
          : 'width=device-width, initial-scale=1.0, viewport-fit=cover',
        'theme-color': '#f6f3ef',
      },
    },
    server: {
      // 默认 3720 代理到 3721，和 AGENTS.md 文档一致；只有 packages/e2e 需要在
      // 不打断这组默认端口的前提下另起一份指向别的后端时，才会覆盖这两个变量
      port: Number(process.env.KOIRO_WEB_PORT ?? 3720),
      proxy: {
        '/api': process.env.KOIRO_API_PROXY ?? 'http://127.0.0.1:3721',
      },
    },
  };
});

define.test({
  testEnvironment: 'node',
  include: ['tests/**/*.test.ts'],
});
