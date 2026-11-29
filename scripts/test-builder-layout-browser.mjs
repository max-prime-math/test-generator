import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 950 });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('tg-tutorial-done-v1', '1');
    localStorage.setItem('math-test-bank-v2', JSON.stringify(Array.from({ length: 40 }, (_, i) => ({
      id: `q${i}`, body: `Alpha question ${i}`, points: 2, tags: [], createdAt: 1,
    }))));
  });
  await page.goto(`${server.resolvedUrls.local[0]}#/build`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.picker-panel');
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const drag = async (selector, dx, dy) => {
    const box = await (await page.$(selector)).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
    await settle();
  };
  const button = async name => {
    const target = await page.evaluateHandle(text => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === text || el.getAttribute('aria-label') === text), name);
    await target.asElement().click();
    await target.dispose();
    await settle();
    await page.evaluate(() => Promise.all(document.querySelector('.build-tab').getAnimations({ subtree: true }).filter(a => a.animationName?.endsWith('picker-pop')).map(a => a.finished)));
  };
  const activeTab = () => page.$eval('.picker-tabs [aria-selected="true"]', el => el.id);
  const scroll = selector => page.$eval(selector, el => el.scrollTop);
  const setScroll = async (selector, top) => {
    await page.$eval(selector, (el, value) => { el.scrollTop = value; }, top);
    await settle();
  };
  assert.equal(await activeTab(), 'picker-tab-browse');
  const pickerRowsHaveRoom = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.picker-item')];
    for (const row of rows) {
      const source = document.createElement('small');
      source.textContent = 'Sample question bank';
      source.style.display = 'block';
      row.querySelector('.picker-info').append(source);
    }
    const bounds = rows.map(row => row.getBoundingClientRect());
    return {
      flexShrink: getComputedStyle(rows[0]).flexShrink,
      rowHeight: bounds[0].height,
      separated: bounds.slice(1).every((box, index) => box.top >= bounds[index].bottom),
    };
  });
  assert.equal(pickerRowsHaveRoom.flexShrink, '0', 'picker rows do not shrink inside the scroll pane');
  assert.ok(pickerRowsHaveRoom.rowHeight > 32, 'picker rows grow to fit title and source metadata');
  assert.ok(pickerRowsHaveRoom.separated, 'picker row content does not overlap neighboring questions');
  await button('Selected (0)');
  assert.equal(await page.$eval('.selected-section', el => el.hidden), false);
  assert.match(await page.$eval('.selected-section', el => el.textContent), /No questions selected yet/);
  await button('Browse questions');
  await page.type('.picker-search', 'Alpha');
  await page.waitForSelector('button[title="Add all matching questions across pages to the test"]:enabled');
  await button('All');
  assert.equal(await activeTab(), 'picker-tab-browse', 'adding questions keeps Browse active');
  assert.match(await page.$eval('.picker-summary', el => el.textContent), /40 questions · 80 points/);
  await setScroll('.picker-list', 250);
  const browseScroll = await scroll('.picker-list');
  assert.ok(browseScroll > 0);
  await button('Selected (40)');
  const firstCard = '[data-selected-id="q0"]';
  const compactCard = await page.$eval(firstCard, card => {
    const points = card.querySelector('.sel-points-control input');
    const space = card.querySelector('.space-value');
    return {
      height: card.clientHeight,
      rowDifference: Math.abs(points.getBoundingClientRect().top - space.getBoundingClientRect().top),
      moreInside: Boolean(card.querySelector('.sel-layout .sel-more')),
    };
  });
  assert.ok(compactCard.rowDifference < 2, 'Points and Answer space share a row in the sidebar');
  assert.equal(compactCard.moreInside, true);
  await page.click('::-p-aria(Show options)');
  assert.equal(await page.$eval(`${firstCard} .sel-layout`, layout => getComputedStyle(layout).display), 'none');
  assert.ok(await page.$$eval('.selected-list .sel-layout', layouts => layouts.every(layout => layout.hidden)));
  assert.ok(await page.$eval(firstCard, card => card.clientHeight) < compactCard.height);
  await page.click('::-p-aria(Show options)');
  assert.ok(await page.$$eval('.selected-list .sel-layout', layouts => layouts.every(layout => !layout.hidden)));

  const typeDestination = async (label, value) => {
    const selector = `input[aria-label="Move question ${label} to number"]`;
    await page.waitForSelector(selector, { visible: true });
    await page.$eval(selector, field => { field.focus(); field.select(); });
    await page.keyboard.type(value);
    await page.keyboard.press('Enter');
  };
  await button('Move question 1 by number');
  await typeDestination('1', '41');
  assert.match(await page.$eval('.sel-number-error', error => error.textContent), /from 1 to 40/);
  await page.keyboard.press('Escape');
  assert.equal(await page.$('#picker-selected .sel-number-input'), null);
  await button('Move question 1 by number');
  await typeDestination('1', '5');
  await page.waitForSelector(`${firstCard} [aria-label="Move question 5 by number"]`);
  assert.equal(await page.$eval('.selected-list .sel-item:first-child', card => card.dataset.selectedId), 'q1');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Move question 5 by number');
  await button('Undo');
  await page.waitForSelector(`${firstCard} [aria-label="Move question 1 by number"]`);

  const previewRegion = (scope, id) => `[data-preview-scope="${scope}"][data-preview-id="${id}"]`;
  await page.waitForSelector(previewRegion('question', 'q30'));
  await page.$eval('.zoom-controls [title="Zoom in"]', zoom => { for (let i = 0; i < 30; i++) zoom.click(); });
  await page.waitForFunction(() => document.querySelector('.zoom-label').textContent.trim() === '300%');
  await page.click('[data-selected-id="q30"] .sel-body', { clickCount: 2 });
  await page.waitForSelector('[data-preview-located="q30"]');
  const highlight = await page.$eval('[data-preview-located="q30"]', (outline, selector) => {
    const style = getComputedStyle(outline);
    const mark = outline.getBoundingClientRect();
    const region = document.querySelector(selector).getBoundingClientRect();
    return {
      outsideZoom: outline.parentElement.matches('.svg-scroll'),
      focusInsidePreview: outline.parentElement.contains(document.activeElement),
      border: style.borderTopWidth,
      background: style.backgroundColor,
      error: Math.max(Math.abs(mark.left - region.left), Math.abs(mark.top - region.top)),
    };
  }, previewRegion('question', 'q30'));
  assert.ok(highlight.outsideZoom && highlight.error <= 1, 'unzoomed outline aligns with the zoomed question');
  assert.equal(highlight.focusInsidePreview, false, 'a pointer jump does not focus the zoomed preview');
  assert.equal(highlight.border, '1px');
  assert.equal(highlight.background, 'rgba(0, 0, 0, 0)');
  await page.waitForFunction(() => document.querySelector('.svg-scroll').scrollTop > 500);
  await button('Fit');
  await button('Browse');
  await page.click(`${previewRegion('question', 'q30')} > rect`, { clickCount: 2 });
  await page.waitForFunction(() => document.activeElement.closest('[data-selected-id]')?.dataset.selectedId === 'q30');
  assert.equal(await activeTab(), 'picker-tab-selected');

  const locatedCard = '[data-selected-id="q30"]';
  await page.click(`${locatedCard} .sel-more summary`);
  const showInPreview = `${locatedCard} ::-p-aria(Show in preview)`;
  await page.focus(showInPreview);
  await page.keyboard.press('Enter');
  await page.waitForFunction(selector => document.activeElement.matches(selector), {}, previewRegion('question', 'q30'));
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none',
    'the zoomed SVG does not draw a native focus ring');

  await setScroll('.selected-list', 200);
  const selectedScroll = await scroll('.selected-list');
  assert.ok(selectedScroll > 0);
  await button('Browse');
  assert.equal(await scroll('.picker-list'), browseScroll);
  assert.equal(await page.$eval('.picker-search', el => el.value), 'Alpha');
  await button('Selected (40)');
  assert.equal(await scroll('.selected-list'), selectedScroll);
  await page.focus('#picker-tab-selected');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await activeTab(), 'picker-tab-browse');
  await page.keyboard.press('End');
  assert.equal(await activeTab(), 'picker-tab-selected');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'picker-tab-selected');
  assert.equal(await page.$eval('.selector-section', el => getComputedStyle(el).display), 'none');
  const fillsPanel = await page.evaluate(() => {
    const panel = document.querySelector('.picker-panel').getBoundingClientRect();
    const selected = document.querySelector('.selected-section').getBoundingClientRect();
    return Math.abs(panel.bottom - selected.bottom) < 2 && selected.height > panel.height * 0.8;
  });
  assert.ok(fillsPanel, 'selected list uses the remaining panel height');
  await page.setViewport({ width: 1440, height: 650 });
  await settle();
  assert.equal(await activeTab(), 'picker-tab-selected');
  await page.setViewport({ width: 1440, height: 950 });
  const originalWidth = await page.$eval('.picker-panel', el => el.getBoundingClientRect().width);
  const firstVisibleSelection = () => page.$eval('.selected-list', list =>
    [...list.querySelectorAll('[data-selected-id]')].find(card => card.offsetTop + card.offsetHeight > list.scrollTop)?.dataset.selectedId);
  const originalFirstVisible = await firstVisibleSelection();
  await button('Expand selected questions');
  assert.equal(await activeTab(), 'picker-tab-selected');
  assert.equal(await firstVisibleSelection(), originalFirstVisible, 'expansion keeps the same question in view');
  assert.notEqual(await page.$eval('.build-tab .preview-panel', el => getComputedStyle(el).display), 'none');
  assert.equal(await page.$eval('.build-tab .preview-panel', el => getComputedStyle(el).filter), 'blur(5px)');
  assert.equal(await page.$eval('.build-tab .preview-panel', el => el.inert), true);
  assert.equal(await page.$eval('.settings-panel', el => getComputedStyle(el).display), 'none');
  assert.ok(await page.$eval('.picker-panel', el => el.getBoundingClientRect().width) > 1000);
  assert.equal(await page.$eval('.picker-panel', el => getComputedStyle(el).borderRadius), '14px');
  assert.ok(await page.$eval('.selected-list .sel-item', el => getComputedStyle(el).gridTemplateColumns.split(' ').length === 2), 'expanded selected cards place layout controls beside the stem');
  assert.ok(await page.$('.picker-heading .picker-expand'), 'expand control belongs to the picker header');
  await page.screenshot({ path: '/tmp/test-generator-selected-controls.png' });
  await button('Browse');
  assert.equal(await page.$eval('.picker-search', el => el.value), 'Alpha');
  await page.screenshot({ path: '/tmp/test-generator-expanded-picker.png' });
  await button('Return to preview');
  assert.equal(await page.$eval('.picker-panel', el => el.getBoundingClientRect().width), originalWidth);
  assert.notEqual(await page.$eval('.build-tab .preview-panel', el => getComputedStyle(el).display), 'none');
  assert.notEqual(await page.$eval('.settings-panel', el => getComputedStyle(el).display), 'none');
  assert.equal(await page.$eval('.build-tab .preview-panel', el => el.inert), false);
  assert.equal(await page.$eval('.build-tab .preview-panel', el => getComputedStyle(el).filter), 'none');
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await button('Expand question picker');
  assert.equal(await page.$eval('.picker-panel', el => getComputedStyle(el).animationName), 'none');
  await page.focus('.picker-expand');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Expand question picker');
  await page.emulateMediaFeatures([]);
  await button('Selected (40)');
  await button('Hide questions');
  assert.equal(await page.$('.picker-panel'), null);
  await button('Show questions');
  assert.equal(await activeTab(), 'picker-tab-selected');
  for (const panel of ['settings', 'picker']) {
    await page.click(`.${panel}-divider`);
    assert.ok(await page.$(`.${panel}-panel`), 'clicking a divider does not hide the panel');
    await drag(`.${panel}-divider`, panel === 'picker' ? 600 : -600, 0);
    assert.ok(await page.$(`.${panel}-panel`), 'dragging to the minimum does not hide the panel');
  }
  await button('Hide settings');
  assert.equal(await page.$('.settings-panel'), null);
  await button('Show settings');
  assert.equal(await page.$eval('.settings-panel', el => el.getBoundingClientRect().width), 240);
  // Expansion also works from a hidden picker and on a narrow screen.
  await button('Hide settings');
  await button('Hide questions');
  await page.setViewport({ width: 390, height: 844 });
  await button('Show questions');
  assert.equal(await page.$eval('.picker-panel', el => getComputedStyle(el).display), 'flex');
  assert.equal(await page.$eval('.picker-panel', el => getComputedStyle(el).borderRadius), '0px');
  assert.ok(await page.$eval('.picker-panel', el => el.getBoundingClientRect().width) <= 390);
  await button('Return to preview');
  assert.equal(await page.$('.picker-panel'), null);
  await page.setViewport({ width: 1440, height: 950 });
  assert.equal(await page.$('.settings-panel'), null, 'return preserves hidden settings');
  await button('Show questions');
  await page.evaluate(async () => {
    const { testEditor } = await import('/src/lib/test-editor.svelte.ts');
    const question = (id, fields = {}) => ({ id, body: 'Factor the expression.', points: 1, tags: [], createdAt: 1, ...fields });
    const taskGroup = { id: 'move-together', instructions: 'Factor both expressions.', columns: 2 };
    const questions = [
      question('group-a', { taskGroup }), question('group-b', { taskGroup }),
      question('written', { solution: 'Check the factors by expanding the product.' }),
      question('choice', { choices: { A: '$1$', B: '$2$' }, answer: 'A' }),
    ];
    Object.assign(testEditor.config, {
      selectedIds: [], ownQuestions: [], startNumber: 7, mcqFirst: true, pageColumns: 2, answerKeyColumns: 2, showAnswerKey: true,
      customNarratives: [{ id: 'anchored', body: 'Check your factors.', afterQuestionId: 'group-b' }],
    });
    testEditor.addQuestions(questions.map(q => q.id), questions);
  });
  await button('Move question 8a by number');
  await typeDestination('8a', '7');
  assert.match(await page.$eval('.sel-number-error', error => error.textContent), /MCQs first/);
  await typeDestination('8a', '9');
  await page.waitForSelector('[data-selected-id="group-a"] [aria-label="Move question 9a by number"]');
  assert.deepEqual(await page.$$eval('.selected-list [data-selected-id]', cards => cards.map(card => card.dataset.selectedId)),
    ['choice', 'written', 'group-a', 'group-b', 'anchored'], 'lettered questions move as a group and keep the anchored narrative');
  await page.waitForSelector(previewRegion('solution', 'written'));
  await page.click(`${previewRegion('solution', 'written')} > rect`, { clickCount: 2 });
  await page.waitForFunction(() => document.activeElement.closest('[data-selected-id]')?.dataset.selectedId === 'written');
  await page.$eval(`${previewRegion('solution', 'choice')}[role="button"]`, region => region.focus());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.closest('[data-selected-id]')?.dataset.selectedId === 'choice');
  assert.equal(await page.$('.svg-page a[xlink\\:href^="https://testgen.invalid/"]'), null, 'preview navigation adds no external links');
  console.log('Build layout interactions passed.');
} finally {
  await browser?.close();
  await server.close();
}
