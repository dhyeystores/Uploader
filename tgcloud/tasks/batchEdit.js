import { api, kv, tasks } from 'sdk';
import { ADMIN_USER_ID, LOG_CHANNEL_ID } from '../lib/config.js';
import { formatProgressBar, logToChannel } from '../lib/logger.js';
import { escapeHtml, extractMediaFromMessage, getBotStatus, uploadKeyboard } from '../lib/media.js';

// 10 edits per run with 3s delay => ~20 edits/min (safely under Telegram group/channel limits)
const BATCH_SIZE = 10;
const BATCH_DELAY_SEC = 3;

async function updateProgress(input, processed, edited, done) {
  const barText = formatProgressBar(processed, input.lastMessageId, edited, done);
  const replyMarkup =
    !done && input.editId
      ? { inline_keyboard: [[{ text: '🛑 Stop Editing', callback_data: `stop_edit:${input.editId}` }]] }
      : { inline_keyboard: [] };

  if (input.requesterChatId && input.requesterMsgId) {
    await api.editMessageText({
      chat_id: input.requesterChatId,
      message_id: input.requesterMsgId,
      text: barText,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    }).catch(() => {});
  }

  if (input.logMsgId) {
    await api.editMessageText({
      chat_id: LOG_CHANNEL_ID,
      message_id: input.logMsgId,
      text: `👤 ${escapeHtml(input.requesterName || 'User')} (<code>${input.chatId}</code>)\n${barText}`,
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    }).catch(() => {});
  }
}

async function handleStopped(input, processed, edited, byLabel) {
  const stoppedText = `🛑 <b>Batch Edit Stopped (${byLabel})</b>\n• Scanned: <b>${processed}</b> / <b>${input.lastMessageId}</b>\n• Media edited: <b>${edited}</b>`;
  if (input.editId) {
    await kv.delete(`editjob:${input.editId}`).catch(() => {});
  }
  if (input.requesterChatId && input.requesterMsgId) {
    await api.editMessageText({
      chat_id: input.requesterChatId,
      message_id: input.requesterMsgId,
      text: stoppedText,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {});
  }
  if (input.logMsgId) {
    await api.editMessageText({
      chat_id: LOG_CHANNEL_ID,
      message_id: input.logMsgId,
      text: `👤 ${escapeHtml(input.requesterName || 'User')} (<code>${input.chatId}</code>)\n${stoppedText}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [] },
    }).catch(() => {});
  }
}

export default async function (input, ctx) {
  const { chatId, cursor = 1, lastMessageId, editedCount = 0 } = input;

  if (input.editId) {
    const job = await kv.get(`editjob:${input.editId}`);
    if (job?.stopped) {
      await handleStopped(input, cursor - 1, editedCount, 'by User');
      return;
    }
  }

  const botStatus = await getBotStatus();
  if (botStatus.stopEditing) {
    await handleStopped(input, cursor - 1, editedCount, 'by Admin');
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
    return;
  }

  if (input.editId) {
    await kv.delete(`editjob:${input.editId}`).catch(() => {});
  }

  if (input.requesterChatId) {
    await api.sendMessage({
      chat_id: input.requesterChatId,
      parse_mode: 'HTML',
      text: `🎉 <b>Batch Edit Complete!</b>\nScanned <b>${processed}</b> messages and added buttons to <b>${edited}</b> media/files.`,
    }).catch(() => {});
  }

  if (input.requesterChatId !== ADMIN_USER_ID) {
    await api.sendMessage({
      chat_id: ADMIN_USER_ID,
      parse_mode: 'HTML',
      text: `🎉 <b>Batch Edit Complete</b> for ${escapeHtml(input.requesterName || 'User')} (<code>${chatId}</code>): <b>${edited}</b> media edited out of <b>${processed}</b>.`,
    }).catch(() => {});
  }

  await logToChannel(
    `🎉 <b>Batch Edit Complete</b> for ${escapeHtml(input.requesterName || 'User')} (<code>${chatId}</code>): <b>${edited}</b> media edited out of <b>${processed}</b>.`,
  );
}
