import { api, fetch, FormData, InputFile } from 'sdk';
import { clearUserPin, setUserPin, validatePinFormat } from './pin.js';

export const MEDIA_HOSTING_BASE_URL = 'https://media-hosting.dhyeyp254.workers.dev';
export const MINI_APP_URL = 'https://app8898897855.tgcloud.ai/';
const MEDIA_HOSTING_API_KEY = 'ct_dev_588398c191e82aa6e26f21175b365d48';

const STATUS_MARKER = '━━ Cloud Hosting ━━';
const TELEGRAM_CAPTION_LIMIT = 1024;

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function uploadKeyboard() {
  return {
    inline_keyboard: [[{ text: '☁️ Upload to Cloud', callback_data: 'upload' }]],
  };
}

export function loadingKeyboard(label) {
  return {
    inline_keyboard: [[{ text: label, callback_data: 'noop' }]],
  };
}

export function uploadedKeyboard(url) {
  return {
    inline_keyboard: [[{ text: '🔗 Open File', url }]],
  };
}

export function stripCloudStatus(caption) {
  const idx = caption.indexOf(STATUS_MARKER);
  if (idx === -1) return caption.trim();
  return caption.slice(0, idx).trim();
}

export function buildCaptionWithStatus(originalCaption, statusHtml) {
  const cleanOriginal = escapeHtml(stripCloudStatus(originalCaption || ''));
  const footer = `${STATUS_MARKER}\n${statusHtml}`;
  if (!cleanOriginal) {
    return footer.slice(0, TELEGRAM_CAPTION_LIMIT);
  }
  const maxOriginalLen = Math.max(0, TELEGRAM_CAPTION_LIMIT - footer.length - 2);
  const trimmedOriginal =
    cleanOriginal.length > maxOriginalLen
      ? `${cleanOriginal.slice(0, Math.max(0, maxOriginalLen - 1))}…`
      : cleanOriginal;
  return trimmedOriginal ? `${trimmedOriginal}\n\n${footer}` : footer;
}

export function extractMediaFromMessage(message) {
  if (!message) return null;
  const originalCaption = message.caption ?? '';

  if (message.photo && message.photo.length > 0) {
    const largest = message.photo[message.photo.length - 1];
    return {
      fileId: largest.file_id,
      filename: `photo_${largest.file_unique_id}.jpg`,
      mimeType: 'image/jpeg',
      supportsCaption: true,
      originalCaption,
    };
  }

  const captionableTypes = [
    { media: message.document, defaultName: 'document', defaultMime: 'application/octet-stream' },
    { media: message.video, defaultName: 'video.mp4', defaultMime: 'video/mp4' },
    { media: message.animation, defaultName: 'animation.mp4', defaultMime: 'video/mp4' },
    { media: message.audio, defaultName: 'audio.mp3', defaultMime: 'audio/mpeg' },
    { media: message.voice, defaultName: 'voice.ogg', defaultMime: 'audio/ogg' },
  ];

  for (const entry of captionableTypes) {
    if (entry.media) {
      return {
        fileId: entry.media.file_id,
        filename: entry.media.file_name || `${entry.media.file_unique_id}_${entry.defaultName}`,
        mimeType: entry.media.mime_type || entry.defaultMime,
        supportsCaption: true,
        originalCaption,
      };
    }
  }

  if (message.video_note) {
    return {
      fileId: message.video_note.file_id,
      filename: `video_note_${message.video_note.file_unique_id}.mp4`,
      mimeType: 'video/mp4',
      supportsCaption: false,
      originalCaption,
    };
  }

  if (message.sticker) {
    const ext = message.sticker.is_video ? 'webm' : message.sticker.is_animated ? 'tgs' : 'webp';
    const mime = message.sticker.is_video
      ? 'video/webm'
      : message.sticker.is_animated
        ? 'application/x-tgsticker'
        : 'image/webp';
    return {
      fileId: message.sticker.file_id,
      filename: `sticker_${message.sticker.file_unique_id}.${ext}`,
      mimeType: mime,
      supportsCaption: false,
      originalCaption,
    };
  }

  return null;
}

export async function uploadToMediaHosting(bytes, filename, mimeType) {
  const form = new FormData();
  form.append('file', new InputFile(bytes, filename, { type: mimeType }));

  const res = await fetch(`${MEDIA_HOSTING_BASE_URL}/api/upload`, {
    method: 'POST',
    headers: {
      'X-API-Key': MEDIA_HOSTING_API_KEY,
    },
    body: form,
  });

  const data = await res.json();
  if (!res.ok || !data.success || !data.url) {
    throw new Error(data.error || data.message || `Media upload failed (${res.status})`);
  }
  return data;
}

export async function handleMediaUpdate(message, isChannelPost) {
  const media = extractMediaFromMessage(message);
  if (!media) {
    if (!isChannelPost && message.text) {
      if (message.text.startsWith('/setpin')) {
        const pin = message.text.slice('/setpin'.length).trim();
        if (!validatePinFormat(pin)) {
          await api.sendMessage({
            chat_id: message.chat.id,
            text: 'Usage: /setpin 1234 (4 to 8 digits).',
          });
          return;
        }
        await setUserPin(message.from.id, pin);
        await api.sendMessage({
          chat_id: message.chat.id,
          text: '🔒 Your web PIN has been set.',
        });
      } else if (message.text.startsWith('/removepin')) {
        await clearUserPin(message.from.id);
        await api.sendMessage({
          chat_id: message.chat.id,
          text: '🔓 Your web PIN has been removed.',
        });
      } else if (
        message.text.startsWith('/start') ||
        message.text.startsWith('/help') ||
        message.text.startsWith('/my') ||
        message.text.startsWith('/media')
      ) {
        const isPrivate = message.chat?.type === 'private';
        await api.sendMessage({
          chat_id: message.chat.id,
          parse_mode: 'HTML',
          text: [
            '<b>Media Cloud Bot</b>',
            '',
            'Send any photo, video, GIF, document, audio, voice, or sticker.',
            "I'll attach a <b>☁️ Upload to Cloud</b> button to the media.",
            '',
            '• Click <b>☁️ Upload to Cloud</b> to upload it and edit the media with a direct link.',
            '• Open <b>📂 My Media</b> anytime to view all URLs you have uploaded.',
            '• Use <code>/setpin 1234</code> to protect your web gallery with a PIN, or <code>/removepin</code> to remove it.',
          ].join('\n'),
          ...(isPrivate
            ? {
                reply_markup: {
                  inline_keyboard: [[{ text: '📂 Open My Media', web_app: { url: MINI_APP_URL } }]],
                },
              }
            : {}),
        });
      } else {
        await api.sendMessage({
          chat_id: message.chat.id,
          text: "Send me any media (photo, video, document, audio, GIF, or sticker) and I'll add cloud upload buttons to it. Use /my to view your uploaded URLs.",
        });
      }
    }
    return;
  }

  if (isChannelPost) {
    await api.editMessageReplyMarkup({
      chat_id: message.chat.id,
      message_id: message.message_id,
      reply_markup: uploadKeyboard(),
    });
    return;
  }

  await api.copyMessage({
    chat_id: message.chat.id,
    from_chat_id: message.chat.id,
    message_id: message.message_id,
    reply_markup: uploadKeyboard(),
  });
}
