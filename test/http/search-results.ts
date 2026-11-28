// Reads a Reader search page as the lawyer sees it, for the HTTP tests.

export interface Result {
  link: string;
  heading: string;
  /** The sentence as the lawyer sees it, with each marked match in brackets. */
  sentence: string;
}

/** Each search result on a page, read as the lawyer would see it. */
export function searchResults(page: string): Result[] {
  return [...page.matchAll(/<li class="result">([\s\S]*?)<\/li>/g)].map(([, inner]) => {
    const link = /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/.exec(inner);
    const sentence = /<p class="sentence">([\s\S]*?)<\/p>/.exec(inner)?.[1] ?? "";
    return {
      link: link?.[1] ?? "",
      heading: visibleText(link?.[2] ?? ""),
      sentence: visibleText(sentence.replace(/<mark>/g, "[").replace(/<\/mark>/g, "]")),
    };
  });
}

export function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
