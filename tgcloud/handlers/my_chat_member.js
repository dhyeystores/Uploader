import { api, kv } from 'sdk';
import { LOG_CHANNEL_ID } from '../lib/config.js';
import { logToChannel } from '../lib/logger.js';
import { escapeHtml } from '../lib/media.js';

export default async function (update) {
  const chat = update.chat;
  const newStatus = update.new_chat_member?.status;
  if (!chat || chat.id === LOG_CHANNEL_ID) return;
  if (chat.type !== 'channel') return;
  if (newStatus !== 'administrator' && newStatus !== 'member') return;

  const approved = await kv.get(`approved_ch:${chat.id}`);
  if (approved) return;

  try {
    const me = await api.getMe();
    const reqUrl = `https://t.me/${me.username}?start=req_ch_${chat.id}`;
    await api.sendMessage({
      chat_id: chat.id,
      text: 'This channel is not approved yet. Request admin approval before using the bot here.',
      reply_markup: {
        inline_keyboard: [[{ text: 'Request Admin', url: reqUrl }]],
      },
    }).catch(() => {});
  } finally {
    await api.leaveChat({ chat_id: chat.id }).catch(() => {});
    await logToChannel(
      `🚪 Left unapproved channel <b>${escapeHtml(chat.title || String(chat.id))}</b> (<code>${chat.id}</code>).`,
    );
  }
}
