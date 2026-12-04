// Magpie host entry for magpie-quota-4col.
// Zero side-effects on import; starts local server only when Magpie invokes server().
import { startServer } from "./lib/server.mjs";

let started = null;

export default {
  id: "magpie-quota-4col",
  server: async (input, options) => {
    if (!started) {
      const n = Number(options?.port);
      const port = Number.isInteger(n) && n > 0 && n < 65536 ? n : undefined;
      started = startServer({
        port,
        configDir: input?.directory,
      }).catch((err) => {
        started = null;
        console.error("[magpie-quota-4col] failed to start:", err?.message || err);
        throw err;
      });
    }
    const info = await started;
    return { ok: true, port: info.port };
  },
};
