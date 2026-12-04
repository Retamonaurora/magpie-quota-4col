import { startServer } from "./lib/server.mjs";

const port = Number(process.env.MAGPIE_QUOTA_4COL_PORT || 3475);
startServer({ port }).catch((err) => {
  console.error("[magpie-quota-4col] error:", err?.message || err);
  process.exit(1);
});
