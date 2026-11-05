// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export async function applyRecommendation(source) {
  const back = path.join(source,'express-project'), front = path.join(source,'vue3-project/src');
  async function edit(base, file, change) {
    const target = path.join(base,file);
    let input = await readFile(target,'utf8');
    function replace(before, after) {
      if (!input.includes(before)) throw new Error('Recommendation anchor mismatch: ' + file + ': ' + before.slice(0,60));
      input = input.replace(before,after);
    }
    change(replace, () => input, value => { input = value; });
    await writeFile(target,input);
  }
  await cp(path.join(here,'recommendation.cjs'),path.join(back,'niuren-recommendation.cjs'));
  await cp(path.join(here,'recommendation-client.js'),path.join(front,'utils/niuren-recommendation.js'));
  await edit(back,'routes/posts.js',(replace,get,set) => {
    replace("const express = require('express');", "const recommendation = require('../niuren-recommendation.cjs').createFeed();\nconst express = require('express');");
    replace('    let query = `\n      SELECT p.*', '    let feedPage;\n    let query = `\n      SELECT p.*');
    const start = get().indexOf('      // 先获取总笔记数计算20%的数量');
    const end = get().indexOf('    } else {',start);
    if(start < 0 || end < 0) throw new Error('Recommendation query anchors missing');
    set(get().slice(0,start) + `      try { feedPage = await recommendation.page(pool, req.query); }
      catch (error) {
        if (!error.status) throw error;
        return res.status(error.status).json({code:error.status,message:error.message});
      }
      const ids = feedPage.ids;
      query += ids.length ? ' AND p.id IN (' + ids.map(() => '?').join(',') + ') ORDER BY FIELD(p.id,' + ids.map(() => '?').join(',') + ')' : ' AND 1 = 0';
      queryParams = [status.toString(), ...ids, ...ids];
` + get().slice(end));
    const countStart = get().indexOf('      // 推荐频道的总数限制为总笔记数的20%');
    const countEnd = get().indexOf('    } else {',countStart);
    if(countStart < 0 || countEnd < 0) throw new Error('Recommendation count anchors missing');
    set(get().slice(0,countStart) + '      total = feedPage.total;\n' + get().slice(countEnd));
    replace('          pages: Math.ceil(total / limit)\n', '          pages: Math.ceil(total / limit),\n          ...(feedPage ? {feed:feedPage.token} : {})\n');
    replace('// 特殊处理推荐频道：热度新鲜度评分前20%的笔记按分数排序', '// Small-community feed: full inventory, mixed retrieval and frozen pagination.');
  });
  await edit(front,'api/posts.js',replace => {
    replace("import { postApi }", "import { rememberFeed } from '@/utils/niuren-recommendation.js'\nimport { postApi }");
    replace('    status\n  } = params', '    status,\n    feed, read, shown\n  } = params');
    replace('      const apiParams = { page, limit }\n', "      const apiParams = { page, limit }\n      if (category === 'recommend') Object.assign(apiParams, {feed, read, shown})\n");
    replace('    if (response && response.data && response.data.posts) {', "    if (category === 'recommend' && (!response?.success || !Array.isArray(response.data?.posts))) throw new Error('推荐响应无效')\n    if (response && response.data && response.data.posts) {");
    replace('  } catch (error) {\n    console.error(\'获取笔记列表失败:', "  } catch (error) {\n    if (category === 'recommend') throw error\n    console.error('获取笔记列表失败:");
    replace('    if (response && response.data) {\n      return transformPostData(response.data)', "    if (response && response.data) {\n      rememberFeed(postId, 'read')\n      return transformPostData(response.data)");
  });
  await edit(front,'components/WaterfallFlow.vue',replace => {
    replace("import { getPostList }", "import { feedHistory, feedImpression as vFeedImpression } from '@/utils/niuren-recommendation.js'\nimport { getPostList }");
    replace('const pageSize = 20', `const isRecommendation = computed(() => props.category === 'recommend' && !props.userId && !props.searchKeyword && !props.searchTag && props.externalHasMore === null)
const pageSize = computed(() => isRecommendation.value ? 12 : 20)
let feedToken
const feedError = ref('')
const feedExpired = ref(false)
const feedFirstPageFailed = ref(false)
function retryFeed() {
    if (feedFirstPageFailed.value || feedExpired.value || !contentList.value.length) return initContent()
    return loadMoreContent()
}`);
    replace('    const requestId = ++contentRequestId', "    const requestId = ++contentRequestId\n    feedToken = undefined\n    feedError.value = ''\n    feedExpired.value = false\n    feedFirstPageFailed.value = false\n    loadingMore.value = false");
    replace('                limit: pageSize,', '                limit: pageSize.value,\n                ...(isRecommendation.value ? feedHistory() : {}),');
    replace('            hasMore.value = result.hasMore !== false', '            feedToken = result.pagination?.feed\n            hasMore.value = result.hasMore !== false');
    replace("        console.error('加载内容失败:', error)", "        if (requestId !== contentRequestId) return\n        feedError.value = '内容加载失败，请重试'\n        feedFirstPageFailed.value = true\n        hasMore.value = false\n        console.error('加载内容失败:', error)");
    replace('        if (isInitialLoad.value) {\n            loading.value = false', '        if (requestId === contentRequestId && isInitialLoad.value) {\n            loading.value = false');
    replace('    loadingMore.value = true\n    currentPage.value++', "    loadingMore.value = true\n    feedError.value = ''\n    const requestId = contentRequestId\n    currentPage.value++");
    replace('            limit: pageSize,', '            limit: pageSize.value,\n            ...(isRecommendation.value ? {feed:feedToken} : {}),');
    replace('        const newContent = result.posts || []', '        if (requestId !== contentRequestId) return\n        const newContent = (result.posts || []).filter(post => !contentList.value.some(existing => existing.id === post.id))');
    replace('        if (newContent.length === 0) {\n            hasMore.value = false', '        if (newContent.length === 0) {\n            if (!isRecommendation.value) hasMore.value = false');
    replace("        console.error('加载更多内容失败:', error)", "        if (requestId !== contentRequestId) return\n        feedExpired.value = error.response?.status === 409\n        feedError.value = feedExpired.value ? '本轮推荐已过期，请刷新换一批' : '加载失败，请重试'\n        console.error('加载更多内容失败:', error)");
    replace('        loadingMore.value = false\n    }\n}', '        if (requestId === contentRequestId) loadingMore.value = false\n    }\n}');
    replace('if (loadingMore.value || !canLoadMore.value)', 'if (loadingMore.value || !canLoadMore.value || feedExpired.value)');
    // Stop automatic retries after failure. Explicit retry clears the message in loadMoreContent.
    replace('    // 如果正在加载更多、没有更多数据或正在处理滚动事件，直接返回', "    if (feedError.value) return\n    // 如果正在加载更多、没有更多数据或正在处理滚动事件，直接返回");
    replace('        <div v-if="contentList.length === 0 && !loadingMore"', '        <div v-if="contentList.length === 0 && !loadingMore && !feedError"');
    replace(':data-item-id="item.id" class="waterfall-item"', ':data-item-id="item.id" v-feed-impression="isRecommendation ? item.id : null" class="waterfall-item"');
    replace('            <div v-if="loadingMore" class="loading-more">', `            <div v-if="feedError" class="feed-message" role="alert">
                <span>{{ feedError }}</span>
                <button type="button" @click="retryFeed">{{ feedExpired ? '刷新换一批' : '重试' }}</button>
            </div>
            <div v-else-if="loadingMore" class="loading-more">`);
    replace('            <div v-else-if="!canLoadMore && contentList.length > 0" class="no-more">', `            <button v-else-if="isRecommendation && canLoadMore" type="button" class="feed-revisit" @click="loadMoreContent">继续浏览</button>
            <div v-else-if="!canLoadMore && contentList.length > 0" class="no-more">`);
    replace('                <span class="no-more-text">没有更多内容了</span>', `                <template v-if="isRecommendation">
                    <span class="no-more-text feed-end-text">你已看完当前内容</span>
                    <button type="button" class="feed-revisit" @click="initContent">重逛往期</button>
                </template>
                <span v-else class="no-more-text">没有更多内容了</span>`);
    replace('</style>', `.feed-message { display:flex; gap:12px; align-items:center; justify-content:center; flex-wrap:wrap; }
.feed-message button, .feed-revisit { font:inherit; color:inherit; border:1px solid currentColor; border-radius:16px; padding:6px 14px; background:transparent; cursor:pointer; }
.feed-revisit { margin-left:12px; }
.feed-end-text::before, .feed-end-text::after { display:none; }
</style>`);
  });
}
