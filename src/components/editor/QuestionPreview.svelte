<script lang="ts">
  import { untrack } from 'svelte';
  import { imageStore } from '../../lib/image-store.svelte';
  import { bankWorkspaces } from '../../lib/bank-workspaces.svelte';
  import { compileSvg, cancelPreview, findDelimiterIssues, previewConsumer } from '../../lib/typst/compiler';
  import { scanImageRefs } from '../../lib/typst/image-shadow';
  import { perf } from '../../lib/perf-diagnostics';
  import { autoImports } from '../../lib/typst/auto-imports';
  import { formatBody, formatParts, questionPartsPointTotal } from '../../lib/question-format';
  import { narratives } from '../../lib/narratives.svelte';
  import { getThemeColors } from '../../lib/theme-colors';
  import type { EditorDraft } from '../../lib/editor/editor-model';
  import { repairFrozenImageReferences } from '../../lib/frozen-image-references';
  import DisplayModeButton from '../DisplayModeButton.svelte';
  type PreviewMode = 'student' | 'key';
  type SourceField = 'question' | 'solution';
  let { draft, active = true, narrativeOnly = false, ondisplay, onsource }: {
    draft?: EditorDraft;
    active?: boolean;
    narrativeOnly?: boolean;
    ondisplay?: () => void;
    onsource?: (field: SourceField, line?: number, column?: number) => void;
  } = $props();
  let mode = $state<PreviewMode>('student');
  let lastGood = $state<Partial<Record<PreviewMode, { draftId: string; svg: string }>>>({});
  let svg = $derived(lastGood[mode]?.draftId === draft?.id ? lastGood[mode]?.svg : undefined);
  const consumer = previewConsumer('editor');
  $effect(() => () => cancelPreview(consumer));
  let error = $state('');
  let busy = $state(false);
  let points = $derived(draft?.fields.parts?.pointsMode === 'parts' && !draft.mcq
    ? questionPartsPointTotal(draft.fields.parts) : draft?.fields.points);
  let location = $derived.by(() => {
    if (!draft || !/unclosed delimiter|unexpected closing delimiter/i.test(error)) return;
    const candidates = [];
    if (!draft.fields.parts || draft.mcq) candidates.push({ field: 'question' as const, text: draft.fields.body });
    if (mode === 'key') candidates.push({ field: 'solution' as const, text: draft.fields.solution });
    const matches = candidates.flatMap(({ field, text }) => {
      const match = findDelimiterIssues(text)?.match(/^Line (\d+), col (\d+):/);
      return match ? [{ field, line: Number(match[1]), column: Number(match[2]) }] : [];
    });
    return matches.length === 1 ? matches[0] : undefined;
  });
  let theme = $state(document.documentElement.getAttribute('data-theme') ?? 'auto');
  let dark = $state(window.matchMedia('(prefers-color-scheme: dark)').matches);
  $effect(() => {
    const observer = new MutationObserver(() => theme = document.documentElement.getAttribute('data-theme') ?? 'auto');
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => dark = media.matches;
    media.addEventListener('change', update);
    return () => { observer.disconnect(); media.removeEventListener('change', update); };
  });
  let source = $derived.by(() => {
    if (!draft) return '';
    const f = repairFrozenImageReferences(draft.fields);
    const colors = getThemeColors(theme, dark);
    const narrative = narratives.getById(f.narrativeId ?? '')?.body ?? f.narrative ?? '';
    const questionBody = draft.mcq
      ? formatBody(f.body, f.choices ?? {})
      : f.parts ? formatParts(f.parts, !narrative) : f.body;
    let content = `${narrative}\n\n${questionBody}`;
    if (f.graphTypst && !(/Recovered graph/i.test(f.graphTypst) && /Recovered graph/i.test(content))) content += `\n\n${f.graphTypst}`;
    if (mode === 'key' && !narrativeOnly) {
      if (draft.mcq && f.answer) content += `\n\n*Correct choice:* ${f.answer}`;
      if (f.solution.trim()) content += `\n\n*Solution:*\n${f.solution}`;
    }
    if (!content.trim()) return '';
    return `${autoImports(content)}#set page(width: 13cm, height: auto, margin: .75cm, fill: rgb("${colors.bgTypst}"))\n#set text(font: "New Computer Modern", size: 14pt, fill: rgb("${colors.textTypst}"))\n${content}`;
  });
  $effect(() => {
    if (!active || !draft) return;
    const src = source;
    const renderingMode = mode;
    if (!src) {
      delete lastGood[renderingMode];
      error = '';
      busy = false;
      return;
    }
    // Re-render only when an image this preview uses changes.
    imageStore.revisionOf(scanImageRefs(src));
    const draftId = draft.id;
    // Existing questions opened from another bank keep using their source pictures.
    // A new question headed to another bank still uses pictures just added to the active store.
    const imageBankId = draft.sourceBankId;
    let cancelled = false;
    busy = true;
    // A newly selected draft renders promptly; typing within a draft is debounced.
    const delay = untrack(() => lastGood[renderingMode]?.draftId === draftId) ? 400 : 60;
    const timer = setTimeout(async () => {
      const done = perf.start('Editor preview: request to render');
      try {
        const images = imageBankId ? await bankWorkspaces.readDormantImages(imageBankId, scanImageRefs(src)) : [];
        if (cancelled) return;
        const result = await compileSvg(src, { consumer, images });
        if (cancelled || result.cancelled) return;
        done();
        error = result.error ?? '';
        if (result.svg) { lastGood[renderingMode] = { draftId, svg: result.svg }; error = ''; }
      } catch (e) { if (!cancelled) error = String(e); }
      finally { if (!cancelled) busy = false; }
    }, delay);
    return () => { cancelled = true; clearTimeout(timer); };
  });
