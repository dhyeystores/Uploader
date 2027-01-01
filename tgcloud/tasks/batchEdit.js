import { api, tasks } from 'sdk';
import { uploadKeyboard } from '../lib/media.js';

const BATCH_SIZE = 20;

export default async function (input, ctx) {
  const { chatId, notifyChatId, cursor = 1, lastMessageId, editedCount = 0 } = input;
  let current = cursor;
  let edited = editedCount;
  const end = Math.min(lastMessageId, cursor + BATCH_SIZE - 1);

  while (current <= end) {
    try {
      await api.editMessageReplyMarkup({
        chat_id: chatId,
        message_id: current,
        reply_markup: uploadKeyboard(),
      });
      edited++;
    } catch (e) {
      if (e.code === 429 && e.parameters?.retry_after) {
        await tasks.enqueue(
          ctx.task?.name || 'batchEdit',
          { chatId, notifyChatId, cursor: current, lastMessageId, editedCount: edited },
          { delay: e.parameters.retry_after + 1 },
        );
        return;
      }
      // 400 (message not found / not editable / no media) -> skip cleanly
    }
    current++;
  }

  if (current <= lastMessageId) {
    await tasks.enqueue(
      ctx.task?.name || 'batchEdit',
      { chatId, notifyChatId, cursor: current, lastMessageId, editedCount: edited },
      { delay: 1 },
    );
    return;
  }

  if (notifyChatId) {
    await api.sendMessage({
      chat_id: notifyChatId,
      text: `✅ Finished scanning messages 1–${lastMessageId}. Added buttons to ${edited} message(s).`,
    }).catch(() => {});
  }
}
