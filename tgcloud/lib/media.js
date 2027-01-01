import { api, fetch, FormData, InputFile } from 'sdk';
import {
  BOT_SYNC_SECRET,
  MAX_UPLOAD_BYTES,
  MEDIA_HOSTING_API_KEY,
  MEDIA_HOSTING_BASE_URL,
  WEB_APP_BASE_URL,
} from './config.js';
import { logToChannel } from './logger.js';
import { clearUserPin, setUserPin, validatePinFormat } from './pin.js';

export { MAX_UPLOAD_BYTES, MEDIA_HOSTING_BASE_URL, WEB_APP_BASE_URL };

const STATUS_MARKER = '━━ Cloud Hosting ━━';
const TELEGRAM_CAPTION_LIMIT = 1024;

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function userWebUrl(userId, mediaId) {
  const base = `${WEB_APP_BASE_URL}/?uid=${encodeURIComponent(userId)}`;
  return mediaId ? `${base}&media=${encodeURIComponent(mediaId)}` : base;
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

export function uploadedKeyboard(userId, mediaId) {
  return {
    inline_keyboard: [
      [
        { text: '🌐 View on Web', url: userWebUrl(userId, mediaId) },
        { text: '🔥 Public Feed', url: `${WEB_APP_BASE_URL}/` },
      ],
    ],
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
      fileSize: largest.file_size ?? null,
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
        fileSize: entry.media.file_size ?? null,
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
      fileSize: message.video_note.file_size ?? null,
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
      fileSize: message.sticker.file_size ?? null,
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

export async function syncToBackend(action, payload) {
  try {
    const res = await fetch(`${WEB_APP_BASE_URL}/api/sync`, {
      method: 'POST',
      headers: {
        'X-Bot-Secret': BOT_SYNC_SECRET,
      },
      body: fetch.body.json({ action, ...payload }),
    });
    if (!res.ok) {
      console.error('Sync backend failed:', res.status, await res.text());
      return null;
    }
    return await res.json();
  } catch (err) {
    console.error('Sync backend error:', err);
    return null;
  }
}

export async function getBotStatus(userId) {
  const res = await syncToBackend('botStatus', userId ? { telegramUserId: userId } : {});
  return res || { stopEditing: false, queuePriority: 'normal', banned: false };
}

export function parseLastMessageReference(message) {
  if (message.forward_origin?.message_id && message.forward_origin?.chat?.id) {
    return {
      chatId: message.forward_origin.chat.id,
      lastMessageId: message.forward_origin.message_id,
    };
  }
  if (message.forward_from_message_id && message.forward_from_chat?.id) {
    return {
      chatId: message.forward_from_chat.id,
      lastMessageId: message.forward_from_message_id,
    };
  }
  const text = (message.text || '').trim();
  const linkMatch = text.match(/https?:\/\/t\.me\/c\/(\d+)\/(\d+)/);
  if (linkMatch) {
    return {
      chatId: Number(`-100${linkMatch[1]}`),
      lastMessageId: Number(linkMatch[2]),
    };
  }
  if (/^\d+$/.test(text)) {
    return {
      chatId: message.chat.id,
      lastMessageId: Number(text),
    };
  }
  return null;
}

export async function handleMediaUpdate(message, isChannelPost) {
  const media = extractMediaFromMessage(message);
  if (!media) {
    if (!isChannelPost && message.text) {
      const userId = message.from?.id || message.chat.id;
      if (message.text.startsWith('/setpin')) {
        const pin = message.text.slice('/setpin'.length).trim();
        if (!validatePinFormat(pin)) {
          await api.sendMessage({
            chat_id: message.chat.id,
            text: 'Usage: /setpin 1234 (4 to 8 digits).',
          });
          return;
        }
        await setUserPin(userId, pin);
        await syncToBackend('setPin', { telegramUserId: userId, pin });
        await logToChannel(`🔒 User <code>${userId}</code> set a web PIN.`);
        await api.sendMessage({
          chat_id: message.chat.id,
          text: '🔒 Your web PIN has been set (valid for 7 days per browser/app login).',
        });
      } else if (message.text.startsWith('/removepin')) {
        await clearUserPin(userId);
        await syncToBackend('removePin', { telegramUserId: userId });
        await logToChannel(`🔓 User <code>${userId}</code> removed their web PIN.`);
        await api.sendMessage({
          chat_id: message.chat.id,
          text: '🔓 Your web PIN has been removed.',
        });
      } else if (message.text.startsWith('/start')) {
        await api.sendMessage({
          chat_id: message.chat.id,
          parse_mode: 'HTML',
          text: [
            '<b>Media Cloud Bot</b>',
            `🆔 Your User ID: <code>${userId}</code>`,
            '',
            'Send any photo, video, GIF, document, audio, voice, or sticker (under 20 MB) to upload it to the Public Feed &amp; your Profile.',
          ].join('\n'),
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔥 Public Common Feed', url: `${WEB_APP_BASE_URL}/` }],
              [{ text: '👤 My Profile (Auto-Connected)', url: userWebUrl(userId) }],
            ],
          },
        });
      } else if (message.text.startsWith('/help')) {
        await api.sendMessage({
          chat_id: message.chat.id,
          parse_mode: 'HTML',
          text: [
            '<b>Help &amp; Commands</b>',
            '',
            '• Send any media (&lt; 20 MB) and tap <b>☁️ Upload to Cloud</b>.',
            '• <code>/start</code> — Show your Telegram ID &amp; web links.',
            '• <code>/editall</code> — Request admin approval to add buttons to all previous media.',
            '• <code>/setpin 1234</code> — Set a 4–8 digit PIN for your web/app profile (asked once every 7 days).',
            '• <code>/removepin</code> — Remove your profile PIN.',
          ].join('\n'),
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
