import { api, cache, tasks } from 'sdk';
import {
  extractMediaFromMessage,
  loadingKeyboard,
  MAX_UPLOAD_BYTES,
} from '../lib/media.js';

const RATE_LIMIT_WINDOW_SEC = 60;
const RATE_LIMIT_MAX_UPLOADS = 5;

export default async function (query) {
  const msg = query.message;
  if (!msg) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'Message is no longer available.',
      show_alert: true,
    });
    return;
  }

  if (query.data !== 'upload') {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }

  const media = extractMediaFromMessage(msg);
  if (!media) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'No media found on this message.',
      show_alert: true,
    });
    return;
  }

  if (media.fileSize !== null && media.fileSize > MAX_UPLOAD_BYTES) {
    const sizeMb = (media.fileSize / (1024 * 1024)).toFixed(2);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: `File too large (${sizeMb} MB). Max allowed is 20 MB.`,
      show_alert: true,
    });
    return;
  }

  const count = await cache.incr(`rl:upload:${query.from.id}`, 1, {
    ttl: RATE_LIMIT_WINDOW_SEC,
  });
  if (count > RATE_LIMIT_MAX_UPLOADS) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: `Rate limit reached (${RATE_LIMIT_MAX_UPLOADS} uploads/min). Please wait a moment.`,
      show_alert: true,
    });
    return;
  }

  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: 'Queued for upload!',
  });

  await api.editMessageReplyMarkup({
    chat_id: msg.chat.id,
    message_id: msg.message_id,
    reply_markup: loadingKeyboard('⏳ Queued for upload...'),
  });

  await tasks.enqueue('uploadMedia', {
    chatId: msg.chat.id,
    messageId: msg.message_id,
    userId: query.from.id,
    username: query.from.username ?? null,
    firstName: query.from.first_name ?? null,
    fileId: media.fileId,
    filename: media.filename,
    mimeType: media.mimeType,
    supportsCaption: media.supportsCaption,
    originalCaption: media.originalCaption,
  });
}
