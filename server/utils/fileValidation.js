import fs from 'node:fs';

// Magic byte signatures for allowed upload types
const SIGNATURES = {
  'application/pdf': (buf) =>
    buf.length >= 5 &&
    buf[0] === 0x25 && // %
    buf[1] === 0x50 && // P
    buf[2] === 0x44 && // D
    buf[3] === 0x46 && // F
    buf[4] === 0x2d,   // -
  'image/jpeg': (buf) =>
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff,
  'image/jpg': (buf) =>
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff,
  'image/png': (buf) =>
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a,
  'image/webp': (buf) =>
    buf.length >= 12 &&
    buf[0] === 0x52 && // R
    buf[1] === 0x49 && // I
    buf[2] === 0x46 && // F
    buf[3] === 0x46 && // F
    buf[8] === 0x57 && // W
    buf[9] === 0x45 && // E
    buf[10] === 0x42 && // B
    buf[11] === 0x50,  // P
};

export function detectMimeFromBytes(buf) {
  if (!buf || buf.length < 3) return null;
  if (SIGNATURES['application/pdf'](buf)) return 'application/pdf';
  if (SIGNATURES['image/png'](buf)) return 'image/png';
  if (SIGNATURES['image/jpeg'](buf)) return 'image/jpeg';
  if (SIGNATURES['image/webp'](buf)) return 'image/webp';
  return null;
}

export function validateFileSignature(filePath, declaredMime) {
  const normalizedMime = declaredMime === 'image/jpg' ? 'image/jpeg' : declaredMime;
  const checker = SIGNATURES[normalizedMime];
  if (!checker) {
    return { valid: false, error: 'Unsupported file type. Only PDF, JPEG, PNG, and WebP are allowed.' };
  }
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    const slice = header.subarray(0, bytesRead);
    if (!checker(slice)) {
      const detected = detectMimeFromBytes(slice);
      return {
        valid: false,
        error: detected
          ? `File signature mismatch: declared ${normalizedMime}, but file content is ${detected}.`
          : 'File content does not match a valid PDF, JPEG, PNG, or WebP signature.',
      };
    }
    return { valid: true, detectedMime: normalizedMime };
  } catch {
    return { valid: false, error: 'Unable to inspect uploaded file signature.' };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

export function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup errors
  }
}
