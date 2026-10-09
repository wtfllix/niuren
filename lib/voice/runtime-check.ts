// Load the Worker's entire dependency graph without opening sockets or a pool.
// Docker runs this against the final standalone filesystem before publishing.
import "../database-pool.ts";
import "../kook/client.ts";
import "../kook/websocket.ts";
import "./config.ts";
import "./repository.ts";
import "./service.ts";
