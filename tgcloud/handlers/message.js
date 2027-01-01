import { api, kv } from 'sdk';
import { ADMIN_USER_ID } from '../lib/config.js';
import { logToChannel } from '../lib/logger.js';
import { escapeHtml, handleMediaUpdate, parseLastMessageReference } from '../lib/media.js';

export default async function (message) {
  const userId = message.from?.id || message.chat.id;
  const stateKey = `editall:${userId}`;

  if (message.text?.startsWith('/start req_ch_')) {
    const chId = Number(message.text.slice('/start req_ch_'.length).trim());
    if (Number.isSafeInteger(chId) && chId !== 0) {
      const requesterName = message.from?.username
        ? `@${message.from.username}`
        : message.from?.first_name || String(userId);
      await api.sendMessage({
        chat_id: ADMIN_USER_ID,
        parse_mode: 'HTML',
        text: [
          '📢 <b>Channel Approval Request</b>',
          `• User: ${escapeHtml(requesterName)} (<code>${userId}</code>)`,
          `• Channel ID: <code>${chId}</code>`,
        ].join('\n'),
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve Channel', callback_data: `approve_ch:${chId}:${userId}` },
              { text: '❌ Reject', callback_data: `reject_ch:${chId}:${userId}` },
            ],
          ],
        },
      });
      await api.sendMessage({
        chat_id: message.chat.id,
        text: '⏳ Channel approval request sent to the admin.',
      });
      return;
    }
  }

  if (message.text?.startsWith('/editall')) {
    await kv.set(stateKey, { waiting: true }, { ttl: 600 });
    await api.sendMessage({
      chat_id: message.chat.id,
      parse_mode: 'HTML',
      text: [
        '<b>Batch Edit Previous Media</b>',
        'Forward the <b>last message</b> from the channel/chat (or send its message ID number / <code>t.me/c/...</code> link).',
        'An approval request will be sent to the admin before editing media messages <code>1, 2, 3, ...</code>.',
      ].join('\n'),
    });
    return;
  }

  const pending = await kv.get(stateKey);
  if (pending?.waiting) {
    const ref = parseLastMessageReference(message);
    if (ref && ref.lastMessageId > 0) {
      await kv.delete(stateKey);
      const reqId = `${Date.now().toString(36)}_${userId}`;
      const requesterName = message.from?.username
        ? `@${message.from.username}`
        : message.from?.first_name || String(userId);

      await kv.set(
        `editapproval:${reqId}`,
        {
          chatId: ref.chatId,
          requesterChatId: message.chat.id,
          requesterId: userId,
          requesterName,
          lastMessageId: ref.lastMessageId,
        },
        { ttl: 3600 },
      );

      await api.sendMessage({
        chat_id: ADMIN_USER_ID,
        parse_mode: 'HTML',
        text: [
          '📝 <b>Batch Edit Approval Request</b>',
          `• User: ${escapeHtml(requesterName)} (<code>${userId}</code>)`,
          `• Target Chat: <code>${ref.chatId}</code>`,
          `• Range: <code>1 .. ${ref.lastMessageId}</code> (media/files only)`,
        ].join('\n'),
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve', callback_data: `approve_edit:${reqId}` },
              { text: '❌ Reject', callback_data: `reject_edit:${reqId}` },
            ],
          ],
        },
      });

      await logToChannel(
        `📝 <b>Edit-All Requested</b> by ${escapeHtml(requesterName)} (<code>${userId}</code>) for chat <code>${ref.chatId}</code> (1..${ref.lastMessageId}).`,
      );

      await api.sendMessage({
        chat_id: message.chat.id,
        text: '⏳ Your batch-edit request has been sent to the admin for approval.',
      });
      return;
    }
  }

  await handleMediaUpdate(message, false);
}
