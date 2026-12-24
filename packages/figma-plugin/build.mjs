import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/code.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2017',
  outfile: path.join(distDir, 'code.js'),
  minify: true,
});

fs.copyFileSync(path.join(__dirname, 'src/ui.html'), path.join(distDir, 'ui.html'));

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf-8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    // Local file header (30 bytes + filename)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x5421, 12); // mod date (2022-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8
    central.writeUInt16LE(8, 10); // deflate
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

const zipEntries = [
  {
    name: 'utest-figma-plugin/manifest.json',
    data: fs.readFileSync(path.join(__dirname, 'manifest.json')),
  },
  {
    name: 'utest-figma-plugin/dist/code.js',
    data: fs.readFileSync(path.join(distDir, 'code.js')),
  },
  {
    name: 'utest-figma-plugin/dist/ui.html',
    data: fs.readFileSync(path.join(distDir, 'ui.html')),
  },
  {
    name: 'utest-figma-plugin/README.md',
    data: fs.readFileSync(path.join(__dirname, 'README.md')),
  },
];

const zipBuf = buildZip(zipEntries);
const webDownloadsDir = path.resolve(__dirname, '../../apps/web/public/downloads');
fs.mkdirSync(webDownloadsDir, { recursive: true });
const zipOutPath = path.join(webDownloadsDir, 'utest-figma-plugin.zip');
fs.writeFileSync(zipOutPath, zipBuf);

const apiWebDir = path.resolve(__dirname, '../../apps/api/public/web');
if (fs.existsSync(apiWebDir)) {
  const apiDownloadsDir = path.join(apiWebDir, 'downloads');
  fs.mkdirSync(apiDownloadsDir, { recursive: true });
  fs.writeFileSync(path.join(apiDownloadsDir, 'utest-figma-plugin.zip'), zipBuf);
}

console.log(
  `[figma-plugin] Built dist/code.js, dist/ui.html, and ${path.relative(path.resolve(__dirname, '../..'), zipOutPath)} (${zipBuf.length} B)`,
);
