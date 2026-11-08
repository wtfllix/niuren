import { readFile, writeFile, mkdir } from "node:fs/promises";
import { templateDigest, validatePrior } from "./community-launch-mail-core.mjs";
const encode=(source)=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
const receiptPath=process.argv[2];
if(!receiptPath) throw new Error("Usage: node scripts/build-community-launch-mail-runtime.mjs <private-confirmed-receipt.json>");
const receipt=JSON.parse(await readFile(receiptPath,"utf8"));
validatePrior(receipt);
const html=await readFile("docs/email-templates/community-launch.html","utf8");
const text=await readFile("docs/email-templates/community-launch.txt","utf8");
let worker=await readFile("scripts/send-community-launch-mail.mjs","utf8");
worker=worker.replace("./tencent-ses.mjs",encode(await readFile("scripts/tencent-ses.mjs","utf8")))
  .replace("./community-launch-mail-core.mjs",encode(await readFile("scripts/community-launch-mail-core.mjs","utf8")))
  .replace('await readFile(new URL("../deploy/postgres/032-mail-campaign-deliveries.sql", import.meta.url), "utf8")',
    JSON.stringify(await readFile("deploy/postgres/032-mail-campaign-deliveries.sql","utf8")));
const prefix=`process.env.NIUREN_MAIL_TEMPLATE_DIGEST=${JSON.stringify(templateDigest(html,text))};\nprocess.env.NIUREN_MAIL_PRIOR_RECEIPT=${JSON.stringify(JSON.stringify(receipt))};\n`;
await mkdir("artifacts/community-launch-mail",{recursive:true});
await writeFile("artifacts/community-launch-mail/runtime.mjs",prefix+worker,{mode:0o600});
console.log("Built private artifacts/community-launch-mail/runtime.mjs (contains test recipient; do not commit)");
