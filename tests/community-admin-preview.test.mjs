import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe,it,expect} from 'vitest';
import {applyAdminPreview} from '../deploy/community/apply-admin-preview.mjs';

const handlers=['fetchComments','loadMoreComments','setCommentSort','handleReport','handleDeleteComment','handleDeleteReply','handleDeleteConfirmed','performDeleteComment','performDeleteReply','handlePinComment','handleFollow','handleUnfollow','toggleLike','toggleCommentLike','toggleCollect','handleShare','handleReplyComment','handleSendComment','handlePasteImage','fetchPostDetail'];
const fixture=`const props = defineProps({});
const commentCount = computed(() => commentStore.getComments(props.item.id).total || 0)
<div class="author-right-actions"></div><div class="footer-actions"></div>
if (!props.disableAutoFetch) {};
if (userStore.isLoggedIn && !userStore.userInfo) {};
${handlers.map(name=>`const ${name} = async () => { calls.push('${name}') }`).join('\n')}
</style>`;

describe('admin preview opt-in boundary',()=>{
  it('blocks public fetch/write handlers only for read-only previews, preserves normal behavior, and applies once',async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'niuren-preview-'));
    try {
      const file=path.join(root,'vue3-project/src/components/DetailCard.vue');await mkdir(path.dirname(file),{recursive:true});await writeFile(file,fixture);
      await applyAdminPreview(root);const patched=await readFile(file,'utf8');await applyAdminPreview(root);expect(await readFile(file,'utf8')).toBe(patched);
      expect(patched).toContain('readOnly: { type: Boolean, default: false }');
      expect(patched).toContain('if (!props.readOnly && !props.disableAutoFetch)');
      for(const readOnly of [true,false]) {
        const calls=[];
        for(const name of handlers) {
          const block=patched.match(new RegExp('const '+name+' = async \\(\\) => \\{([\\s\\S]*?)\\}'))[1];
          await new Function('props','calls',`return (async()=>{${block}})()` )({readOnly},calls);
        }
        expect(calls).toEqual(readOnly?[]:handlers);
      }
    } finally {await rm(root,{recursive:true,force:true})}
  });
});

describe('admin post loading',()=>{
  it('discards an older response when switching posts or closing the preview',async()=>{
    const component=await readFile(new URL('../deploy/community/admin-ui/views/admin/components/PostPreviewDrawer.vue',import.meta.url),'utf8');
    const setup=component.split('<script setup>')[1].split('</script>')[0].replace(/^import .*$/gm,'');
    const props={visible:true,postId:1},pending=[],events=[];
    let watched;
    const api={get:url=>new Promise(resolve=>pending.push({url,resolve}))};
    const vm=new Function('ref','computed','watch','defineProps','defineEmits','request',setup+'\nreturn {post,loading,error}')(
      value=>({value}),fn=>({get value(){return fn()}}),(_source,callback)=>{watched=callback},()=>props,()=> (...args)=>events.push(args),api);
    watched([true]);props.postId=2;watched([true]);
    expect(pending.map(item=>item.url)).toEqual(['/admin/posts/1','/admin/posts/2']);
    pending[0].resolve({success:true,data:{id:1}});await Promise.resolve();await Promise.resolve();
    expect(vm.post.value).toBeNull();expect(vm.loading.value).toBe(true);
    pending[1].resolve({success:true,data:{id:2}});await Promise.resolve();await Promise.resolve();
    expect(vm.post.value.id).toBe(2);expect(events).toEqual([['loaded',{id:2}]]);
    props.postId=3;watched([true]);props.visible=false;watched([false]);
    pending[2].resolve({success:true,data:{id:3}});await Promise.resolve();await Promise.resolve();
    expect(vm.post.value).toBeNull();expect(vm.loading.value).toBe(false);expect(events).toHaveLength(1);
  });
});
