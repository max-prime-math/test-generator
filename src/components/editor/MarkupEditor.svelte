<script lang="ts">
  import MathGraphModal from '../media/MathGraphModal.svelte';
  import PictureStrip from '../media/PictureStrip.svelte';
  import { imageMarkup } from '../../lib/editor/image-references';
  import InsertImageModal from '../InsertImageModal.svelte';
  import TypstSource from './TypstSource.svelte';
  let { value = $bindable(''), label, rows = 7, context = label, imageBankId, focusOnMount = label === 'Question' || label === 'Narrative' }: {
    value?: string; label: string; rows?: number; context?: string; imageBankId?: string; focusOnMount?: boolean;
  } = $props();
  let source: TypstSource;
  let graphOpen = $state(false);
  let imageOpen = $state(false);
  function insert(markup: string) {
    graphOpen = imageOpen = false;
    queueMicrotask(() => source.insert(`\n\n${markup}\n\n`));
  }
  export function focusAt(line?: number, column?: number) {
    source.focusAt(line, column);
  }
</script>
<div class="markup">
  <div class="heading"><strong>{label}</strong><div><button onclick={() => graphOpen = true}>▦ Add graph</button> <button onclick={() => imageOpen = true}>▣ Add picture</button></div></div>
  <TypstSource bind:this={source} bind:value {rows} {label} {imageBankId} autofocusSource={focusOnMount} placeholder="Write {label.toLowerCase()} in Typst. Use $...$ for math." />
  <PictureStrip bind:value {context} {imageBankId} />
</div>
{#if graphOpen}<MathGraphModal {context} oninsert={name => insert(imageMarkup(name))} onclose={() => graphOpen = false} />{/if}
{#if imageOpen}<InsertImageModal oninsert={insert} onclose={() => imageOpen = false} />{/if}
<style>
  .markup { display: grid; gap: .5rem; }
  .heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: .5rem; }
  .heading button { font-size: 12px; }
</style>
