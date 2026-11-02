// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyBilibiliEditor } from './apply-bilibili-editor.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
export async function applyBilibili(source) {
  const front = path.join(source,'vue3-project'), back = path.join(source,'express-project');
  async function edit(base,file,before,after) {
    const full = path.join(base,file), text = await readFile(full,'utf8');
    if (!text.includes(before)) throw new Error('Bilibili patch mismatch: ' + file);
    await writeFile(full,text.replace(before,after));
  }
  await cp(path.join(here,'bilibili.cjs'),path.join(back,'niuren-bilibili.cjs'));
  await cp(path.join(here,'bilibili-links.js'),path.join(front,'src/utils/niuren-bilibili.js'));
  for (const name of ['BilibiliCard.vue','BilibiliInsert.vue']) await cp(path.join(here,name),path.join(front,'src/components',name));
  await edit(back,'app.js',"niuren.mount(app);",`niuren.mount(app);
require('./niuren-bilibili.cjs').mount(app, createLimiter({windowMs:60000,max:60}));`);
  await edit(front,'src/components/ContentRenderer.vue',"import { computed } from 'vue'",`import { computed } from 'vue'
import BilibiliCard from './BilibiliCard.vue'
import { videoSegments } from '@/utils/niuren-bilibili'`);
  await edit(front,'src/components/ContentRenderer.vue','const props = defineProps({','const props = defineProps({\n  bilibili: {type:Boolean,default:false},');
  await edit(front,'src/components/ContentRenderer.vue','// 处理mention链接点击事件',`const segments = computed(() => props.bilibili ? videoSegments(parsedText.value) : [{html:parsedText.value}])

// 处理mention链接点击事件`);
  await edit(front,'src/components/ContentRenderer.vue','      <span class="mention-text" v-html="parsedText" @click="handleMentionClick"></span>',`      <template v-for="(segment,index) in segments" :key="index">
        <BilibiliCard v-if="segment.url" :url="segment.url" />
        <span v-else class="mention-text" v-html="segment.html" @click="handleMentionClick"></span>
      </template>`);
  await edit(front,'src/components/DetailCard.vue','<ContentRenderer :text="postData.content"','<ContentRenderer :bilibili="true" :text="postData.content"');
  await edit(front,'src/components/DetailCard.vue',"import { ref,", "import { hasVideoLink } from '@/utils/niuren-bilibili'\nimport { ref,");
  await edit(front,'src/components/DetailCard.vue',"'page-mode': pageMode", "'page-mode': pageMode, 'bilibili-only': bilibiliOnly");
  await edit(front,'src/components/DetailCard.vue','const cardWidth = computed(() => {',`const bilibiliOnly = computed(() => props.item.type !== 2 && !(props.item.images?.length) && hasVideoLink(props.item.originalData?.content || props.item.content || ''))

const cardWidth = computed(() => {
  if (bilibiliOnly.value) return Math.min(680, windowWidth.value * 0.95)`);
  await edit(front,'src/components/DetailCard.vue','</style>',`
/* A shared Bilibili link does not require an uploaded cover or an empty media column. */
.detail-card.bilibili-only.page-mode { max-width:680px; }
.detail-card.bilibili-only .image-section,
.detail-card.bilibili-only .mobile-image-container { display:none; }
.detail-card.bilibili-only .content-section { width:100% !important; max-width:100%; }
</style>`);
  await edit(front,'src/views/publish/index.vue',"import ContentEditableInput from '@/components/ContentEditableInput.vue'",`import ContentEditableInput from '@/components/ContentEditableInput.vue'
import BilibiliInsert from '@/components/BilibiliInsert.vue'`);
  await edit(front,'src/views/publish/index.vue',"import BilibiliInsert from '@/components/BilibiliInsert.vue'", "import BilibiliInsert from '@/components/BilibiliInsert.vue'\nimport { hasVideoLink } from '@/utils/niuren-bilibili'");
  // Upstream requires an image even for a text post. An explicit Bilibili link is sufficient here.
  const publishFile = path.join(front,'src/views/publish/index.vue');
  let publish = await readFile(publishFile,'utf8');
  const count = '    return multiImageUploadRef.value.getImageCount() > 0';
  const guard = 'if (!multiImageUploadRef.value || multiImageUploadRef.value.getImageCount() === 0) {';
  if (publish.split(count).length !== 3 || publish.split(guard).length !== 3) throw new Error('Bilibili media validation anchors changed');
  publish = publish.split(count).join('    return hasVideoLink(form.content) || multiImageUploadRef.value.getImageCount() > 0');
  publish = publish.split(guard).join('if (!hasVideoLink(form.content) && (!multiImageUploadRef.value || multiImageUploadRef.value.getImageCount() === 0)) {');
  await writeFile(publishFile,publish);
  await edit(front,'src/views/publish/index.vue','          <div class="char-count">{{ form.content.length }}/2000</div>','          <div class="char-count">{{ form.content.length }}/2000</div>\n          <BilibiliInsert v-model="form.content" />');
  await applyBilibiliEditor(source);
}
