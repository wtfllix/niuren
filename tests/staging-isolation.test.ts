import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const compose = readFileSync("docker-compose.staging.yml", "utf8");
const envExample = readFileSync(".env.staging.example", "utf8");
const deployScript = readFileSync("scripts/deploy-staging.sh", "utf8");
const nginxExample = readFileSync("deploy/nginx/niuren-staging.conf.example", "utf8");

describe("staging Compose isolation", () => {
  it("pins a dedicated project, services, volume, network and database", () => {
    expect(compose).toContain("name: niuren-staging");
    expect(compose).toContain("staging-web:");
    expect(compose).toContain("staging-db:");
    expect(compose).toContain("name: niuren-staging-postgres-data");
    expect(compose).toContain("name: niuren-staging-internal");
    expect(compose).toContain("POSTGRES_DB: niuren_staging");
    expect(compose).toContain("POSTGRES_USER: niuren_staging");
    expect(compose).toContain("postgresql://niuren_staging:");
    expect(compose).toContain("@staging-db:5432/niuren_staging");
  });

  it("never references production containers, image, volume or database", () => {
    expect(compose).not.toContain("ghcr.io/wtfllix/niuren");
    expect(compose).not.toMatch(/\brating-data\b/);
    expect(compose).not.toContain("image: ${WEB_IMAGE");
    expect(compose).not.toContain("@db:5432/niuren\n");
  });

  it("builds its own image with the staging site URL", () => {
    expect(compose).toContain("image: niuren-staging-web:local");
    expect(compose).toContain("NEXT_PUBLIC_SITE_URL: ${NEXT_PUBLIC_SITE_URL:?");
  });

  it("binds the app to localhost on the staging port", () => {
    expect(compose).toContain('"127.0.0.1:${STAGING_WEB_PORT:-3101}:3000"');
  });

  it("keeps the staging database off the host network", () => {
    const dbService = compose.slice(compose.indexOf("staging-db:"), compose.indexOf("staging-web:"));
    expect(dbService.length).toBeGreaterThan(0);
    // A real `ports:` key at service indentation, not the explanatory comment.
    expect(dbService).not.toMatch(/^ {4}ports:/m);
  });
});

describe("staging environment template", () => {
  it("is placeholder-only and never defines DATABASE_URL", () => {
    expect(envExample).toContain("STAGING_ENVIRONMENT=niuren-staging");
    expect(envExample).not.toMatch(/^DATABASE_URL=/m);
    expect(envExample).toContain("NEXT_PUBLIC_SITE_URL=https://app-staging.niu123.net");
    expect(envExample).toContain("BETTER_AUTH_URL=https://app-staging.niu123.net");
    expect(envExample).toContain("BETTER_AUTH_SECRET=replace-with-");
  });

  it("does not carry production credentials or a production database host", () => {
    expect(envExample).not.toMatch(/^DATABASE_URL=/m);
    expect(envExample).not.toContain("niu123.net@");
    expect(envExample).not.toMatch(/TENCENT_SES_SECRET_(ID|KEY)=\S/);
  });
});

describe("staging deploy script boundaries", () => {
  it("pins the staging project, compose file and env file", () => {
    expect(deployScript).toContain('--project-name "$STAGING_PROJECT"');
    expect(deployScript).toContain('--env-file "$STAGING_ENV_FILE"');
    expect(deployScript).toContain('--file "$STAGING_COMPOSE_FILE"');
    expect(deployScript).toContain('readonly STAGING_PROJECT="niuren-staging"');
  });

  it("never pushes, SSHes, restores production data or destroys volumes", () => {
    expect(deployScript).not.toMatch(/git\s+push/);
    expect(deployScript).not.toMatch(/\bssh\b/);
    expect(deployScript).not.toContain("pg_dump");
    expect(deployScript).not.toContain("pg_restore");
    expect(deployScript).not.toMatch(/volume\s+(rm|prune)/);
    expect(deployScript).not.toContain("system prune");
    expect(deployScript).not.toContain("down -v");
    expect(deployScript).not.toContain("deploy-remote.sh");
  });

  it("applies migrations only to the staging database and checks staging health", () => {
    expect(deployScript).toContain("deploy/postgres/*.sql");
    expect(deployScript).toContain('"$STAGING_DB_SERVICE"');
    expect(deployScript).toContain('"$STAGING_DB_USER"');
    expect(deployScript).toContain('/health');
    expect(deployScript).toContain("compose build \"$STAGING_WEB_SERVICE\"");
  });
});

describe("staging nginx example", () => {
  it("serves the staging host from an isolated upstream", () => {
    expect(nginxExample).toContain("server_name app-staging.niu123.net;");
    expect(nginxExample).toContain("server 127.0.0.1:3101;");
    expect(nginxExample).toContain("upstream niuren_staging_nextjs");
    expect(nginxExample).not.toContain("server 127.0.0.1:3000;");
  });
});
