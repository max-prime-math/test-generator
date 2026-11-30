<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';

  let { icon, label, compact = false, outlined = false, ...button }: HTMLButtonAttributes & {
    icon: 'display' | 'edit' | 'remove';
    label: string;
    compact?: boolean;
    outlined?: boolean;
  } = $props();
</script>

<button {...button} type="button" class="question-action" class:compact class:outlined title={label} aria-label={label}>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if icon === 'display'}
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4M8 8H6v2M16 8h2v2M8 14H6v-2M16 14h2v-2" />
    {:else if icon === 'edit'}
      <path d="m16 4 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z" />
    {:else}
      <path d="m6 6 12 12M18 6 6 18" />
    {/if}
  </svg>
</button>

<style>
  .question-action {
    width: 32px;
    height: 32px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 auto;
    background: transparent;
    color: var(--text-2);
    border: 1px solid var(--border);
    border-radius: 6px;
  }
  .question-action:hover:not(:disabled) { color: var(--text); background: var(--bg-2); }
  .question-action:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .question-action.compact { width: 27px; height: 27px; }
  .question-action.compact:not(.outlined) { border-color: transparent; }
  svg { width: 18px; height: 18px; }
</style>
