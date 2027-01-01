import { api, db } from 'sdk';
import { uploads } from '../schema.js';
import {
  buildCaptionWithStatus,
  escapeHtml,
  MAX_UPLOAD_BYTES,
  uploadKeyboard,
  uploadedKeyboard,
  uploadToMediaHosting,
} from '../lib/media.js';

export default async function (input) {
  const {
    chatId,
    messageId,
    userId,
    username,
    firstName,
    fileId,
    filename,
    mimeType,
    supportsCaption,
    originalCaption,
  } = input;

  try {
    const bytes = await api.getFileContent(fileId);
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      const sizeMb = (bytes.byteLength / (1024 * 1024)).toFixed(2);
      await api.editMessageReplyMarkup({
        chat_id: chatId,
        message_id: messageId,
        reply_markup: uploadKeyboard(),
      }).catch(() => {});
      await api.sendMessage({
        chat_id: chatId,
        text: `❌ File is ${sizeMb} MB, which exceeds the 20 MB limit.`,
        reply_to_message_id: messageId,
      }).catch(() => {});
      return;
    }

    const uploaded = await uploadToMediaHosting(bytes, filename, mimeType);

    await db.insert(uploads).values({
      telegramUserId: userId,
      username: username ?? null,
      firstName: firstName ?? null,
      url: uploaded.url,
      filename: uploaded.filename || filename,
      sizeFormatted: uploaded.size_formatted ?? null,
      mimeType: uploaded.mime_type || mimeType,
    });

    const markup = uploadedKeyboard(uploaded.url, userId);
    const statusHtml = [
      '✅ <b>Uploaded to Cloud</b>',
      `📄 <code>${escapeHtml(uploaded.filename || filename)}</code> (${escapeHtml(uploaded.size_formatted || '')})`,
      `🔗 <a href="${escapeHtml(uploaded.url)}">${escapeHtml(uploaded.url)}</a>`,
    ].join('\n');

    if (supportsCaption) {
      await api.editMessageCaption({
        chat_id: chatId,
        message_id: messageId,
        caption: buildCaptionWithStatus(originalCaption, statusHtml),
        parse_mode: 'HTML',
        reply_markup: markup,
      });
    } else {
      await api.editMessageReplyMarkup({
        chat_id: chatId,
        message_id: messageId,
        reply_markup: markup,
      });
      await api.sendMessage({
        chat_id: chatId,
        text: statusHtml,
        parse_mode: 'HTML',
        reply_to_message_id: messageId,
        disable_web_page_preview: true,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload failed';
    console.error('Queued upload error:', err);
    await api.editMessageReplyMarkup({
      chat_id: chatId,
      message_id: messageId,
      reply_markup: uploadKeyboard(),
    }).catch(() => {});
    await api.sendMessage({
      chat_id: chatId,
      text: `❌ Upload failed: ${escapeHtml(message)}`,
      parse_mode: 'HTML',
      reply_to_message_id: messageId,
    }).catch(() => {});
  }
}
