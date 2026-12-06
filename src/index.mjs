import { DEFAULT_PORT, isChildProcessGuard } from "./config.mjs";
import { getSharedRuntime } from "./scheduler.mjs";
import { startServiceServer } from "./server.mjs";

let shutdownHookRegistered = false;

function registerShutdown(rt) {
  if (shutdownHookRegistered) return;
  shutdownHookRegistered = true;
  const cleanup = () => {
    try {
      rt.scheduler?.stop?.();
    } catch {
      // ignore
    }
    try {
      rt.server?.close?.();
    } catch {
      // ignore
    }
  };
  process.once("SIGTERM", cleanup);
  process.once("SIGINT", cleanup);
  process.once("beforeExit", cleanup);
}

/**
 * Magpie Bun plugin host main entry point.
 * Starts the loopback page service (honoring options.port for ServePages(false) relocation)
 * and arms the startup check + 60-minute fallback timer.
 */
export const MagpieTokenHeatmapPlugin = async (_input, options = {}) => {
  if (isChildProcessGuard()) {
    return {};
  }

  const rt = getSharedRuntime(options);
  const cfg = rt.scheduler.getConfig();
  const listenPort =
    options && Number(options.port) > 0 ? Number(options.port) : cfg.port || DEFAULT_PORT;

  if (!rt.server) {
    rt.server = await startServiceServer(rt.scheduler, { port: listenPort });
    // Keep server socket unref'd only if explicitly asked; Bun host stays alive for RPC anyway
  }

  rt.scheduler.start({ startupDelayMs: 5_000 });
  registerShutdown(rt);

  return {};
};

export default MagpieTokenHeatmapPlugin;
