import { existsSync } from "node:fs";
import { mkdir,readFile,readdir } from "node:fs/promises";
import { join,resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
const root=resolve(import.meta.dirname,"..");
process.loadEnvFile(join(root,".env.voice.local"));
const url=new URL(process.env.DATABASE_URL??"");
if(url.hostname!=="127.0.0.1"||url.port!=="55433"||url.pathname!=="/postgres"||url.username!=="postgres")
  throw new Error("Voice test DB must be the existing localhost:55433/postgres test cluster");
const dataDir=join(root,".local","kook-test-postgres");
const connect=()=>new pg.Client({connectionString:url.href,connectionTimeoutMillis:2000});
async function running(){
  const c=connect();
  try{await c.connect();await c.query("SELECT 1");return true;}
  catch(e){if(e.code==="ECONNREFUSED")return false;throw new Error("Voice test DB unavailable");}
  finally{await c.end();}
}
await mkdir(dataDir,{recursive:true,mode:0o700});
let cluster;
if(!await running()){
  cluster=new EmbeddedPostgres({databaseDir:dataDir,port:55433,user:"postgres",password:decodeURIComponent(url.password),
    persistent:true,postgresFlags:["-c","listen_addresses=127.0.0.1"],onLog:()=>{},onError:()=>{}});
  if(!existsSync(join(dataDir,"PG_VERSION")))await cluster.initialise();
  await cluster.start();
}
const c=connect();
try{
  await c.connect();
  await c.query("CREATE TABLE IF NOT EXISTS voice_local_migrations(name TEXT PRIMARY KEY)");
  for(const name of (await readdir(join(root,"deploy","postgres"))).filter(n=>n.endsWith(".sql")).sort()){
    if((await c.query("SELECT 1 FROM voice_local_migrations WHERE name=$1",[name])).rowCount)continue;
    // The public-number migration contains LOCK and needs an outer transaction.
    await c.query("BEGIN");
    await c.query(await readFile(join(root,"deploy","postgres",name),"utf8"));
    await c.query("INSERT INTO voice_local_migrations(name) VALUES($1)",[name]);
    await c.query("COMMIT");
    console.log("Isolated voice test DB applied "+name);
  }
}catch{
  await c.query("ROLLBACK").catch(()=>{});
  await cluster?.stop();throw new Error("Voice local test migration failed");
}finally{await c.end();}
if(cluster){
  const stop=async()=>{await cluster.stop();process.exit(0);};
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
}
