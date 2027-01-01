import { api, cache, kv, tasks } from 'sdk';
import { ADMIN_USER_ID, LOG_CHANNEL_ID } from '../lib/config.js';
import { formatProgressBar, logToChannel } from '../lib/logger.js';
import {
  escapeHtml,
  extractMediaFromMessage,
  getBotStatus,
  loadingKeyboard,
  MAX_UPLOAD_BYTES,
} from '../lib/media.js';

const RATE_LIMIT_WINDOW_SEC = 60;
const RATE_LIMIT_MAX_UPLOADS = 5;

async function handleApproval(query, action, reqId) {
  if (query.from.id !== ADMIN_USER_ID) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'Only the admin can approve or reject batch edits.',
      show_alert: true,
    });
    return;
  }

  const key = `editapproval:${reqId}`;
  const req = await kv.get(key);
  if (!req) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'This request has expired or was already handled.',
      show_alert: true,
    });
    return;
  }

  await kv.delete(key);

  if (action === 'reject') {
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'Rejected.' });
    await api.editMessageText({
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      text: `❌ Rejected batch edit for <code>${req.chatId}</code> (1..${req.lastMessageId}).`,
      parse_mode: 'HTML',
    });
    await api.sendMessage({
      chat_id: req.requesterChatId,
      text: '❌ Your batch-edit request was rejected by the admin.',
    }).catch(() => {});
    await logToChannel(
      `❌ <b>Edit-All Rejected</b> for ${escapeHtml(req.requesterName)} (<code>${req.chatId}</code>).`,
    );
    return;
  }

  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'Approved! Starting…' });
  await api.editMessageText({
    chat_id: query.message.chat.id,
    message_id: query.message.message_id,
    text: `✅ Approved batch edit for <code>${req.chatId}</code> (1..${req.lastMessageId}).`,
    parse_mode: 'HTML',
  });

  const initialText = formatProgressBar(0, req.lastMessageId, 0, false);
  const editId = reqId;
  await kv.set(`editjob:${editId}`, { requesterId: req.requesterId, stopped: false }, { ttl: 3600 });

  const userProgress = await api.sendMessage({
    chat_id: req.requesterChatId,
    text: initialText,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '🛑 Stop Editing', callback_data: `stop_edit:${editId}` }]],
    },
  }).catch(() => null);

  const logProgress = await api.sendMessage({
    chat_id: LOG_CHANNEL_ID,
    text: `👤 ${escapeHtml(req.requesterName)} (<code>${req.chatId}</code>)\n${initialText}`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: '🛑 Stop Editing', callback_data: `stop_edit:${editId}` }]],
    },
  }).catch(() => null);

  await tasks.enqueue('batchEdit', {
    editId,
    chatId: req.chatId,
    requesterChatId: req.requesterChatId,
    requesterName: req.requesterName,
    requesterMsgId: userProgress?.message_id ?? null,
    logMsgId: logProgress?.message_id ?? null,
    cursor: 1,
    lastMessageId: req.lastMessageId,
    editedCount: 0,
  });
}

async function handleStopEdit(query, editId) {
  const jobKey = `editjob:${editId}`;
  const job = await kv.get(jobKey);
  if (!job) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'This batch edit has already finished or expired.',
      show_alert: true,
    });
    return;
  }
  if (query.from.id !== job.requesterId && query.from.id !== ADMIN_USER_ID) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'Only the requester or admin can stop this job.',
      show_alert: true,
    });
    return;
  }
  await kv.set(jobKey, { ...job, stopped: true }, { ttl: 3600 });
  await api.answerCallbackQuery({ callback_query_id: query.id, text: 'Stopping batch edit…' });
}

