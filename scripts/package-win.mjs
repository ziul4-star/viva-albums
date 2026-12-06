import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const workspaceRoot = process.cwd();
const pkgDir = 'C:\\Users\\lula\\.gemini\\antigravity\\brain\\beffa016-59c2-4c9b-9ce0-a09a0490c0a5\\scratch\\viva-albums-pkg';

function run(cmd, args, cwd, env = process.env) {
  console.log(`\n> ${cmd} ${args.join(' ')} (cwd: ${cwd})`);
  const res = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', shell: false });
  if (res.status !== 0) {
    throw new Error(`Command failed with exit code ${res.status}: ${cmd} ${args.join(' ')}`);
  }
}

function robocopy(src, dst, extraArgs = []) {
  const args = [src, dst, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/MT:16', ...extraArgs];
  console.log(`\n> robocopy "${src}" -> "${dst}"`);
  const res = spawnSync('robocopy', args, { stdio: 'inherit', shell: false });
  // Robocopy exit codes 0..7 mean success; >= 8 indicates failure
  if (res.status === null || res.status >= 8) {
    throw new Error(`robocopy failed with exit code ${res.status}`);
  }
}

async function main() {
  await fs.mkdir(path.dirname(pkgDir), { recursive: true });

  console.log('1/5 Copiando projeto para diretório limpo (sem caractere #)...');
  robocopy(workspaceRoot, pkgDir, [
    '/XD',
    path.join(workspaceRoot, 'release'),
    path.join(workspaceRoot, 'dist'),
    path.join(workspaceRoot, 'dist-electron'),
    path.join(workspaceRoot, '.git'),
  ]);

  const env = {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  };

  console.log('2/5 Gerando ícone e compilando Renderer (Vite) + Electron (esbuild)...');
  run(process.execPath, ['scripts/generate-icon.mjs'], pkgDir, env);
  run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], pkgDir, env);
  run(process.execPath, ['scripts/build-electron.mjs'], pkgDir, env);

  console.log('3/5 Gerando instalador Windows NSIS x64 via electron-builder...');
  try {
    run(process.execPath, ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64'], pkgDir, env);
  } catch (err) {
    console.warn('Primeira tentativa do electron-builder falhou (provável symlink winCodeSign sem Admin). Tentando com signAndEditExecutable=false...');
    run(
      process.execPath,
      ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64', '-c.win.signAndEditExecutable=false'],
      pkgDir,
      env,
    );
  }

  console.log('4/5 Copiando build, dist, dist-electron e release de volta para o workspace...');
  for (const folder of ['build', 'dist', 'dist-electron', 'release']) {
    const srcFolder = path.join(pkgDir, folder);
    const dstFolder = path.join(workspaceRoot, folder);
    await fs.mkdir(dstFolder, { recursive: true });
    robocopy(srcFolder, dstFolder);
  }

  console.log('5/5 Limpando diretório temporário...');
  await fs.rm(pkgDir, { recursive: true, force: true });
  console.log('\nEmpacotamento Windows concluído com sucesso!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
