/**
 * SnapScroll Optional Local Vault Encryption (Web Crypto AES-GCM-256 + PBKDF2)
 * Zero dependencies, 100% on-device. Keys stay in memory only — never saved to disk.
 */

const SnapCrypto = (() => {
  const ITERATIONS = 100000;

  function toBase64(bytes) {
    let bin = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin);
  }

  function fromBase64(str) {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveKey(passphrase, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      enc.encode(String(passphrase)),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return globalThis.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations: ITERATIONS,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptJson(obj, passphrase) {
    if (!passphrase || String(passphrase).length < 4) {
      throw new Error('Passphrase must be at least 4 characters.');
    }
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt);
    const encoded = new TextEncoder().encode(JSON.stringify(obj));
    const cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return {
      schema: 'snapscroll-encrypted-backup',
      version: 1,
      alg: 'AES-GCM-256',
      kdf: 'PBKDF2-SHA256',
      iterations: ITERATIONS,
      salt: toBase64(salt),
      iv: toBase64(iv),
      data: toBase64(new Uint8Array(cipherBuf)),
      exportedAt: Date.now()
    };
  }

  async function decryptJson(envelope, passphrase) {
    if (!envelope || envelope.schema !== 'snapscroll-encrypted-backup') {
      throw new Error('Not a valid encrypted SnapScroll backup.');
    }
    if (!passphrase) {
      throw new Error('Passphrase required to unlock encrypted backup.');
    }
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    const data = fromBase64(envelope.data);
    const key = await deriveKey(passphrase, salt);
    try {
      const plainBuf = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        data
      );
      return JSON.parse(new TextDecoder().decode(plainBuf));
    } catch {
      throw new Error('Incorrect passphrase or corrupted backup.');
    }
  }

  function isEncryptedBundle(obj) {
    return !!(obj && obj.schema === 'snapscroll-encrypted-backup' && obj.data && obj.iv && obj.salt);
  }

  return { encryptJson, decryptJson, isEncryptedBundle };
})();
