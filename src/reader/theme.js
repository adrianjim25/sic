// Run in the page head, before the page paints, so it never flashes the wrong mode: the lawyer's
// choice of light or dark (the "theme" key, also read and written by reader.js), or the system's setting.
{
  let chosen;
  try {
    chosen = localStorage.getItem("theme");
  } catch {}
  document.documentElement.dataset.theme = chosen ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}
