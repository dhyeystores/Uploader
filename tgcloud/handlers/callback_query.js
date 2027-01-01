import { api, db } from 'sdk';
import { uploads } from '../schema.js';
import {
  buildCaptionWithStatus,
  escapeHtml,
  extractMediaFromMessage,
  loadingKeyboard,
  uploadKeyboard,
  uploadedKeyboard,
  uploadToMediaHosting,
} from '../lib/media.js';

async function handleUpload(query, msg) {
  const media = extractMediaFromMessage(msg);
  if (!media) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'No media found on this message.',
      show_alert: true,
    });
    return;
  }

  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: 'Uploading to cloud...',
  });

  await api.editMessageReplyMarkup({
    chat_id: msg.chat.id,
    message_id: msg.message_id,
    reply_markup: loadingKeyboard('⏳ Uploading to cloud...'),
  });

  try {
    const bytes = await api.getFileContent(media.fileId);
    const uploaded = await uploadToMediaHosting(bytes, media.filename, media.mimeType);

    await db.insert(uploads).values({
      telegramUserId: query.from.id,
      username: query.from.username ?? null,
      firstName: query.from.first_name ?? null,
      url: uploaded.url,
      filename: uploaded.filename || media.filename,
      sizeFormatted: uploaded.size_formatted ?? null,
      mimeType: uploaded.mime_type || media.mimeType,
    });

    const markup = uploadedKeyboard(uploaded.url);
    const statusHtml = [
      '✅ <b>Uploaded to Cloud</b>',
      `📄 <code>${escapeHtml(uploaded.filename || media.filename)}</code> (${escapeHtml(uploaded.size_formatted || '')})`,
      `🔗 <a href="${escapeHtml(uploaded.url)}">${escapeHtml(uploaded.url)}</a>`,
    ].join('\n');

    if (media.supportsCaption) {
      await api.editMessageCaption({
        chat_id: msg.chat.id,
        message_id: msg.message_id,
        caption: buildCaptionWithStatus(media.originalCaption, statusHtml),
        parse_mode: 'HTML',
        reply_markup: markup,
      });
    } else {
      await api.editMessageReplyMarkup({
        chat_id: msg.chat.id,
        message_id: msg.message_id,
        reply_markup: markup,
      });
      await api.sendMessage({
        chat_id: msg.chat.id,
        text: statusHtml,
        parse_mode: 'HTML',
        reply_to_message_id: msg.message_id,
        disable_web_page_preview: true,
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload failed';
    console.error('Upload error:', err);
    await api.editMessageReplyMarkup({
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      reply_markup: uploadKeyboard(),
    }).catch(() => {});
    await api.sendMessage({
      chat_id: msg.chat.id,
      text: `❌ Upload failed: ${escapeHtml(message)}`,
      parse_mode: 'HTML',
      reply_to_message_id: msg.message_id,
    }).catch(() => {});
  }
}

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

  if (query.data === 'upload') {
    await handleUpload(query, msg);
  } else {
    await api.answerCallbackQuery({ callback_query_id: query.id });
  }
}
