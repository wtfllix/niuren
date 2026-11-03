import type { Metadata } from "next";
import { copy } from "@/lib/copy";

export const metadata: Metadata = {
  title: copy.privacy.title,
  description: copy.privacy.description,
  alternates: { canonical: "/privacy" },
};

const sections = [
  ["邮箱账号", "邮箱用于接收登录验证码。验证码有效期为 5 分钟，发送间隔至少 60 秒。登录会话最长保留 30 天，可退出当前设备或全部设备。邮件通过腾讯云发送。暂不支持邮箱换绑或人工账号找回。"],
  ["用户头像", "登录用户可自行上传头像。图片会在浏览器中裁剪，并由服务器统一转换为 512×512 WebP 后保存在站点数据库中；原始上传文件不会保留。头像会显示在账号入口、账号中心和社区通行证中。"],
  ["匿名数据归属", "游客可继续参与互动。邮箱登录后可选择合并登录设备的匿名评分、留言、便利贴、点赞和收藏；匿名评分优先覆盖账号已有评分。未确认合并的数据继续保持匿名。便利贴保留发布时填写的昵称和内容。"],
  ["删除与注销", "登录后可永久删除自己账号下的留言和便利贴。注销需要重新验证邮箱，将删除账号、全部归属内容、评分、点赞、收藏和会话；未合并的匿名数据不在删除范围内。为防止旧凭据重复认领，保留不含邮箱的身份失效标记及必要的操作审计记录。"],
  [copy.privacy.deviceTitle, copy.privacy.deviceDescription],
  [copy.privacy.ratingTitle, copy.privacy.ratingDescription],
  [copy.privacy.commentTitle, copy.privacy.commentDescription],
  [copy.privacy.noteTitle, copy.privacy.noteDescription],
  [copy.privacy.danmuHotTitle, copy.privacy.danmuHotDescription],
  [copy.privacy.predictionTitle, copy.privacy.predictionDescription],
  [copy.privacy.analyticsTitle, copy.privacy.analyticsDescription],
  [copy.privacy.controlTitle, copy.privacy.controlDescription],
] as const;

export default function PrivacyPage() {
  return (
    <article className="page-shell shell privacy-page">
      <header className="page-heading brand-banner">
        <p className="eyebrow">{copy.privacy.eyebrow}</p>
        <h1>{copy.privacy.title}</h1>
        <p>{copy.privacy.description}</p>
        <small>{copy.privacy.updated}</small>
      </header>
      <div className="privacy-sections">
        {sections.map(([title, description]) => (
          <section key={title}>
            <h2>{title}</h2>
            <p>{description}</p>
          </section>
        ))}
      </div>
    </article>
  );
}
