// Logo upload validation by magic bytes. The declared Content-Type and file name are never trusted.
// Only PNG, JPEG and WebP are accepted. SVG is rejected on purpose (it can carry script).
export const LOGO_MAX_BYTES = 200 * 1024;
export const LOGO_MAX_SIDE = 1024;
export type LogoMime = "image/png" | "image/jpeg" | "image/webp";

export type LogoCheck = { ok: true; mime: LogoMime; width: number; height: number } | { ok: false; error: string };

const ascii = (b: Uint8Array, at: number, s: string) => s.split("").every((c, i) => b[at + i] === c.charCodeAt(0));

function pngSize(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || !ascii(b, 12, "IHDR")) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return [v.getUint32(16), v.getUint32(20)];
}

function jpegSize(b: Uint8Array): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [v.getUint16(i + 7), v.getUint16(i + 5)];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    i += 2 + v.getUint16(i + 2);
  }
  return null;
}

function webpSize(b: Uint8Array): [number, number] | null {
  if (b.length < 30) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (ascii(b, 12, "VP8X")) return [1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16))];
  if (ascii(b, 12, "VP8L") && b[20] === 0x2f) {
    const bits = v.getUint32(21, true);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  if (ascii(b, 12, "VP8 ") && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
  return null;
}

export function inspectLogo(bytes: Uint8Array): LogoCheck {
  if (bytes.length === 0) return { ok: false, error: "The file is empty." };
  if (bytes.length > LOGO_MAX_BYTES) return { ok: false, error: "The logo must be 200 KB or smaller." };
  let mime: LogoMime | null = null;
  let size: [number, number] | null = null;
  if (bytes.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => bytes[i] === x)) [mime, size] = ["image/png", pngSize(bytes)];
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) [mime, size] = ["image/jpeg", jpegSize(bytes)];
  else if (bytes.length > 12 && ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) [mime, size] = ["image/webp", webpSize(bytes)];
  if (!mime) return { ok: false, error: "Use a PNG, JPEG or WebP image. Other formats, including SVG, are not accepted." };
  if (!size || size[0] < 1 || size[1] < 1) return { ok: false, error: "The image is damaged or its size could not be read." };
  if (size[0] > LOGO_MAX_SIDE || size[1] > LOGO_MAX_SIDE) return { ok: false, error: `The logo must be at most ${LOGO_MAX_SIDE} by ${LOGO_MAX_SIDE} pixels.` };
  return { ok: true, mime, width: size[0], height: size[1] };
}

// ---- colours ----
export const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG 2.x contrast ratio of a colour against white.
export const contrastOnWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

export const hasEnoughContrast = (hex: string) => contrastOnWhite(hex) >= 4.5;
