const PREVIEW_LINK_PREFIX = 'https://testgen.invalid/build-preview/';

export function previewQuestionHref(id: string, scope: 'question' | 'solution', label: string): string {
  return `${PREVIEW_LINK_PREFIX}${scope}/${encodeURIComponent(id)}/${encodeURIComponent(label)}`;
}

/**
 * Typst puts a transparent link rectangle on every rendered fragment, including
 * fragments laid out on later columns and pages. Convert our links to local hit
 * regions before inserting the SVG, leaving authored links alone.
 */
export function previewQuestionRegions(svg: string): string {
  const seen = new Set<string>();
  return svg.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/g, (whole, attrs: string, region: string) => {
    const href = attrs.match(/(?:^|\s)(?:xlink:)?href="([^"]+)"/)?.[1];
    if (!href?.startsWith(PREVIEW_LINK_PREFIX)) return whole;
    const match = href.slice(PREVIEW_LINK_PREFIX.length).match(/^(question|solution)\/([\w.!~*'()%-]+)\/([\w.-]+)$/);
    if (!match) return '';
    const [, scope, id, label] = match;
    try { decodeURIComponent(id); } catch { return ''; }
    const key = `${scope}/${id}`;
    const first = !seen.has(key);
    seen.add(key);
    const accessibility = first
      ? `role="button" tabindex="0" aria-label="Show question ${label} in Selected${scope === 'solution' ? ' from the answer key' : ''}"`
      : 'aria-hidden="true"';
    return `<g data-preview-id="${id}" data-preview-scope="${scope}" ${accessibility}>${region}</g>`;
  });
}
