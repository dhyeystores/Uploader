import { api } from 'sdk';
import { LOG_CHANNEL_ID } from './config.js';

export async function logToChannel(htmlText) {
  try {
    return await api.sendMessage({
      chat_id: LOG_CHANNEL_ID,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  } catch (err) {
    console.error('Log channel error:', err);
    return null;
  }
}

export function formatProgressBar(processed, total, editedCount, done = false) {
  const safeTotal = Math.max(1, total);
  const clamped = Math.min(safeTotal, Math.max(0, processed));
  const pct = Math.round((clamped / safeTotal) * 100);
  const filled = Math.round((pct / 100) * 10);
  const bar = `${'█'.repeat(filled)}${'░'.repeat(10 - filled)}`;
  const header = done ? '✅ <b>Batch Edit Completed</b>' : '🔄 <b>Batch Editing Media…</b>';
  return [
    header,
    `<code>[${bar}] ${pct}%</code>`,
    `• Scanned: <b>${clamped}</b> / <b>${safeTotal}</b>`,
    `• Media edited: <b>${editedCount}</b>`,
  ].join('\n');
}
