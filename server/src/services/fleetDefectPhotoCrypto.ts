import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { bad } from '../http/router.ts';
import { config } from '../config.ts';

export const DEFECT_PHOTO_MAX_BYTES = 700_000;
export const DEFECT_PHOTO_MAX_DATA_URL = 933_400;
export const DEFECT_PHOTO_MAX_PER_SHEET = 30;
export const DEFECT_PHOTO_MAX_PER_OWNER = 5000;
type Scope = { id: string; sheet_id: string; owner_id: string; vehicle_id: string };
export type PhotoMeta = Scope & { mime: string; size_bytes: number; sha256: string };
export type EncryptedPhoto = PhotoMeta & { iv: Buffer; tag: Buffer; ciphertext: Buffer };

// Independent encryption context; never reuse an order photo key or public URL.
const key = (secret: string) => createHash('sha256').update('traksos-fleet-defect-photo:v1:' + secret).digest();
const aad = (m: PhotoMeta) => Buffer.from(JSON.stringify([
  'fleet-defect-photo:v1', m.id, m.sheet_id, m.owner_id, m.vehicle_id,
  m.mime, m.size_bytes, m.sha256,
]), 'utf8');
const digest = (body: Buffer) => createHash('sha256').update(body).digest('hex');
function recognizable(mime: string, b: Buffer) {
  if (mime === 'image/png') return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  if (mime === 'image/jpeg') return b[0]===255 && b[1]===216 && b[2]===255 &&
    b[b.length-2]===255 && b[b.length-1]===217;
  if (mime === 'image/webp') return b.toString('ascii',0,4)==='RIFF' &&
    b.toString('ascii',8,12)==='WEBP' && b.readUInt32LE(4)===b.length-8;
  return false;
}
export function parseDefectPhoto(dataUrl: string) {
  if (typeof dataUrl !== 'string' || dataUrl.length > DEFECT_PHOTO_MAX_DATA_URL)
    throw bad('photo_too_large', 'Уменьшите размер фотографии');
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw bad('bad_image', 'Нужна фотография JPEG, PNG или WEBP');
  const body = Buffer.from(match[2], 'base64');
  if (body.length > DEFECT_PHOTO_MAX_BYTES) throw bad('photo_too_large', 'Уменьшите размер фотографии');
  if (body.length < 32 || body.toString('base64') !== match[2] || !recognizable(match[1], body))
    throw bad('bad_image', 'Некорректный файл изображения');
  return { mime: match[1], body, sha256: digest(body) };
}
export function encryptDefectPhoto(scope: Scope, parsed: ReturnType<typeof parseDefectPhoto>,
                                   secret = config.secret): EncryptedPhoto {
  const meta = { ...scope, mime: parsed.mime, size_bytes: parsed.body.length, sha256: parsed.sha256 };
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(secret), iv);
  cipher.setAAD(aad(meta));
  const ciphertext = Buffer.concat([cipher.update(parsed.body), cipher.final()]);
  return { ...meta, iv, tag: cipher.getAuthTag(), ciphertext };
}
export function decryptDefectPhoto(row: EncryptedPhoto, secret = config.secret) {
  try {
    const cipher = createDecipheriv('aes-256-gcm', key(secret), row.iv);
    cipher.setAAD(aad(row));
    cipher.setAuthTag(row.tag);
    const body = Buffer.concat([cipher.update(row.ciphertext), cipher.final()]);
    if (body.length !== row.size_bytes || digest(body) !== row.sha256 || !recognizable(row.mime, body))
      throw new Error('integrity');
    return { mime: row.mime, body };
  } catch {
    // No bytes or internal crypto details returned on failed authentication.
    throw bad('photo_corrupt', 'Фотография недоступна или повреждена');
  }
}
