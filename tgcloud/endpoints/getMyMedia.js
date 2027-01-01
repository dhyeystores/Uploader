import { db, EndpointError } from 'sdk';
import { desc, eq } from 'sdk/db';
import { uploads } from '../schema.js';
import { getUserPinRecord, verifyPin } from '../lib/pin.js';

export default async function (input, ctx) {
  const user = ctx.initData?.user;
  if (!user || !user.id) {
    throw new EndpointError('Missing verified Telegram user.', { code: 'UNAUTHORIZED' });
  }

  const requestedId = input?.telegramUserId ? Number(input.telegramUserId) : user.id;
  if (!Number.isSafeInteger(requestedId) || requestedId <= 0) {
    throw new EndpointError('Invalid Telegram ID.', { code: 'INVALID_USER_ID' });
  }

  const pinRecord = await getUserPinRecord(requestedId);
  const hasPin = Boolean(pinRecord);

  if (hasPin) {
    const providedPin = input?.pin ? String(input.pin).trim() : '';
    if (!providedPin) {
      throw new EndpointError('PIN required to view this Telegram ID.', {
        code: 'PIN_REQUIRED',
        targetUserId: requestedId,
      });
    }
    const valid = await verifyPin(providedPin, pinRecord.pinHash);
    if (!valid) {
      throw new EndpointError('Incorrect PIN.', {
        code: 'INVALID_PIN',
        targetUserId: requestedId,
      });
    }
  }

  const rows = await db
    .select()
    .from(uploads)
    .where(eq(uploads.telegramUserId, requestedId))
    .orderBy(desc(uploads.id))
    .all();

  return {
    user: {
      id: user.id,
      first_name: user.first_name ?? null,
      username: user.username ?? null,
    },
    targetUserId: requestedId,
    hasPin,
    items: rows.map((row) => ({
      id: row.id,
      telegramUserId: row.telegramUserId,
      url: row.url,
      filename: row.filename,
      sizeFormatted: row.sizeFormatted,
      mimeType: row.mimeType,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    })),
  };
}
