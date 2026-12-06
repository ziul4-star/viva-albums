import esbuild from 'esbuild';
import path from 'node:path';

const root = process.cwd();

await Promise.all([
  esbuild.build({
    entryPoints: [path.join(root, 'electron', 'main.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: path.join(root, 'dist-electron', 'main.cjs'),
    external: ['electron', 'sharp'],
    alias: {
      '@': path.join(root, 'src'),
    },
    sourcemap: false,
  }),
  esbuild.build({
    entryPoints: [path.join(root, 'electron', 'preload.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: path.join(root, 'dist-electron', 'preload.cjs'),
    external: ['electron'],
    sourcemap: false,
  }),
]);

console.log('Electron main and preload built successfully.');
