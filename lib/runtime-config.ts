import "server-only";

export function runtimeConfigurationErrors() {
  if (process.env.NODE_ENV !== "production") return [];

  const errors: string[] = [];
  const ratingsEnabled = process.env.RATINGS_ENABLED === "true";
  const visitorsEnabled = process.env.VISITOR_COUNTER_ENABLED !== "false";
  const commentsEnabled = process.env.COMMENTS_ENABLED === "true";
  const niurenNotesEnabled = process.env.NIUREN_NOTES_ENABLED === "true";
  const danmuHotEnabled = process.env.DANMU_HOT_RANKING_ENABLED === "true";
  const databaseRequired = ratingsEnabled || visitorsEnabled || commentsEnabled || niurenNotesEnabled || danmuHotEnabled;
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const cookieSecret = process.env.RATING_COOKIE_SECRET?.trim();

  if (databaseRequired && !databaseUrl) {
    errors.push("启用评分、访客统计或留言时必须设置 DATABASE_URL。");
  } else if (databaseRequired && databaseUrl) {
    try {
      const url = new URL(databaseUrl);
      if (!["postgres:", "postgresql:"].includes(url.protocol) || databaseUrl.includes("replace-with")) {
        errors.push("DATABASE_URL 必须是有效的 PostgreSQL 生产连接地址。");
      }
    } catch {
      errors.push("DATABASE_URL 必须是有效的 PostgreSQL 生产连接地址。");
    }
  }
  if (
    databaseRequired
    && (!cookieSecret || cookieSecret.length < 32 || cookieSecret.includes("replace-with"))
  ) {
    errors.push("启用评分、访客统计或留言时，RATING_COOKIE_SECRET 必须至少为 32 个字符。");
  }
  if (commentsEnabled || niurenNotesEnabled) {
    const teamDomain = process.env.CF_ACCESS_TEAM_DOMAIN?.trim();
    const audience = process.env.CF_ACCESS_AUD?.trim();
    const adminEmails = (process.env.COMMENT_ADMIN_EMAILS ?? "")
      .split(",")
      .map((email) => email.trim())
      .filter(Boolean);
    let validTeamDomain = false;
    try {
      const teamUrl = new URL(teamDomain?.startsWith("https://") ? teamDomain : `https://${teamDomain}`);
      validTeamDomain = teamUrl.protocol === "https:" && teamUrl.hostname.endsWith(".cloudflareaccess.com");
    } catch {
      validTeamDomain = false;
    }
    if (
      !validTeamDomain
      || !audience
      || audience.length < 16
      || !adminEmails.length
      || adminEmails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      || teamDomain?.includes("your-team")
      || audience.includes("replace-with")
      || adminEmails.some((email) => email.endsWith("@example.com"))
    ) {
      errors.push("启用公开留言时必须配置 Cloudflare Access 团队域名、AUD 和管理员邮箱。");
    }
  }

  return errors;
}
