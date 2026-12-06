(async () => {
  const DEFAULT_PORT = 37419;
  const titleEl = document.getElementById("title");
  const hintEl = document.getElementById("hint");

  try {
    await magpie.ready;
    const theme = magpie.theme || {};
    const dark = theme.dark !== false;
    const rawLang = String(theme.lang || "zh").toLowerCase();
    const lang = rawLang.startsWith("en") ? "en" : "zh";

    if (lang === "en") {
      titleEl.textContent = "Connecting to Token Heatmap service…";
      hintEl.textContent = "Starting the Magpie plugin host usually takes a second.";
    }

    let port = DEFAULT_PORT;
    try {
      const opts = await magpie.options.get();
      if (opts && Number(opts.port) > 0) {
        port = Math.round(Number(opts.port));
      }
    } catch {
      // keep default port
    }

    const base = magpie.service
      ? magpie.service.endsWith("/")
        ? magpie.service
        : `${magpie.service}/`
      : `http://127.0.0.1:${port}/`;

    const query = `?dark=${dark ? "1" : "0"}&lang=${encodeURIComponent(lang)}`;
    location.replace(`${base}${query}`);
  } catch (err) {
    titleEl.textContent = "Failed to initialize Token Heatmap page";
    hintEl.textContent = err instanceof Error ? err.message : String(err);
  }
})();
