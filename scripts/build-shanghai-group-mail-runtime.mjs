import ts from "typescript";
import { readFile, writeFile, mkdir } from "node:fs/promises";

// Build a self-contained stdin module for the existing production container.
// It uses server-side credentials and database access; no secrets are embedded.
const encode = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const compile = async (path) => encode(ts.transpileModule(await readFile(path, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText);
const ses = encode(await readFile("scripts/tencent-ses.mjs", "utf8"));
let core = await readFile("scripts/shanghai-group-mail-core.mjs", "utf8");
core = core.replace("./tencent-ses.mjs", ses).replace("../lib/prediction-scoring.ts", await compile("lib/prediction-scoring.ts"))
  .replace("../lib/shanghai-playoff-bracket.ts", await compile("lib/shanghai-playoff-bracket.ts"));
let worker = await readFile("scripts/send-shanghai-group-mail.mjs", "utf8");
worker = worker.replace("./shanghai-group-mail-core.mjs", encode(core));
worker = worker.replace('await readFile(new URL("../deploy/postgres/032-mail-campaign-deliveries.sql", import.meta.url), "utf8")',
  JSON.stringify(await readFile("deploy/postgres/032-mail-campaign-deliveries.sql", "utf8")));
const receiptPath = process.argv[2];
const prefix = receiptPath
  ? `process.env.NIUREN_MAIL_PRIOR_RECEIPT=${JSON.stringify(await readFile(receiptPath, "utf8"))};\n`
  : "";
await mkdir("artifacts/shanghai-group-mail", { recursive: true });
await writeFile("artifacts/shanghai-group-mail/bulk-runtime.mjs", prefix + worker, { mode: 0o600 });
console.log("Built artifacts/shanghai-group-mail/bulk-runtime.mjs");
