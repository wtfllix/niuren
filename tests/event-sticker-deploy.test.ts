import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

const run = promisify(execFile);

it.each(["empty", "eligible", "preview-failure", "empty-backup", "invalid-backup", "apply-failure"])(
  "event sticker release handles %s before switching Web",
  async (scenario) => {
    const directory = await mkdtemp(join(tmpdir(), "event-sticker-release-"));
    try {
      await mkdir(join(directory, "deploy"));
      await mkdir(join(directory, "bin"));
      await mkdir(join(directory, "scripts/sql/event-stickers"), { recursive: true });
      await writeFile(join(directory, "deploy/backfill-event-stickers.sh"), await readFile("deploy/backfill-event-stickers.sh"));
      for (const file of ["10-preview.sql", "20-apply.sql"]) {
        await writeFile(join(directory, "scripts/sql/event-stickers", file), await readFile(`scripts/sql/event-stickers/${file}`));
      }
      await writeFile(join(directory, "bin/docker"), `#!/usr/bin/env bash
set -eu
case " $* " in
  *" pg_dump "*)
    echo backup >> "$REVIEW_LOG"
    if [[ "$REVIEW_SCENARIO" != "empty-backup" ]]; then echo fixture-dump; fi
    ;;
  *" pg_restore "*)
    cat >/dev/null
    echo validate >> "$REVIEW_LOG"
    [[ "$REVIEW_SCENARIO" != "invalid-backup" ]]
    ;;
  *" psql "*)
    sql="$(cat)"
    if [[ "$sql" == *"Read-only preview"* ]]; then
      echo preview >> "$REVIEW_LOG"
      [[ "$REVIEW_SCENARIO" != "preview-failure" ]] || exit 1
      if [[ "$REVIEW_SCENARIO" != "empty" ]]; then
        printf 'event_demo_001|3|1|2\nevent_demo_002|1|0|1\n'
      fi
    else
      echo apply >> "$REVIEW_LOG"
      [[ "$REVIEW_SCENARIO" != "apply-failure" ]] || exit 1
      echo granted
    fi
    ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
      const log = join(directory, "commands.log");
      const result = await run("bash", [join(directory, "deploy/backfill-event-stickers.sh"), "abcdef0"], {
        env: { ...process.env, PATH: `${join(directory, "bin")}:${process.env.PATH}`, REVIEW_LOG: log, REVIEW_SCENARIO: scenario },
      }).then((output) => ({ ok: true, stdout: output.stdout }), () => ({ ok: false, stdout: "" }));
      expect(result.ok).toBe(["empty", "eligible"].includes(scenario));
      const calls = (await readFile(log, "utf8")).trim().split("\n");
      const expected = scenario === "empty" || scenario === "preview-failure" ? ["preview"]
        : scenario === "empty-backup" ? ["preview", "backup"]
        : scenario === "invalid-backup" ? ["preview", "backup", "validate"]
        : ["preview", "backup", "validate", "apply"];
      expect(calls).toEqual(expected);
      if (scenario === "eligible") expect(result.stdout).toContain("待补发 3 张活动贴纸");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);

it("syncs backfill SQL and runs the guarded backfill after migrations and before Web switches", async () => {
  const deployment = await readFile("scripts/deploy-remote.sh", "utf8");
  const backfill = deployment.indexOf('bash deploy/backfill-event-stickers.sh "$short_sha"');
  expect(deployment.indexOf('"$root_dir/scripts/sql/event-stickers/"')).toBeGreaterThan(0);
  expect(backfill).toBeGreaterThan(deployment.indexOf("< deploy/postgres/039-note-rewards.sql"));
  expect(backfill).toBeLessThan(deployment.indexOf('sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=sha-$short_sha/"'));
});
