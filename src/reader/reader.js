// The Reader's one script. It copies a card's link or text, and loads a
// provision's official page only when the lawyer opens it, so the tool renders
// each page from the verified PDF at that moment and never ahead of time.

document.addEventListener("click", async (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const link = target?.closest("a.copy-link");
  const button = target?.closest("button.copy-text");
  if (!link && !button) return;
  event.preventDefault();

  const card = (link ?? button).closest("article.provision");
  const text = link
    ? new URL(link.getAttribute("href"), location.origin).href
    : card?.querySelector("template.copy-text-content")?.content.textContent ?? "";
  const control = link ?? button;
  const label = control.textContent;
  control.textContent = (await copy(text)) ? "Copied" : "Could not copy";
  setTimeout(() => (control.textContent = label), 1500);
});

/** Puts text on the clipboard; a browser that refuses the clipboard interface gets the older copy command. */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }
}

document.addEventListener(
  "toggle",
  (event) => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement) || !details.open || !details.classList.contains("official-page")) return;
    for (const image of details.querySelectorAll("img[data-src]")) loadPage(image);
  },
  true,
);

/**
 * Loads one official page. A page that loads keeps its image. A page that
 * fails shows the tool's reason beside it, such as a PDF changed since the
 * start, and keeps its data-src, so closing and opening it again tries again.
 */
function loadPage(image) {
  if (image.dataset.state === "loading") return;
  const url = image.dataset.src;
  image.dataset.state = "loading";
  const earlier = image.nextElementSibling;
  if (earlier?.classList.contains("page-problem")) earlier.remove();

  image.onload = () => {
    image.dataset.state = "loaded";
    image.removeAttribute("data-src");
  };
  image.onerror = async () => {
    image.dataset.state = "failed";
    image.removeAttribute("src");
    let reason = "The page could not be shown.";
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) reason = (await response.text()).trim() || reason;
    } catch {
      reason = "The page could not be shown: the tool did not answer.";
    }
    const problem = document.createElement("p");
    problem.className = "page-problem";
    problem.textContent = `${reason} Close this page and open it again to try again.`;
    image.after(problem);
  };
  image.removeAttribute("src");
  image.src = url;
}
