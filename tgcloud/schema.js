import { table, integer, text, index, sql } from 'sdk/db';

export const uploads = table('uploads', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  telegramUserId: integer('telegram_user_id').notNull(),
  username: text('username'),
  firstName: text('first_name'),
  url: text('url').notNull(),
  filename: text('filename').notNull(),
  sizeFormatted: text('size_formatted'),
  mimeType: text('mime_type'),
  createdAt: integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
}, (t) => ({
  userIdx: index('idx_uploads_user').on(t.telegramUserId),
}));

export const userPins = table('user_pins', {
  telegramUserId: integer('telegram_user_id').primaryKey(),
  pinHash: text('pin_hash').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
});
