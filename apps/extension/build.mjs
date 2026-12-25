import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const targetArg = process.argv.find((arg) => arg.startsWith('--target='));
const target = targetArg?.slice('--target='.length) || 'local';
if (target !== 'local' && target !== 'production') {
  throw new Error(`Unknown extension build target: ${target}`);
}

const outputDir = target === 'local' ? 'dist' : 'dist-production';
const apiBase =
  target === 'local'
    ? 'http://localhost:4000'
    : 'https://framepin-1.onrender.com';
const webBase =
  target === 'local'
    ? 'http://localhost:3000'
    : 'https://frame-pin-g562-navy.vercel.app';

mkdirSync(outputDir, { recursive: true });

await build({
  entryPoints: [
    'src/background.ts',
    'src/content.ts',
    'src/interceptor.ts',
    'src/offscreen.ts',
    'src/popup.ts',
  ],
  bundle: true,
  outdir: outputDir,
  format: 'iife',
  target: ['chrome120'],
  sourcemap: true,
  define: {
    'process.env.FRAMEPIN_API_BASE': JSON.stringify(apiBase),
    'process.env.FRAMEPIN_WEB_BASE': JSON.stringify(webBase),
  },
});

for (const file of ['manifest.json', 'popup.html', 'offscreen.html', 'icon.png']) {
  const sourcePath = `public/${file}`;
  const outputPath = `${outputDir}/${file}`;
  if (file !== 'manifest.json') {
    copyFileSync(sourcePath, outputPath);
    continue;
  }

  const manifest = JSON.parse(readFileSync(sourcePath, 'utf8'));
  if (target === 'production') {
    manifest.host_permissions = manifest.host_permissions.filter(
      (permission) =>
        !permission.startsWith('http://localhost:') &&
        !permission.startsWith('http://127.0.0.1:'),
    );
  }
  writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

console.log(`[framepin-extension] built ${target} bundle into ${outputDir}/`);
