import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const NONCE_LENGTH = 12
const TAG_LENGTH = 16

/** Encrypts with AES-256-GCM. The context has to match when decrypting, so blocks cannot be swapped around. */
export function encrypt(data: Buffer, key: Buffer, context: string): Buffer {
  const nonce = randomBytes(NONCE_LENGTH)
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(context))
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted])
}

export function decrypt(data: Buffer, key: Buffer, context: string): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, NONCE_LENGTH))
    .setAAD(Buffer.from(context))
    .setAuthTag(data.subarray(NONCE_LENGTH, NONCE_LENGTH + TAG_LENGTH))
  return Buffer.concat([decipher.update(data.subarray(NONCE_LENGTH + TAG_LENGTH)), decipher.final()])
}

export function createKey(): Buffer {
  return randomBytes(32)
}