async function handleChannelApproval(query, action, payload) {
  if (query.from.id !== ADMIN_USER_ID) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'Only the admin can approve channels.',
      show_alert: true,
    });
    return;
  }
  const [chIdStr, reqUserIdStr] = payload.split(':');
  const chId = Number(chIdStr);
  const reqUserId = Number(reqUserIdStr);

  if (action === 'approve') {
    await kv.set(`approved_ch:${chId}`, true);
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'Channel approved!' });
    await api.editMessageText({
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      text: `✅ Channel <code>${chId}</code> approved. User can now add the bot.`,
      parse_mode: 'HTML',
    });
    if (reqUserId) {
      await api.sendMessage({
        chat_id: reqUserId,
        text: `✅ Your channel (${chId}) has been approved! You can now add the bot as admin.`,
      }).catch(() => {});
    }
    await logToChannel(`✅ Channel <code>${chId}</code> approved by admin.`);
  } else {
    await kv.delete(`approved_ch:${chId}`);
    await api.answerCallbackQuery({ callback_query_id: query.id, text: 'Rejected.' });
    await api.editMessageText({
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      text: `❌ Channel <code>${chId}</code> rejected.`,
      parse_mode: 'HTML',
    });
    if (reqUserId) {
      await api.sendMessage({
        chat_id: reqUserId,
        text: `❌ Your channel (${chId}) request was rejected by the admin.`,
      }).catch(() => {});
    }
  }
}

export default async function (query) {
  const data = query.data || '';

  if (data.startsWith('approve_ch:')) {
    await handleChannelApproval(query, 'approve', data.slice('approve_ch:'.length));
    return;
  }

  if (data.startsWith('reject_ch:')) {
    await handleChannelApproval(query, 'reject', data.slice('reject_ch:'.length));
    return;
  }

  if (data.startsWith('approve_edit:')) {
    await handleApproval(query, 'approve', data.slice('approve_edit:'.length));
    return;
  }

  if (data.startsWith('reject_edit:')) {
    await handleApproval(query, 'reject', data.slice('reject_edit:'.length));
    return;
  }

  if (data.startsWith('stop_edit:')) {
    await handleStopEdit(query, data.slice('stop_edit:'.length));
    return;
  }

  const msg = query.message;
  if (!msg) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'Message is no longer available.',
      show_alert: true,
    });
    return;
  }

  if (data !== 'upload') {
    await api.answerCallbackQuery({ callback_query_id: query.id });
    return;
  }

  const media = extractMediaFromMessage(msg);
  if (!media) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'No media found on this message.',
      show_alert: true,
    });
    return;
  }

  if (media.fileSize !== null && media.fileSize > MAX_UPLOAD_BYTES) {
    const sizeMb = (media.fileSize / (1024 * 1024)).toFixed(2);
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: `File too large (${sizeMb} MB). Max allowed is 20 MB.`,
      show_alert: true,
    });
    return;
  }

  const status = await getBotStatus(query.from.id);
  if (status.banned) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: 'You are banned from uploading.',
      show_alert: true,
    });
    return;
  }

  const count = await cache.incr(`rl:upload:${query.from.id}`, 1, {
    ttl: RATE_LIMIT_WINDOW_SEC,
  });
  if (count > RATE_LIMIT_MAX_UPLOADS) {
    await api.answerCallbackQuery({
      callback_query_id: query.id,
      text: `Rate limit reached (${RATE_LIMIT_MAX_UPLOADS} uploads/min). Please wait a moment.`,
      show_alert: true,
    });
    return;
  }

  const priorityDelay = status.queuePriority === 'low' ? 3 : 0;

  await api.answerCallbackQuery({
    callback_query_id: query.id,
    text: 'Queued for upload!',
  });

  await api.editMessageReplyMarkup({
    chat_id: msg.chat.id,
    message_id: msg.message_id,
    reply_markup: loadingKeyboard('⏳ Queued for upload...'),
  });

  await tasks.enqueue(
    'uploadMedia',
    {
      chatId: msg.chat.id,
      messageId: msg.message_id,
      userId: query.from.id,
      username: query.from.username ?? null,
      firstName: query.from.first_name ?? null,
      fileId: media.fileId,
      filename: media.filename,
      mimeType: media.mimeType,
      supportsCaption: media.supportsCaption,
      originalCaption: media.originalCaption,
    },
    priorityDelay > 0 ? { delay: priorityDelay } : undefined,
  );
}
