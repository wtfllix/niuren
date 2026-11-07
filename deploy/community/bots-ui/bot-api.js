import request from '@/api/request'
export async function botApi(method,path,data) {
  const result=await request({method,url:'/admin/'+path,data,timeout:300000})
  if(!result.success)throw new Error(result.message || '操作未完成')
  return result.data
}
export async function uploadBotImage(file) {
  const form=new FormData();form.append('file',file)
  const result=await request.post('/admin/bot-media/single',form,{headers:{'Content-Type':'multipart/form-data'}})
  if(!result.success)throw new Error(result.message || '上传失败')
  return result.data.url
}
export const statusText={draft:'草稿',awaiting_review:'待审核',approved:'已批准',publishing:'发布确认中',published:'已发布',rejected:'已驳回',failed:'旧失败记录，请编辑为新版本',paused:'旧暂停记录，请编辑为新版本',superseded:'历史版本'}
export const safetyText={clean:'图文安全检测通过',moderation_disabled:'图文机审未开启，可由管理员人工审批',provider_unavailable:'检测服务暂不可用，请重试送审',safety_unavailable:'安全检测未完成，请重试送审',risk_detected:'检测到风险，需修改内容或由管理员人工审批',unsupported_or_changed_image:'图片不支持或文件已变化',unsupported_inline_media:'正文内嵌媒体暂不支持安全检测',manual_size_limit:'内容超出自动检测范围',unsupported_video:'视频尚无可用安全检测'}
