import "server-only";

export function runtimeConfigurationErrors() {
  if (process.env.NODE_ENV !== "production") return [];

  const errors: string[] = [];
  const ratingsEnabled = process.env.RATINGS_ENABLED === "true";
  const visitorsEnabled = process.env.VISITOR_COUNTER_ENABLED !== "false";
  const commentsEnabled = process.env.COMMENTS_ENABLED === "true";
  const niurenNotesEnabled = process.env.NIUREN_NOTES_ENABLED === "true";
  const danmuHotEnabled = process.env.DANMU_HOT_RANKING_ENABLED === "true";
  const authEnabled = process.env.AUTH_ENABLED === "true";
  const studioEnabled = Boolean(
    process.env.DANMU_API_BASE_URL?.trim()
    && process.env.DANMU_EXTERNAL_ROOM_ID?.trim(),
  );
  const databaseRequired = ratingsEnabled || visitorsEnabled || commentsEnabled || niurenNotesEnabled || danmuHotEnabled || authEnabled;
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

  if (authEnabled) {
    const secret = process.env.BETTER_AUTH_SECRET?.trim() || "";
    if (secret.length < 32 || secret.includes("replace-with") || secret === cookieSecret) errors.push("邮箱登录需要独立且至少 32 字符的 BETTER_AUTH_SECRET。");
    try {
      const url = new URL(process.env.BETTER_AUTH_URL || "");
      if (url.protocol !== "https:" || url.origin !== new URL(process.env.NEXT_PUBLIC_SITE_URL || "").origin) throw new Error("Invalid auth URL");
    } catch { errors.push("BETTER_AUTH_URL 必须与正式站点的 HTTPS 地址一致。"); }
    for (const name of ["TENCENT_SES_SECRET_ID", "TENCENT_SES_SECRET_KEY", "TENCENT_SES_REGION", "TENCENT_SES_FROM"]) {
      if (!process.env[name]?.trim()) errors.push(`邮箱登录需要配置 ${name}。`);
    }
    const template = Number(process.env.TENCENT_SES_TEMPLATE_ID);
    if (!Number.isSafeInteger(template) || template <= 0) errors.push("邮箱登录需要有效的 TENCENT_SES_TEMPLATE_ID。");
  }
  if (studioEnabled) {
    const studioPassword = process.env.DANMU_STUDIO_PASSWORD?.trim() ?? "";
    const studioSecret = (
      process.env.DANMU_STUDIO_SESSION_SECRET
      ?? process.env.BETTER_AUTH_SECRET
      ?? process.env.RATING_COOKIE_SECRET
      ?? ""
    ).trim();
    if (!studioPassword) errors.push("启用主播工作台时必须设置 DANMU_STUDIO_PASSWORD。");
    if (studioSecret.length < 32 || studioSecret.includes("replace-with")) {
      errors.push("主播工作台会话签名密钥必须至少为 32 个字符。");
    }
  }
  return errors;
}
