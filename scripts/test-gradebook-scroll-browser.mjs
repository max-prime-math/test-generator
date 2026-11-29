import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1440, height: 950 });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('tg-tutorial-done-v1', '1');
    localStorage.setItem('tg-gradebook-experimental-enabled-v1', 'true');
    localStorage.setItem('tg-gradebook-v1', JSON.stringify({
      sections: [{ id: 'section', name: 'Long Overview' }],
      students: Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, firstName: 'Student', lastName: String(i).padStart(2, '0') })),
      enrollments: Array.from({ length: 60 }, (_, i) => ({ id: `e${i}`, sectionId: 'section', studentId: `s${i}` })),
      assessments: Array.from({ length: 30 }, (_, i) => ({ id: `a${i}`, sectionId: 'section', savedTestId: '', source: 'external', savedTestName: i % 2 ? `Assessment ${i}` : `Assessment ${i}: Applications of quadratic functions and equations`, administeredAt: i + 1, totalPoints: 10, testType: 'test' })),
    }));
  });
  await page.goto(`${server.resolvedUrls.local[0]}#/gradebook`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.score-grid tbody tr');
  const frames = () => page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); });
  const dimensions = () => page.$eval('.work-area', pane => {
    const grid = pane.querySelector('.score-grid-wrap');
    return { height: pane.scrollHeight, viewport: pane.clientHeight, top: pane.scrollTop, gridHeight: grid.clientHeight, rows: grid.querySelectorAll('tbody tr').length };
  });
  for (const width of [1440, 900]) {
    await page.setViewport({ width, height: 800 });
    await page.$eval('.work-area', pane => pane.scrollTo({ top: 0, behavior: 'instant' }));
    await frames();
    const before = await dimensions();
    assert.ok(before.height > before.viewport, 'fixture must exercise the main page scrollbar');
    assert.equal(before.rows, 60, 'all rows exist before scrolling');
    assert.ok(before.gridHeight > before.viewport, 'Overview expands to show the entire roster in the page');
    const horizontal = await page.$eval('.score-grid-wrap', wrap => {
      const pane = wrap.closest('.work-area');
      const bounds = wrap.getBoundingClientRect();
      const headers = [...wrap.querySelectorAll('thead th')];
      const title = headers[2].querySelector('.assessment-column-title');
      const titleStyles = getComputedStyle(title);
      return {
        paneWidth: pane.clientWidth, paneContentWidth: pane.scrollWidth,
        gridWidth: wrap.clientWidth, gridContentWidth: wrap.scrollWidth,
        gridHeight: wrap.clientHeight, gridContentHeight: wrap.scrollHeight,
        widths: [...new Set(headers.map(th => th.getBoundingClientRect().width))],
        titleClipped: title.scrollWidth > title.clientWidth && titleStyles.textOverflow === 'ellipsis',
        outsideTable: !document.elementFromPoint(bounds.right + 3, headers[0].getBoundingClientRect().top + 10)?.closest('.score-grid'),
      };
    });
    assert.equal(horizontal.widths.length, 1, 'every column shares the same width');
    assert.ok(horizontal.titleClipped && horizontal.outsideTable, JSON.stringify(horizontal));
    assert.ok(horizontal.gridContentWidth > horizontal.gridWidth, 'fixture overflows horizontally');
    assert.equal(horizontal.paneContentWidth, horizontal.paneWidth, 'middle pane has no horizontal overflow');
    assert.equal(horizontal.gridContentHeight, horizontal.gridHeight, 'Overview has no inner vertical scroll range');
    const toolbarLeft = () => page.$eval('.score-section > .panel-header', header => header.getBoundingClientRect().left);
    const beforeWheel = await toolbarLeft();
    const hoverPoint = await page.$eval('.score-grid thead th:nth-child(3)', header => {
      const bounds = header.getBoundingClientRect();
      return { x: bounds.left + 12, y: bounds.top + 10 };
    });
    await page.mouse.move(hoverPoint.x, hoverPoint.y);
    await page.mouse.wheel({ deltaX: 640 });
    await page.waitForFunction(() => document.querySelector('.score-grid-wrap').scrollLeft > 0);
    assert.equal(await toolbarLeft(), beforeWheel, 'horizontal wheel input leaves the toolbar in place');
    await page.$eval('.score-grid-wrap', wrap => wrap.scrollLeft = 0);
    await frames();
    if (width === 1440) {
      const expansion = '.overview-title-expansion';
      const first = '.score-grid thead th:nth-child(3) button';
      const second = '.score-grid thead th:nth-child(4) button';
      const hoverCell = async selector => {
        const point = await page.$eval(selector, el => {
          const bounds = el.getBoundingClientRect();
          return { x: bounds.left + 12, y: bounds.top + 10 };
        });
        await page.mouse.move(point.x, point.y);
      };
      await page.mouse.move(0, 0);
      const rowColors = index => page.$$eval(`.score-grid tbody tr:nth-child(${index}) > *`, cells =>
        cells.slice(0, 4).map(cell => getComputedStyle(cell).backgroundColor));
      const [odd, even, nextOdd, header] = await Promise.all([
        rowColors(3), rowColors(4), rowColors(5),
        page.$eval('.score-grid thead th', cell => getComputedStyle(cell).backgroundColor),
      ]);
      assert.deepEqual(odd, nextOdd);
      assert.ok(even.every((color, index) => color !== odd[index] && color !== header), 'striping includes the frozen cells and differs from the header');
      await hoverCell(first);
      await page.waitForSelector(expansion, { visible: true });
      assert.equal(await page.$eval(expansion, el => el.textContent), 'Assessment 0: Applications of quadratic functions and equations');
      const expandedHeading = await page.$eval(expansion, el => {
        const heading = document.querySelector('.score-grid th.title-highlighted').getBoundingClientRect();
        const bounds = el.getBoundingClientRect();
        return {
          alignsWithHeading: bounds.left === heading.left && bounds.height === heading.height,
          growsToFit: bounds.width > heading.width && el.scrollWidth <= el.clientWidth,
          square: getComputedStyle(el).borderRadius === '0px',
        };
      });
      assert.deepEqual(expandedHeading, { alignsWithHeading: true, growsToFit: true, square: true });
      await hoverCell(second);
      await page.waitForSelector('.score-grid th:nth-child(4).title-highlighted');
      assert.equal(await page.$(expansion), null, 'the short heading is highlighted in place');
      await hoverCell('.score-grid tbody tr:nth-child(4) td:nth-child(3)');
      await page.waitForFunction(selector => document.querySelector(selector)?.textContent.startsWith('Assessment 0:'), {}, expansion);
      const hoveredRow = await rowColors(4);
      assert.notEqual(hoveredRow[0], even[0], 'hovering a score highlights the student name');
      assert.equal(hoveredRow[0], hoveredRow[1], 'the name and total are highlighted together');
      assert.notEqual(hoveredRow[3], even[3], 'the row gets a lighter highlight');
      assert.notEqual(hoveredRow[3], hoveredRow[0], 'the name and total remain more prominent');
      const highlightedColumn = await rowColors(5);
      assert.notEqual(highlightedColumn[2], nextOdd[2], 'other rows highlight the hovered assessment column');
      assert.equal(highlightedColumn[3], nextOdd[3], 'cells outside the hovered row and column keep their stripe');
      assert.notEqual(await page.$eval('.score-grid tfoot td:nth-child(3)', cell => getComputedStyle(cell).backgroundColor),
        await page.$eval('.score-grid tfoot td:nth-child(4)', cell => getComputedStyle(cell).backgroundColor), 'the column highlight reaches the summary');
      const headingTop = await page.$eval(first, button => button.closest('th').getBoundingClientRect().top);
      const titleTop = () => page.$eval(expansion, title => title.getBoundingClientRect().top);
      assert.equal(await titleTop(), headingTop, 'hovering a score cell reveals the title in the heading row');
      await hoverCell('.score-grid tbody tr:nth-child(7) td:nth-child(3)');
      assert.equal(await titleTop(), headingTop, 'moving down the column keeps the reveal in the same place');
      const previousRow = await rowColors(4);
      assert.equal(previousRow[2], hoveredRow[3], 'the column highlight stays in place when moving between rows');
      assert.equal(previousRow[3], even[3], 'moving to another student restores the adjacent stripe');
      await hoverCell('.score-grid tbody tr:nth-child(4) td:nth-child(4)');
      await page.waitForSelector('.score-grid th:nth-child(4).title-highlighted');
      assert.equal(await page.$(expansion), null, 'hovering below a short heading highlights its cell');
      assert.notEqual(await page.$eval(second, button => getComputedStyle(button.closest('th')).backgroundColor),
        await page.$eval(first, button => getComputedStyle(button.closest('th')).backgroundColor));
      await hoverCell('.score-grid tbody tr:nth-child(4) td:nth-child(2)');
      await page.waitForSelector('.score-grid th.title-highlighted', { hidden: true });
      await page.focus('.score-grid thead th:nth-child(2) button');
      await page.keyboard.press('Tab');
      assert.equal(await page.$eval(`${expansion}.keyboard-focus`, el => el.textContent), 'Assessment 0: Applications of quadratic functions and equations');
      await page.keyboard.press('Escape');
      await page.waitForSelector(expansion, { hidden: true });
      await page.$eval(first, el => el.blur());
      await page.mouse.move(0, 0);
      assert.deepEqual(await rowColors(4), even, 'moving out of the grid clears both highlights');
      await page.focus('.score-grid tbody tr:nth-child(4) td:nth-child(3) button');
      assert.notEqual((await rowColors(5))[2], nextOdd[2], 'keyboard focus highlights the corresponding column');
      await page.$eval('.score-grid tbody tr:nth-child(4) td:nth-child(3) button', el => el.blur());
    }
    await page.$eval('.work-area', pane => pane.scrollTo({ top: pane.scrollHeight, behavior: 'instant' }));
    await frames();
    const after = await dimensions();
    assert.equal(after.height, before.height, `Scrolling must not grow the page: ${JSON.stringify({ width, before, after })}`);
    assert.equal(after.gridHeight, before.gridHeight, 'scrolling does not resize the roster');
    assert.ok(Math.abs(after.top + after.viewport - after.height) <= 1, 'the main scrollbar reaches the real bottom in one move');
    // A wheel over the main pane also reaches a stable bottom without creating more content.
    await page.$eval('.work-area', pane => pane.scrollTo({ top: 0, behavior: 'instant' }));
    const target = await page.$eval('.work-area', pane => { const r = pane.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 100 }; });
    await page.mouse.move(target.x, target.y);
    await page.mouse.wheel({ deltaY: 10000 });
    await page.waitForFunction(() => { const pane = document.querySelector('.work-area'); return Math.abs(pane.scrollTop + pane.clientHeight - pane.scrollHeight) <= 1; });
    await frames();
    assert.equal((await dimensions()).height, before.height);
    await page.$eval('.score-grid-wrap', wrap => {
      const pane = wrap.closest('.work-area');
      pane.scrollTo({ top: pane.scrollHeight, left: 1000, behavior: 'instant' });
      wrap.scrollLeft = 1000;
    });
    await frames();
    const grid = await page.$eval('.score-grid-wrap', wrap => {
      const pane = wrap.closest('.work-area');
      const header = wrap.querySelector('thead th').getBoundingClientRect();
      const last = wrap.querySelector('tbody tr:last-child').getBoundingClientRect();
      const summary = wrap.querySelector('tfoot').getBoundingClientRect();
      const bounds = pane.getBoundingClientRect();
      const frozenName = wrap.querySelector('tbody th').getBoundingClientRect();
      const frozenTotal = wrap.querySelector('tbody .total-cell').getBoundingClientRect();
      return { atBottom: Math.abs(pane.scrollTop + pane.clientHeight - pane.scrollHeight) <= 1,
        headerVisible: Math.abs(header.top - bounds.top - parseFloat(getComputedStyle(pane).paddingTop)) <= 2,
        lastVisible: last.top >= header.bottom && last.bottom <= bounds.bottom,
        summaryVisible: summary.bottom <= bounds.bottom,
        frozenName: Math.abs(frozenName.left - wrap.getBoundingClientRect().left - wrap.clientLeft) <= 1,
        frozenTotal: Math.abs(frozenTotal.left - frozenName.right) <= 1 };
    });
    assert.ok(grid.atBottom && grid.headerVisible && grid.lastVisible && grid.summaryVisible, JSON.stringify(grid));
    assert.ok(grid.frozenName && grid.frozenTotal, JSON.stringify(grid));
    const summaryCell = await page.$eval('.score-grid tfoot', footer => {
      const rightOfFrozen = footer.querySelector('td').getBoundingClientRect().right;
      const y = footer.getBoundingClientRect().top + 10;
      const x = rightOfFrozen + 12;
      const cell = document.elementFromPoint(x, y)?.closest('td');
      const heading = cell && footer.closest('table').tHead.rows[0].cells[cell.cellIndex];
      return { x, y, title: heading?.querySelector('.assessment-column-title')?.textContent, headingTop: heading?.getBoundingClientRect().top };
    });
    assert.ok(summaryCell.title, 'a horizontally scrolled assessment footer cell is visible');
    await page.mouse.move(summaryCell.x, summaryCell.y);
    await page.waitForFunction(title => document.querySelector('.overview-title-expansion')?.textContent === title, {}, summaryCell.title);
    assert.equal(await page.$eval('.overview-title-expansion', title => title.getBoundingClientRect().top), summaryCell.headingTop,
      'hovering the summary row reveals the title in the sticky heading after scrolling both axes');
  }
  assert.deepEqual(errors, []);
  console.log('Overview scrolling passed: uniform columns, heading highlights and expansions, local horizontal scrolling, stable page height, and frozen headers.');
} finally { await browser?.close(); await server.close(); }
