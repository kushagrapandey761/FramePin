import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });

await build({
  entryPoints: [
    'src/background.ts',
    'src/content.ts',
    'src/interceptor.ts',
    'src/offscreen.ts',
    'src/popup.ts',
  ],
  bundle: true,
  outdir: 'dist',
  format: 'iife',
  target: ['chrome120'],
  sourcemap: true,
  define: {
    'process.env.FRAMEPIN_API_BASE': JSON.stringify(
      process.env.FRAMEPIN_API_BASE || '',
    ),
    'process.env.FRAMEPIN_WEB_BASE': JSON.stringify(
      process.env.FRAMEPIN_WEB_BASE || '',
    ),
  },
});

for (const file of ['manifest.json', 'popup.html', 'offscreen.html']) {
  copyFileSync(`public/${file}`, `dist/${file}`);
}

console.log('[framepin-extension] built into dist/');
