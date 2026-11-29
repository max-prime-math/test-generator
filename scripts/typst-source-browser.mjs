// Read the displayed source, excluding CodeMirror's empty-field hint.
export function sourceText(editor) {
  return [...editor.querySelectorAll('.cm-line')].map(line =>
    [...line.childNodes].filter(node => !node.classList?.contains('cm-placeholder')).map(node => node.textContent).join('')
  ).join('\n');
}

export async function waitForSource(page, selector, text, comparison = 'equals') {
  await page.waitForFunction(`((selector, text, comparison) => {
    const editor = document.querySelector(selector);
    if (!editor) return false;
    const value = (${sourceText})(editor);
    if (comparison === 'includes') return value.includes(text);
    if (comparison === 'endsWith') return value.endsWith(text);
    return value === text;
  })(${JSON.stringify(selector)}, ${JSON.stringify(text)}, ${JSON.stringify(comparison)})`);
}

export async function replaceSource(page, selector, text) {
  await page.waitForSelector(selector, { visible: true });
  await page.focus(selector);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.$eval(selector, (editor, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, text);
  await waitForSource(page, selector, text);
}
