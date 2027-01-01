import { db } from 'sdk';
import { desc } from 'sdk/db';
import { uploads } from '../schema.js';

export default async function (input) {
  const limit = Math.min(100, Math.max(1, Number(input?.limit) || 50));

  const rows = await db
    .select()
    .from(uploads)
    .orderBy(desc(uploads.id))
    .limit(limit)
    .all();

  return {
    items: rows.map((row) => ({
      id: row.id,
      telegramUserId: row.telegramUserId,
      username: row.username,
      firstName: row.firstName,
      url: row.url,
      filename: row.filename,
      sizeFormatted: row.sizeFormatted,
      mimeType: row.mimeType,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : row.createdAt,
    })),
  };
}
