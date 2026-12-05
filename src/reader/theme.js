// Run in the page head, before the page paints, so it never flashes the wrong mode: the lawyer's
// choice of light or dark, or the system's setting. The choice is kept in the "theme" cookie, which
// reader.js writes: a browser shares a cookie between every port of this machine, so a choice made in one
// copy of the tool holds in every other. A choice kept only in this address's storage, as before, still counts.
{
  let chosen = /(?:^|; )theme=(light|dark)(?:;|$)/.exec(document.cookie)?.[1];
  try {
    chosen ??= localStorage.getItem("theme") ?? undefined;
  } catch {}
  document.documentElement.dataset.theme = chosen ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}
