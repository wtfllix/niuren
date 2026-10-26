// SPDX-License-Identifier: AGPL-3.0-or-later
const { store } = require('../niuren-media.cjs');
const extractLocalFilePath = url => store().pathFromUrl(url);
const deleteLocalFile = file => store().retire(file);
async function cleanup(urls) {
  const result = { success: true, deletedCount: 0, failedCount: 0, errors: [] };
  for (const url of Array.isArray(urls) ? urls : []) {
    const file = extractLocalFilePath(url);
    if (!file) continue;
    try {
      if (!await deleteLocalFile(file)) throw new Error('not cataloged');
      result.deletedCount++;
    } catch { result.failedCount++; result.errors.push('媒体下线失败。'); }
  }
  result.success = result.failedCount === 0;
  return result;
}
async function batchCleanupFiles(videos = [], covers = []) {
  const [videoResult, coverResult] = await Promise.all([cleanup(videos), cleanup(covers)]);
  return { success: videoResult.success && coverResult.success, videoFiles: { success: videoResult.success, errors: videoResult.failedCount }, coverFiles: { success: coverResult.success, errors: coverResult.failedCount }, allErrors: [...videoResult.errors, ...coverResult.errors] };
}
module.exports = { extractLocalFilePath, deleteLocalFile, cleanupVideoFiles: cleanup, cleanupCoverFiles: cleanup, batchCleanupFiles };
