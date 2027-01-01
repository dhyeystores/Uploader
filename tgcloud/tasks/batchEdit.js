import { api, tasks } from 'sdk';
import { LOG_CHANNEL_ID } from '../lib/config.js';
import { formatProgressBar } from '../lib/logger.js';
import { escapeHtml, extractMediaFromMessage, getBotStatus, uploadKeyboard } from '../lib/media.js';

// 10 edits per run with 3s delay => ~20 edits/min (safely under Telegram group/channel limits)
const BATCH_SIZE = 10;
const BATCH_DELAY_SEC = 3;

async function updateProgress(input, processed, edited, done) {
  const barText = formatProgressBar(processed, input.lastMessageId, edited, done);

  if (input.requesterChatId && input.requesterMsgId) {
    await api.editMessageText({
      chat_id: input.requesterChatId,
      message_id: input.requesterMsgId,
      text: barText,
      parse_mode: 'HTML',
    }).catch(() => {});
  }

  if (input.logMsgId) {
    await api.editMessageText({
      chat_id: LOG_CHANNEL_ID,
      message_id: input.logMsgId,
      text: `👤 ${escapeHtml(input.requesterName || 'User')} (<code>${input.chatId}</code>)\n${barText}`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }
}

export default async function (input, ctx) {
  const { chatId, cursor = 1, lastMessageId, editedCount = 0 } = input;
  const botStatus = await getBotStatus();
  if (botStatus.stopEditing) {
    const stoppedText = `🛑 <b>Batch Edit Stopped by Admin</b>\n• Scanned: <b>${cursor - 1}</b> / <b>${lastMessageId}</b>\n• Media edited: <b>${editedCount}</b>`;
    if (input.requesterChatId && input.requesterMsgId) {
      await api.editMessageText({
        chat_id: input.requesterChatId,
        message_id: input.requesterMsgId,
        text: stoppedText,
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    if (input.logMsgId) {
      await api.editMessageText({
        chat_id: LOG_CHANNEL_ID,
        message_id: input.logMsgId,
        text: `👤 ${escapeHtml(input.requesterName || 'User')} (<code>${chatId}</code>)\n${stoppedText}`,
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    return;
  }

  let current = cursor;
  let edited = editedCount;
  const end = Math.min(lastMessageId, cursor + BATCH_SIZE - 1);

  while (current <= end) {
    try {
      const result = await api.editMessageReplyMarkup({
        chat_id: chatId,
        message_id: current,
        reply_markup: uploadKeyboard(),
      });
      if (result && typeof result === 'object' && !extractMediaFromMessage(result)) {
        // Not a media/file message -> immediately strip the button
        await api.editMessageReplyMarkup({
          chat_id: chatId,
          message_id: current,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => {});
      } else {
        edited++;
      }
    } catch (e) {
      if (e.code === 429 && e.parameters?.retry_after) {
        await updateProgress(input, current - 1, edited, false);
        await tasks.enqueue(
          ctx.task?.name || 'batchEdit',
          { ...input, cursor: current, editedCount: edited },
          { delay: e.parameters.retry_after + 1 },
        );
        return;
      }
      // 400 (message missing / not editable / no media) -> skip
    }
    current++;
  }

  const processed = current - 1;
  const isDone = current > lastMessageId;
  await updateProgress(input, processed, edited, isDone);

  if (!isDone) {
    await tasks.enqueue(
      ctx.task?.name || 'batchEdit',
      { ...input, cursor: current, editedCount: edited },
      { delay: BATCH_DELAY_SEC },
    );
  }
}
