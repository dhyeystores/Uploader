import { handleMediaUpdate } from '../lib/media.js';

export default async function (message) {
  await handleMediaUpdate(message, false);
}
