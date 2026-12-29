// Records visits to the live site with cookies and session recordings. Text typed into fields is hidden.
if (location.hostname === "anbase.aliturki.com") {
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
    });
  document.head.append(script);
}
