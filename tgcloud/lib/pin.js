import { db } from 'sdk';
import { eq } from 'sdk/db';
import { userPins } from '../schema.js';

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input) {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(input),
    );
    return toHex(new Uint8Array(digest));
  }
  // Fallback FNV-1a 64-bit hex if SubtleCrypto is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function randomSalt() {
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint8Array(12);
    globalThis.crypto.getRandomValues(buf);
    return toHex(buf);
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
}

export function validatePinFormat(pin) {
  return typeof pin === 'string' && /^\d{4,8}$/.test(pin);
}

export async function hashPin(pin, salt = randomSalt()) {
  const hash = await sha256Hex(`${salt}:${pin}`);
  return `${salt}:${hash}`;
}

export async function verifyPin(pin, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHash] = stored.split(':');
  const actualHash = await sha256Hex(`${salt}:${pin}`);
  return constantTimeEqual(actualHash, expectedHash);
}

export async function getUserPinRecord(telegramUserId) {
  return db
    .select()
    .from(userPins)
    .where(eq(userPins.telegramUserId, telegramUserId))
    .get();
}

export async function setUserPin(telegramUserId, pin) {
  const pinHash = await hashPin(pin);
  await db
    .insert(userPins)
    .values({ telegramUserId, pinHash })
    .onConflictDoUpdate({
      target: userPins.telegramUserId,
      set: { pinHash, updatedAt: new Date() },
    });
}

export async function clearUserPin(telegramUserId) {
  await db.delete(userPins).where(eq(userPins.telegramUserId, telegramUserId));
}
