<script lang="ts">
  import { partLabel, questionPointValue } from '../lib/question-format';
  import type { Question, QuestionParts } from '../lib/types';

  let { question, label, disabled = false, oncommit }: {
    question: Question;
    label: string | number;
    disabled?: boolean;
    oncommit: (points: number, path?: number[]) => boolean;
  } = $props();

  type PartRow = { path: number[]; label: string; points: number };
  let total = $derived(questionPointValue(question));
  let scoredParts = $derived(question.parts?.pointsMode === 'parts' ? partRows(question.parts) : null);
  let error = $state('');

  function partRows(parts: QuestionParts, parentPath: number[] = [], parentLabel = ''): PartRow[] {
    const rows: PartRow[] = [];
    let visibleIndex = 0;
    for (const [index, part] of parts.items.entries()) {
      if (part.hidden) continue;
      const path = [...parentPath, index];
      const markers = `${parentLabel}(${partLabel(visibleIndex++, path.length)})`;
      if (parts.pointsMode === 'parts' || part.points !== undefined) {
        rows.push({ path, label: markers, points: Number.isFinite(part.points) ? Math.max(0, part.points!) : 0 });
      }
      if (part.parts) rows.push(...partRows(part.parts, path, markers));
    }
    return rows;
  }

  function commit(input: HTMLInputElement, path?: number[]) {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value) || value < 0) {
      error = 'Enter a point value of zero or more.';
      return;
    }
    error = oncommit(value, path) ? '' : 'Could not update the points. Try again.';
  }

  function handleKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }, points: number, path?: number[]) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit(event.currentTarget, path);
    } else if (event.key === 'Escape' && event.currentTarget.valueAsNumber !== points) {
      event.stopPropagation();
      event.currentTarget.value = String(points);
      error = '';
    }
  }
</script>

{#snippet pointInput(points: number, name: string, path?: number[])}
  <input type="number" min="0" step="0.5" value={points} aria-label={name} {disabled}
    oninput={() => error = ''}
    onchange={event => commit(event.currentTarget, path)}
    onkeydown={event => handleKey(event, points, path)} />
{/snippet}

{#if scoredParts}
  <details>
    <summary aria-label="Part points for question {label}, {total} total">Part points <span>{total} total</span></summary>
    <div class="part-points">
      {#each scoredParts as part (part.path.join('.'))}
        <label>
          Part {part.label}
          {@render pointInput(part.points, `Points for question ${label} part ${part.label}`, part.path)}
        </label>
      {:else}
        <p>No visible scored parts.</p>
      {/each}
    </div>
  </details>
{:else}
  <label class="question-points">
    Points
    {@render pointInput(total, `Points for question ${label}`)}
  </label>
{/if}
{#if error}<p class="points-error" role="alert">{error}</p>{/if}

<style>
  label, summary { color: var(--text-2); font-size: 12px; font-weight: 500; margin: 0; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .question-points { display: grid; gap: 0.2rem; }
  summary { cursor: pointer; padding-block: 0.3rem; }
  summary span { margin-inline-start: 0.35rem; font-variant-numeric: tabular-nums; }
  input {
    width: 4rem;
    min-width: 0;
    height: 27px;
    padding: 0.2rem 0.35rem;
    font-family: inherit;
    background: var(--bg);
    font-variant-numeric: tabular-nums;
  }
  .question-points input { width: 3.1rem; }
  .part-points { display: grid; gap: 0.35rem; margin-top: 0.35rem; }
  .part-points p, .points-error { margin: 0; font-size: 12px; }
  .points-error { color: var(--danger); }
</style>
