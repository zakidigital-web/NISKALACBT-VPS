import type { E2EEEnvelope } from '../types/cbt';

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function arrayBufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function encryptExamPayloadE2EE(
  payload: Record<string, unknown>,
  serverPublicKeyPem: string
): Promise<E2EEEnvelope> {
  const encoder = new TextEncoder();
  const plaintextStr = JSON.stringify(payload);
  const plaintextBytes = encoder.encode(plaintextStr);

  // 1. Compute SHA-256 digest of plaintext for server-side tamper detection
  const digestBuf = await crypto.subtle.digest('SHA-256', plaintextBytes);
  const sha256 = arrayBufferToHex(digestBuf);

  // 2. Import server RSA-OAEP 2048-bit public key
  const rsaPublicKey = await crypto.subtle.importKey(
    'spki',
    pemToArrayBuffer(serverPublicKeyPem),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt']
  );

  // 3. Generate ephemeral AES-256-GCM session key and 12-byte IV
  const aesKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt']
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));

  // 4. Encrypt exam payload with AES-256-GCM
  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plaintextBytes
  );

  // 5. Export raw AES key and wrap it with server RSA-OAEP public key
  const rawAesKeyBuf = await crypto.subtle.exportKey('raw', aesKey);
  const encryptedKeyBuf = await crypto.subtle.encrypt(
    { name: 'RSA-OAEP' },
    rsaPublicKey,
    rawAesKeyBuf
  );

  return {
    algorithm: 'RSA-OAEP-256+AES-256-GCM',
    encryptedKey: arrayBufferToBase64(encryptedKeyBuf),
    iv: arrayBufferToBase64(iv.buffer),
    ciphertext: arrayBufferToBase64(ciphertextBuf),
    sha256,
    timestamp: new Date().toISOString(),
  };
}
