// Records visits to the live site with cookies and session recordings. Text typed into fields is hidden.
if (["anbase.aliturki.com"].includes(location.hostname)) {
  const EVENTS = {
    installCopied: "install command copied",
    codeCopied: "code copied",
    copyFailed: "copy failed",
    githubOpened: "github opened",
    npmOpened: "npm opened",
    docsOpened: "docs opened",
    searchUsed: "docs search used",
    themeChanged: "theme changed",
    pageMissing: "404 seen",
  };
  const COPY_WAYS = { button: "button", selection: "selection" };
  const INSTALL_COMMAND =
    /^[$\s]*(npx|bunx|npm (i|install|create)|bun (add|create)|pnpm (add|create|dlx)|yarn (add|create)|docker (run|compose)|uvx|uv tool install|pip install|curl|git clone)\s/;
  const DOCS_PATH = /(^|\/)docs(\/|$)/;
  const AREAS =
    "[data-place], dialog, [role=dialog], header, footer, nav, aside, section[id], main";
  const THEME_BUTTONS =
    "[data-theme-toggle], [data-theme-switch], [aria-label='Switch between light and dark']";
  const SEARCH_RESULTS =
    "[role=option], [role=dialog] button[aria-selected], [data-search-results] li";
  const SEARCH_SETTLED_MS = 1500;
  const SEARCH_INDEX_LOADED_MS = 4000;
  const THEME_APPLIED_MS = 300;

  const waiting = [];
  let client = null;
  const track = (name, place, details) => {
    const properties = { place, ...details };
    if (client === null) waiting.push([name, properties]);
    else client.capture(name, properties);
  };

  const placeOf = (element) => {
    const area = element?.closest(AREAS);
    if (!area) return "page";
    return area.dataset.place || area.id || area.tagName.toLowerCase();
  };

  let lastClicked = null;
  const reportCopy = (text, place, way) => {
    const name = INSTALL_COMMAND.test(text)
      ? EVENTS.installCopied
      : EVENTS.codeCopied;
    track(name, place, { way });
  };
  if (navigator.clipboard) {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (text) => {
      const place = placeOf(lastClicked);
      try {
        await write(text);
      } catch (error) {
        track(EVENTS.copyFailed, place, {});
        throw error;
      }
      reportCopy(text, place, COPY_WAYS.button);
    };
  }
  document.addEventListener("copy", () => {
    const selection = getSelection();
    const start = selection?.anchorNode;
    const element = start instanceof Element ? start : start?.parentElement;
    const code = element?.closest("pre, code");
    if (code)
      reportCopy(selection.toString(), placeOf(code), COPY_WAYS.selection);
  });

  const linkEvent = (link) => {
    if (link.hostname === "github.com") return EVENTS.githubOpened;
    if (link.hostname === "www.npmjs.com") return EVENTS.npmOpened;
    const isToDocs =
      link.origin === location.origin && DOCS_PATH.test(link.pathname);
    return isToDocs && !DOCS_PATH.test(location.pathname)
      ? EVENTS.docsOpened
      : null;
  };

  let searchTimer = null;
  const reportSearch = () => {
    if (searchTimer === null) return;
    clearTimeout(searchTimer);
    searchTimer = null;
    track(EVENTS.searchUsed, "search", {
      results: document.querySelectorAll(SEARCH_RESULTS).length,
    });
  };
  // The first search also downloads the index, so an empty list may only mean it is still loading.
  const onSearchSettled = () => {
    if (document.querySelector(SEARCH_RESULTS)) reportSearch();
    else searchTimer = setTimeout(reportSearch, SEARCH_INDEX_LOADED_MS);
  };
  document.addEventListener("input", (event) => {
    if (
      !event.target
        .closest("dialog, [role=dialog]")
        ?.querySelector(
          "[role=combobox], [data-fd-search-dialog-input], [type=search]",
        )
    )
      return;
    clearTimeout(searchTimer);
    searchTimer =
      event.target.value.trim() === ""
        ? null
        : setTimeout(onSearchSettled, SEARCH_SETTLED_MS);
  });
  document.addEventListener(
    "keydown",
    (event) => event.key === "Enter" && reportSearch(),
    { capture: true },
  );

  const themeNow = () => {
    const root = document.documentElement;
    return (
      root.dataset.theme ?? (root.classList.contains("dark") ? "dark" : "light")
    );
  };
  const onClick = (event) => {
    if (!(event.target instanceof Element)) return;
    lastClicked = event.target;
    const link = event.target.closest("a[href]");
    const name = link && linkEvent(link);
    if (name) track(name, placeOf(link), { to: link.origin + link.pathname });
    if (event.target.closest(SEARCH_RESULTS)) reportSearch();
    if (event.target.closest(THEME_BUTTONS)) {
      setTimeout(
        () =>
          track(EVENTS.themeChanged, placeOf(lastClicked), {
            theme: themeNow(),
          }),
        THEME_APPLIED_MS,
      );
    }
  };
  document.addEventListener("click", onClick, { capture: true });

  const [visit] = performance.getEntriesByType("navigation");
  if (visit?.responseStatus === 404) track(EVENTS.pageMissing, "page", {});

  const proxy = "https://e.aliturki.com";
  const script = document.createElement("script");
  script.src = `${proxy}/static/1/array.js`;
  script.async = true;
  script.crossOrigin = "anonymous";
  script.onload = () =>
    window.posthog.init("phc_vXeXD7uovimoWNfxzsdteaYtoooPSHKJg3tmqdeRDNcN", {
      api_host: proxy,
      ui_host: "https://us.posthog.com",
      defaults: "2026-08-30",
      cross_subdomain_cookie: false,
      session_recording: { maskAllInputs: true },
      disable_surveys: true,
      capture_performance: { web_vitals: true },
      capture_exceptions: true,
      capture_dead_clicks: true,
      capture_heatmaps: true,
      loaded: (posthog) => {
        posthog.register({ site: "anbase" });
        client = posthog;
        for (const [name, properties] of waiting.splice(0))
          posthog.capture(name, properties);
      },
    });
  document.head.append(script);
}