</script>
<div class="preview">
  <header class="editor-pane-heading">
    <h2>Preview</h2>
    {#if draft}
    <div class="preview-controls">
      {#if ondisplay}<DisplayModeButton onopen={ondisplay} label="Open this question in the display window" />{/if}
      {#if !narrativeOnly}
        <div class="preview-modes" role="group" aria-label="Preview audience">
          <button type="button" aria-pressed={mode === 'student'} onclick={() => mode = 'student'}>Student</button>
          <button type="button" aria-pressed={mode === 'key'} onclick={() => mode = 'key'}>Answer key</button>
        </div>
      {/if}
    </div>
    {/if}
  </header>
  <div class="preview-content">
    {#if draft && source}
      <p class="status" role="status">{busy ? (svg ? 'Updating preview…' : 'Rendering preview…') : error ? 'Preview needs attention · draft is kept' : svg ? 'Preview up to date' : 'Preparing preview…'}</p>
      {#if error && !busy}
        <pre role="alert">{error}</pre>
        {#if onsource && location}
          <button class="jump" type="button" onclick={() => onsource?.(location.field, location.line, location.column)}>
            Go to {location.field} line {location.line}
          </button>
        {/if}
        {#if svg}<p class="status">Showing the last successful preview.</p>{/if}
      {/if}
      {#if svg}
        <div class="paper" class:stale={busy || !!error} aria-busy={busy}>
          {#if !narrativeOnly && points != null}<p class="points">{points} {points === 1 ? 'point' : 'points'}</p>{/if}
          <div class="svg">{@html svg}</div>
        </div>
      {/if}
    {:else}
      <p class="preview-empty" role="status">{draft ? (narrativeOnly ? 'Write your narrative to see it here.' : 'Write your question to see it here.') : 'Open or create a question to see it here.'}</p>
    {/if}
  </div>
</div>
<style>
  .preview-content { padding: .85rem 1rem; }
  .preview-controls { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem; }
  .preview-modes { display: flex; flex-wrap: wrap; gap: .25rem; }
  .preview-modes button, .jump { font-size: 12px; }
  .preview-modes button[aria-pressed="true"] { color: var(--primary); border-color: var(--primary); font-weight: 650; }
  .status { color: var(--text-2); font-size: 12px; margin: 0 0 .75rem; }
  .preview-empty { margin: 0; padding: 1rem; border: 1px solid var(--border); border-radius: 8px; color: var(--text-2); font-size: 13px; line-height: 1.5; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--danger); font-size: 12px; }
  .jump { margin-bottom: .65rem; }
  .paper { border: 1px solid var(--border); border-radius: 5px; overflow: hidden; background: var(--bg); }
  .points { margin: .65rem .8rem 0; text-align: right; color: var(--text-2); font-size: 12px; }
  .svg :global(svg) { display: block; width: 100%; height: auto; }
  .stale .svg { opacity: .72; }
</style>
