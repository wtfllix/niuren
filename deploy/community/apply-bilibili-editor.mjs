// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp,readFile,writeFile } from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
export async function applyBilibiliEditor(source) {
  const front=path.join(source,'vue3-project');
  await cp(path.join(here,'BilibiliEditorCard.vue'),path.join(front,'src/components/BilibiliEditorCard.vue'));
  await cp(path.join(here,'bilibili-editor.js'),path.join(front,'src/utils/niuren-bilibili-editor.js'));
  async function edit(file,before,after,all=false) {
    const full=path.join(front,file),value=await readFile(full,'utf8');
    if(!value.includes(before))throw new Error('Bilibili editor anchor changed: '+file+' '+before.slice(0,50));
    await writeFile(full,all?value.split(before).join(after):value.replace(before,after));
  }
  const file='src/components/ContentEditableInput.vue';
  await edit(file,"import { sanitizeText } from '@/utils/contentSecurity'",`import { sanitizeText } from '@/utils/contentSecurity'
import { createVideoEditor } from '@/utils/niuren-bilibili-editor'
import { videoInput } from '@/utils/niuren-bilibili'`);
  await edit(file,'const props = defineProps({','const props = defineProps({\n  enableBilibili: {type:Boolean,default:false},');
  await edit(file,'const inputRef = ref(null)',`const inputRef = ref(null)
const videoEditing = ref(null), videoReplacement = ref(''), videoError = ref(''), videoReplacementInput = ref(null)
const videoEditor = createVideoEditor({
  root: () => inputRef.value,
  beforeChange: () => commitHistoryNow(),
  onChange: () => {
    if (!domModel().trim()) inputRef.value.innerHTML = ''
    syncModelFromDom()
  },
  onReplace: host => {
    videoEditing.value = host; videoReplacement.value = host.getAttribute('data-bilibili-url'); videoError.value = ''
    nextTick(() => { videoReplacementInput.value?.focus(); videoReplacementInput.value?.select() })
  }
})
function hydrateVideos() { if (props.enableBilibili) videoEditor.hydrate() }
function saveVideoReplacement() {
  const url = videoInput(videoReplacement.value)
  if (!url) { videoError.value = '请填写有效的 B 站视频链接或 BV 号'; return }
  const old = videoEditing.value?.getAttribute('data-bilibili-url') || ''
  if (domModel().length - old.length + url.length > (props.maxLength || 2000)) { videoError.value = '正文超过字数限制'; return }
  videoEditor.replace(videoEditing.value,url); closeVideoReplacement()
}
function closeVideoReplacement() {
  videoEditing.value = null
  nextTick(() => inputRef.value?.focus())
}
function trapVideoDialog(event) {
  const controls = [...event.currentTarget.querySelectorAll('input,button')]
  const first = controls[0], last = controls[controls.length - 1]
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}
function insertVideo(url) {
  if (!videoInput(url) || !inputRef.value) return
  commitHistoryNow()
  const line = document.createElement('div'); line.textContent = url
  const tail = document.createElement('div'); tail.appendChild(document.createElement('br'))
  inputRef.value.append(line,tail)
  hydrateVideos(); syncModelFromDom(); inputRef.value.focus()
  const range = document.createRange(); range.setStart(tail,0); range.collapse(true)
  const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range)
}`);
  await edit(file,'        if (child.tagName === \'DIV\') {',`        if (child.hasAttribute('data-bilibili-url')) {
          const raw = child.getAttribute('data-bilibili-url')
          if (videoInput(raw)) result += raw
        } else if (child.tagName === 'DIV') {`);
  await edit(file,'hydrateStickers(inputRef.value)','hydrateStickers(inputRef.value)\n      hydrateVideos()',true);
  await edit(file,'const handleBlur = (event) => {','const handleBlur = (event) => {\n  nextTick(hydrateVideos)');
  await edit(file,'const handleKeydown = (event) => {',`const handleKeydown = (event) => {
  if (props.enableBilibili && event.target.closest?.('[data-bilibili-url]') && event.target.closest?.('button,a')) return`);
  await edit(file,'onBeforeUnmount(() => {','onBeforeUnmount(() => {\n  videoEditor.dispose()');
  await edit(file,'const syncModelFromDom = () => {','const syncModelFromDom = () => {\n  hydrateVideos()');
  await edit(file,'    // 粘贴是一步独立操作，别和随后的敲字合并成一次撤销','    hydrateVideos()\n    // 粘贴是一步独立操作，别和随后的敲字合并成一次撤销');
  await edit(file,'      const tag = node.tagName',`      if (node.hasAttribute('data-bilibili-url')) {
        const url = node.getAttribute('data-bilibili-url')
        if (videoInput(url)) {
          line.t.push(url); line.h.push(url.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'))
        }
        return
      }
      const tag = node.tagName`);
  await edit(file,'defineExpose({','defineExpose({\n  insertVideo,');
  await edit(file,'  </div>\n</template>',`    <Teleport to="body">
    <div v-if="enableBilibili && videoEditing" class="bilibili-replace-overlay" @click.self="closeVideoReplacement" @keydown.esc.prevent="closeVideoReplacement" @keydown.tab="trapVideoDialog">
    <div class="bilibili-replace-panel" role="dialog" aria-modal="true" aria-label="替换视频链接">
    <label for="bilibili-replacement">视频链接或 BV 号</label>
    <input id="bilibili-replacement" ref="videoReplacementInput" v-model="videoReplacement" maxlength="1000" @keydown.enter.prevent="saveVideoReplacement" />
    <div class="bilibili-replace-actions">
      <button type="button" @click="saveVideoReplacement">保存链接</button>
      <button type="button" @click="closeVideoReplacement">取消</button>
    </div>
    <p v-if="videoError" role="alert">{{ videoError }}</p>
  </div>
  </div>
  </Teleport>
  </div>
</template>`);
  await edit(file,'</style>',`
.bilibili-replace-overlay { position:fixed; inset:0; z-index:20000; display:flex; align-items:center; justify-content:center; padding:20px; background:rgba(0,0,0,.35); box-sizing:border-box; }
.bilibili-replace-panel { width:100%; max-width:460px; padding:20px; border:1px solid var(--border-color-primary); border-radius:12px; background:var(--bg-color-primary); color:var(--text-color-primary); font-size:13px; box-sizing:border-box; }
.bilibili-replace-panel label { display:block; margin-bottom:8px; }
.bilibili-replace-panel input { width:100%; min-width:0; box-sizing:border-box; padding:9px; border:1px solid var(--border-color-primary); border-radius:8px; background:var(--bg-color-primary); color:var(--text-color-primary); }
.bilibili-replace-actions { display:flex; gap:8px; margin-top:10px; }
.bilibili-replace-actions button { padding:7px 12px; border:1px solid var(--border-color-primary); border-radius:8px; background:var(--bg-color-secondary); color:var(--text-color-primary); cursor:pointer; }
.bilibili-replace-panel p { margin:8px 0 0; color:#c64747; }
</style>`);
  const publish='src/views/publish/index.vue';
  await edit(publish,':enable-mention="true" :mention-users="mentionUsers"',':enable-mention="true" :enable-bilibili="true" :mention-users="mentionUsers"');
  await edit(publish,'<BilibiliInsert v-model="form.content" />','<BilibiliInsert :model-value="form.content" @insert="contentTextarea?.insertVideo($event)" />');
  // Mixed sticker/video selections must also copy URLs, never card controls or metadata.
  await edit('src/utils/inlineSticker.js',"const HTML_ESCAPE_RE =", "import { videoInput } from './niuren-bilibili'\n\nconst HTML_ESCAPE_RE =");
  await edit('src/utils/inlineSticker.js','  const tag = node.tagName',`  if (node.hasAttribute('data-bilibili-url')) {
    const url = node.getAttribute('data-bilibili-url')
    if (videoInput(url)) { line.html.push(escapeHtml(url)); line.text.push(url) }
    return
  }
  const tag = node.tagName`);
}
