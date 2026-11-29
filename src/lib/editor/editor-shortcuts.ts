export const editorShortcuts = [
  { keys: 'Ctrl/Cmd + S', action: 'Save to the current bank or test' },
  { keys: 'Ctrl/Cmd + Enter', action: 'Save and start a new bank question' },
  { keys: 'Ctrl/Cmd + F', action: 'Find in the current source field' },
  { keys: 'Ctrl/Cmd + /', action: 'Toggle a Typst line comment in the current field' },
  { keys: 'Ctrl/Cmd + Z', action: 'Undo the last source edit' },
  { keys: 'Ctrl/Cmd + Shift + Z', action: 'Redo the last source edit' },
];

export const vimShortcuts = [
  { keys: 'i / Esc', action: 'Enter Insert mode / return to Normal mode' },
  { keys: 'h j k l', action: 'Move left, down, up, or right in Normal mode' },
  { keys: 'v', action: 'Start a selection in Visual mode' },
  { keys: 'dd / yy / p', action: 'Delete a line / copy a line / paste' },
  { keys: '/, n', action: 'Search the current field / go to the next match' },
  { keys: 'u / Ctrl + R', action: 'Undo / redo in Normal mode' },
];

export function editorSaveKey(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && !event.isComposing
    && (event.key.toLowerCase() === 's' || event.key === 'Enter');
}
