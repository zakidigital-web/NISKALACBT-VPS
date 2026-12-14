import crypto from 'node:crypto';
import type { E2EEEnvelope } from '../src/types/cbt.ts';

let cachedPrivateKeyPem: string | null = null;
let cachedPublicKeyPem: string | null = null;

const runtimeSessionSecret =
  process.env.CBT_SESSION_SECRET && process.env.CBT_SESSION_SECRET.trim().length >= 16
    ? process.env.CBT_SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export function initRsaKeyPair(
  loadKey: (key: string) => string | null,
  saveKey: (key: string, value: string) => void
): void {
  const existingPub = loadKey('rsa_public_key_pem');
  const existingPriv = loadKey('rsa_private_key_pem');

  if (existingPub && existingPriv) {
    cachedPublicKeyPem = existingPub;
    cachedPrivateKeyPem = existingPriv;
    return;
  }

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  saveKey('rsa_public_key_pem', publicKey);
  saveKey('rsa_private_key_pem', privateKey);
  cachedPublicKeyPem = publicKey;
  cachedPrivateKeyPem = privateKey;
}

export function getPublicKeyPem(): string {
  if (!cachedPublicKeyPem) {
    throw new Error('RSA key pair not initialized');
  }
  return cachedPublicKeyPem;
}

export function decryptE2EEEnvelope<T = Record<string, unknown>>(
  envelope: E2EEEnvelope
): { payload: T; verifiedDigest: string } {
  if (!cachedPrivateKeyPem) {
    throw new Error('RSA private key unavailable');
  }

  if (
    !envelope ||
    envelope.algorithm !== 'RSA-OAEP-256+AES-256-GCM' ||
    !envelope.encryptedKey ||
    !envelope.iv ||
    !envelope.ciphertext ||
    !envelope.sha256
  ) {
    throw new Error('Format amplop enkripsi E2EE tidak valid');
  }

  const encryptedKeyBuf = Buffer.from(envelope.encryptedKey, 'base64');
  const aesKeyBuf = crypto.privateDecrypt(
    {
      key: cachedPrivateKeyPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    encryptedKeyBuf
  );

  const ivBuf = Buffer.from(envelope.iv, 'base64');
  const combinedCipherBuf = Buffer.from(envelope.ciphertext, 'base64');
  if (combinedCipherBuf.length < 17) {
    throw new Error('Data terenkripsi tidak lengkap');
  }

  // Web Crypto AES-GCM appends the 16-byte authentication tag to the end of ciphertext
  const authTag = combinedCipherBuf.subarray(combinedCipherBuf.length - 16);
  const cipherOnly = combinedCipherBuf.subarray(0, combinedCipherBuf.length - 16);

  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKeyBuf, ivBuf);
  decipher.setAuthTag(authTag);

  const plaintextBuf = Buffer.concat([decipher.update(cipherOnly), decipher.final()]);
  const plaintextStr = plaintextBuf.toString('utf8');

  const computedDigest = crypto.createHash('sha256').update(plaintextStr, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(envelope.sha256, 'hex');
  const actualBuf = Buffer.from(computedDigest, 'hex');
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error('Verifikasi integritas SHA-256 E2EE gagal');
  }

  return {
    payload: JSON.parse(plaintextStr) as T,
    verifiedDigest: computedDigest,
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function signSessionToken(payload: { userId: string; role: string; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', runtimeSessionSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string
): { userId: string; role: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', runtimeSessionSecret)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      userId: string;
      role: string;
      exp: number;
    };
    if (!parsed.userId || !parsed.role || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signWebhookPayload(secret: string, body: string): string {
  return crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

export function validateExternalWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Format URL tidak valid' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'URL webhook harus menggunakan protokol https:// atau http://' };
  }

  const host = parsed.hostname.toLowerCase();
  const blockedExact = ['localhost', '0.0.0.0', '::1', '[::1]', '169.254.169.254', 'metadata.google.internal'];
  if (blockedExact.includes(host)) {
    return { valid: false, reason: 'Host lokal atau metadata internal tidak diizinkan demi keamanan' };
  }

  // Block loopback & RFC1918 private ranges
  if (
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { valid: false, reason: 'Alamat jaringan privat tidak diizinkan untuk webhook eksternal' };
  }

  return { valid: true };
}
