import { handleMediaUpdate } from '../lib/media.js';

export default async function (channelPost) {
  await handleMediaUpdate(channelPost, true);
}
