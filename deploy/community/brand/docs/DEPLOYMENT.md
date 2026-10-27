# 小牛书部署与配置

社区与主站独立运行，前端仅向 Nginx 开放，数据库和后台不直接暴露公网。部署须使用主项目已审核的发布流程，本品牌适配不自动发布或修改生产数据库。

## 配置原则

- 身份认证：保留现有主站账号映射与短时票据，不复制密码、不共享数据库表。
- 图片：IMAGE_UPLOAD_STRATEGY=local；独立本地媒体由现有适配层管理。
- 视频：VIDEO_UPLOAD_STRATEGY=local，COMMUNITY_VIDEO_ENABLED=false。
- 邮件：EMAIL_ENABLED 可配置；现有 SSO 实例不使用社区独立邮箱注册。SMTP 凭据只在私有环境文件中配置。
- IP_LOCATION_ENABLED=false，IP_LOCATION_API 留空；明确评估和配置后才允许外部属地查询。
- SENSITIVE_WORD_CHECK_ENABLED=true；保留举报与发帖审核。
- 示例配置中不填写真实数据库、邮件或 OSS/R2 密钥。

## 资源与源码

上传文件与 MySQL 数据分别放持久卷，备份保留历史文件，切勿运行演示灌装。关于页、许可证和对应版本源码必须可访问；当前不提供独立安装包。

完整运行和升级命令在对应源码的 NIUREN-INTEGRATION.md、niuren-integration/ 和主项目 docs/COMMUNITY.md 中维护。
