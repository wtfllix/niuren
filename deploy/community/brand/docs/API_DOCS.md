# 小牛书接口与账号边界

前端统一请求同源 `/api`；不要把数据库、存储密钥或主站登录密码传给前端。

## 社区能力

用户资料 `/api/users/:id`（路径标识为社区 user_id）、帖子 `/api/posts`、评论 `/api/comments`、点赞 `/api/likes`、收藏 `/api/collections`、关注及搜索、通知、举报和管理员接口继续沿用原项目 API。详情与参数以对应源码中的路由为准；私有操作必须验证本人社区会话。

## 已有主站对接

`/api/niuren/start`、`callback`、`bootstrap` 组成现有登录交接；主站 `/api/community/authorize` 和 `/api/community/session` 验证登录会话。账号映射按不可变主站用户ID建立，社区数字ID、公开牛崽ID和主站ID不得混用。

`/api/niuren/profile-setup` 读写当前社区账号是否已保存或跳过首次资料设置。不会修改主站资料。

## 上传与内容治理

`POST /api/upload/single` 接收图片；`/api/files/:kind/:filename` 提供稳定读取链接。普通用户投稿强制待审；视频开关默认关闭。图片、视频的实际限额与文件类型校验以社区运行配置和媒体适配代码为准。

昵称头像同步、用户授权位置、荣誉勋章与积分需要另行设计接口和授权，不从主站数据库直接读表。
