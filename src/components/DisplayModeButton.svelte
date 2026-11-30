<script lang="ts">
  import QuestionActionButton from './QuestionActionButton.svelte';

  let { onopen, label = 'Open question in display window', compact = false, outlined = false, disabled = false }: {
    onopen: () => void;
    label?: string;
    compact?: boolean;
    outlined?: boolean;
    disabled?: boolean;
  } = $props();
</script>

<QuestionActionButton icon="display" {label} {compact} {outlined} {disabled}
  onclick={(event) => { event.stopPropagation(); onopen(); }} />
