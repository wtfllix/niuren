import "server-only";

export function runtimeConfigurationErrors() {
  if (process.env.NODE_ENV !== "production") return [];

  const errors: string[] = [];
  const ratingsEnabled = process.env.RATINGS_ENABLED === "true";
  const visitorsEnabled = process.env.VISITOR_COUNTER_ENABLED !== "false";
  const databaseRequired = ratingsEnabled || visitorsEnabled;
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const cookieSecret = process.env.RATING_COOKIE_SECRET?.trim();

  if (databaseRequired && !databaseUrl) {
    errors.push("启用评分或访客统计时必须设置 DATABASE_URL。");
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
    errors.push("启用评分或访客统计时，RATING_COOKIE_SECRET 必须至少为 32 个字符。");
  }

  return errors;
}
