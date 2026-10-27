# 小牛书数据库兼容说明

品牌名称变化不重命名数据库 `xiaoshiliu`、用户公开字段 `user_id` 或业务表。页面展示的牛崽ID仍对应社区的 user_id，不能替代主站账号ID。

原有 users、posts、comments、likes、collections、follows、notifications、reports 等表维持原结构；本轮品牌改造没有新增迁移，也不修改生产数据。

现有账号桥接使用 niuren_accounts 和 niuren_sessions，媒体清单使用 niuren_media；首次资料设置功能另有 niuren_profile_setup。它们属于此前接入/资料设置工作，不因本轮品牌改造重新执行生产 SQL。

主站数据库不与社区共享表。后续头像昵称同步、授权位置、荣誉勋章、个人主页链接与积分关联需要显式接口与权限，不能靠改名或直接读库实现。
