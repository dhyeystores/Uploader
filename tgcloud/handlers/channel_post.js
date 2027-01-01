import { api, cache, kv } from 'sdk';
import { ADMIN_USER_ID, LOG_CHANNEL_ID } from '../lib/config.js';
import { logToChannel } from '../lib/logger.js';
import { escapeHtml, handleMediaUpdate } from '../lib/media.js';

const CHANNEL_FLOOD_LIMIT_PER_MIN = 15;

export default async function (channelPost) {
  const chat = channelPost.chat;
  if (!chat || chat.id === LOG_CHANNEL_ID) return;

  const approved = await kv.get(`approved_ch:${chat.id}`);
  if (!approved) {
    try {
      const me = await api.getMe();
      const reqUrl = `https://t.me/${me.username}?start=req_ch_${chat.id}`;
      await api.sendMessage({
        chat_id: chat.id,
        text: 'This channel is not approved yet. Please request admin approval.',
        reply_markup: {
          inline_keyboard: [[{ text: 'Request Admin', url: reqUrl }]],
        },
      }).catch(() => {});
    } finally {
      await api.leaveChat({ chat_id: chat.id }).catch(() => {});
    }
    return;
  }

  const rate = await cache.incr(`rl:ch:${chat.id}`, 1, { ttl: 60 });
  if (rate > CHANNEL_FLOOD_LIMIT_PER_MIN) {
    if (rate === CHANNEL_FLOOD_LIMIT_PER_MIN + 1) {
      const warnText = `⚠️ Channel <b>${escapeHtml(chat.title || String(chat.id))}</b> (<code>${chat.id}</code>) is posting too fast (${rate}/min). Please slow down to stay within Telegram limits.`;
      await api.sendMessage({ chat_id: chat.id, text: warnText, parse_mode: 'HTML' }).catch(() => {});
      await api.sendMessage({ chat_id: ADMIN_USER_ID, text: warnText, parse_mode: 'HTML' }).catch(() => {});
      await logToChannel(warnText);
    }
    return;
  }

  await handleMediaUpdate(channelPost, true);
}
