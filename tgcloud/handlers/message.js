import { api, kv, tasks } from 'sdk';
import { handleMediaUpdate, parseLastMessageReference } from '../lib/media.js';

export default async function (message) {
  const userId = message.from?.id || message.chat.id;
  const stateKey = `editall:${userId}`;

  if (message.text?.startsWith('/editall')) {
    await kv.set(stateKey, { waiting: true }, { ttl: 600 });
    await api.sendMessage({
      chat_id: message.chat.id,
      parse_mode: 'HTML',
      text: [
        '<b>Batch Edit Previous Messages</b>',
        'Forward the <b>last message</b> from the channel/chat (or send its message ID number / <code>t.me/c/...</code> link).',
        'I will scan messages <code>1, 2, 3, ...</code> up to that ID and attach the <b>☁️ Upload to Cloud</b> button.',
      ].join('\n'),
    });
    return;
  }

  const pending = await kv.get(stateKey);
  if (pending?.waiting) {
    const ref = parseLastMessageReference(message);
    if (ref && ref.lastMessageId > 0) {
      await kv.delete(stateKey);
      await tasks.enqueue('batchEdit', {
        chatId: ref.chatId,
        notifyChatId: message.chat.id,
        cursor: 1,
        lastMessageId: ref.lastMessageId,
        editedCount: 0,
      });
      await api.sendMessage({
        chat_id: message.chat.id,
        text: `⏳ Started editing messages 1 to ${ref.lastMessageId} in background...`,
      });
      return;
    }
  }

  await handleMediaUpdate(message, false);
}
