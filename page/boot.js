// Redirects the sandboxed plugin iframe to magpie.service (magpie web) or 127.0.0.1:<port> (desktop).
(async () => {
  const DEFAULT_PORT = 37419;
  const stateEl = document.getElementById("state");

  try {
    await magpie.ready;
    const theme = magpie.theme || {};
    const dark = theme.dark !== false;
    const lang = String(theme.lang || "zh").toLowerCase().startsWith("en") ? "en" : "zh";
    if (lang === "en") stateEl.textContent = "Connecting…";

    let port = DEFAULT_PORT;
    try {
      const opts = await magpie.options.get();
      if (opts && Number(opts.port) > 0) port = Math.round(Number(opts.port));
    } catch {
      // keep default port
    }

    const base = magpie.service
      ? magpie.service.endsWith("/")
        ? magpie.service
        : `${magpie.service}/`
      : `http://127.0.0.1:${port}/`;

    location.replace(`${base}?dark=${dark ? "1" : "0"}&lang=${encodeURIComponent(lang)}`);
  } catch (err) {
    stateEl.textContent = err instanceof Error ? err.message : String(err);
  }
})();
