import { spawn } from "node:child_process";
import { resolve } from "node:path";
// Next propagates execArgv through NODE_OPTIONS, which cannot contain --env-file.
// Load the test environment in-process before launching the existing Next CLI.
process.loadEnvFile(resolve(import.meta.dirname,"..",".env.voice.local"));
const port=process.env.VOICE_TEST_PORT ?? "4185";
if (!/^\d{4,5}$/.test(port) || Number(port)>65535) throw new Error("Invalid voice test port");
const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port",port],{
  cwd:resolve(import.meta.dirname,".."),env:process.env,stdio:"inherit",
});
process.once("SIGINT",()=>child.kill("SIGINT"));
process.once("SIGTERM",()=>child.kill("SIGTERM"));
child.once("exit",code=>{process.exitCode=code ?? 1;});
