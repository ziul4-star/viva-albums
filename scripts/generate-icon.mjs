import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const buildDir = path.join(process.cwd(), 'build');
await fs.mkdir(buildDir, { recursive: true });

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#222222"/>
      <stop offset="100%" stop-color="#111111"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
  </defs>
  <rect x="24" y="24" width="464" height="464" rx="96" fill="url(#bg)" stroke="#3f3f46" stroke-width="10"/>
  <rect x="96" y="136" width="150" height="240" rx="16" fill="#27272a" stroke="url(#gold)" stroke-width="12"/>
  <rect x="266" y="136" width="150" height="240" rx="16" fill="#27272a" stroke="url(#gold)" stroke-width="12"/>
  <path d="M168 184 L256 340 L344 184" fill="none" stroke="url(#gold)" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const sizes = [256, 128, 64, 48, 32, 16];
const pngBuffers = await Promise.all(
  sizes.map((s) =>
    sharp(Buffer.from(svg))
      .resize(s, s)
      .png()
      .toBuffer(),
  ),
);

await fs.writeFile(path.join(buildDir, 'icon.png'), pngBuffers[0]);

// Pack PNG images into a standard Windows .ico container (supported since Windows Vista)
const count = pngBuffers.length;
const headerSize = 6 + count * 16;
const totalSize = headerSize + pngBuffers.reduce((acc, b) => acc + b.length, 0);
const ico = Buffer.alloc(totalSize);

ico.writeUInt16LE(0, 0); // reserved
ico.writeUInt16LE(1, 2); // type: 1 = ICO
ico.writeUInt16LE(count, 4);

let offset = headerSize;
for (let i = 0; i < count; i++) {
  const s = sizes[i];
  const buf = pngBuffers[i];
  const entryOffset = 6 + i * 16;
  ico.writeUInt8(s >= 256 ? 0 : s, entryOffset); // width (0 = 256)
  ico.writeUInt8(s >= 256 ? 0 : s, entryOffset + 1); // height
  ico.writeUInt8(0, entryOffset + 2); // color palette
  ico.writeUInt8(0, entryOffset + 3); // reserved
  ico.writeUInt16LE(1, entryOffset + 4); // color planes
  ico.writeUInt16LE(32, entryOffset + 6); // bpp
  ico.writeUInt32LE(buf.length, entryOffset + 8);
  ico.writeUInt32LE(offset, entryOffset + 12);
  buf.copy(ico, offset);
  offset += buf.length;
}

await fs.writeFile(path.join(buildDir, 'icon.ico'), ico);
console.log('Generated build/icon.ico and build/icon.png');
