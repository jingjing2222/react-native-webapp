// Generate repeatable fixtures without fetching art or production data.
import { deflateSync, crc32 } from 'node:zlib';

function random(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed >>> 0;
  };
}

function block(name, body) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length);
  header.write(name, 4);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body, crc32(header.subarray(4))));
  return Buffer.concat([header, body, checksum]);
}

// A fixed-size lossless raster. Change how much of the gradient has fine texture.
export function picture(kib) {
  const w = 768,
    h = 384,
    stride = w * 3 + 1;
  const raw = Buffer.alloc(stride * h);
  const rng = random(0x998234);
  const textured = Math.max(0, Math.floor((kib * 1024 - 1840) / 3));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const offset = y * stride + 1 + 3 * x;
      const n = rng();
      const noise = x + y * w < textured;
      raw[offset] = noise ? n & 255 : 55 + (y >> 2);
      raw[offset + 1] = noise ? (n >>> 8) & 255 : 125 + (y >> 2);
      raw[offset + 2] = noise ? (n >>> 16) & 255 : 210 - (y >> 2);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    block('IHDR', header),
    block('IDAT', deflateSync(raw, { level: 9 })),
    block('IEND', Buffer.alloc(0)),
  ]);
}

// A JS literal / JSON table parsed by the browser. The first five rows are rendered.
export function catalog(kib) {
  const rng = random(0xd617e);
  const sku = () => rng().toString(36).padStart(7, '0');
  const items = Array.from({ length: Math.round((kib * 1024) / 24) }, (_, index) => [
    index + 1,
    sku() + sku() + sku() + sku(),
    1 + (rng() % 2000),
  ]);
  return JSON.stringify(items);
}
