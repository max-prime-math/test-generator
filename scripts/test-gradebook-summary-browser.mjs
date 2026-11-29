import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 950 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('tg-tutorial-done-v1', '1');
    localStorage.setItem('tg-gradebook-experimental-enabled-v1', 'true');
    const ids = ['zero', 'three', 'nine', 'inactive', 'excused', 'ungraded'];
    localStorage.setItem('tg-gradebook-v1', JSON.stringify({
      sections: [{ id: 'section', name: 'Summary class' }],
      students: ids.map(id => ({ id, firstName: id, lastName: 'Student', active: id !== 'inactive' })),
      enrollments: ids.map(id => ({ id: `enrollment-${id}`, studentId: id, sectionId: 'section', active: true })),
    }));
  });
  await page.goto(`${server.resolvedUrls.local[0]}#/gradebook`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.score-grid tfoot');
  const row = () => page.$$eval('.score-grid tfoot button', buttons => buttons.map(button => button.textContent.trim()));
  assert.deepEqual(await row(), ['Average (mean)', '-']);
  await page.evaluate(async () => {
    const { gradebook } = await import('/src/lib/gradebook.svelte.ts');
    const assessment = gradebook.addExternalAssessment({ sectionId: 'section', name: 'Test', testType: 'test', questionPoints: [4, 6] });
    for (const [studentId, first, second] of [['zero', 0, 0], ['three', 1, 2], ['nine', 3, 6], ['inactive', 4, 6], ['excused', 4, 4]]) {
      [first, second].forEach((points, index) => gradebook.updateQuestionScore({
        sectionId: 'section', assessmentId: assessment.id, studentId, questionId: assessment.questionSnapshots[index].questionId, points,
      }));
    }
    gradebook.updateScore({ sectionId: 'section', assessmentId: assessment.id, studentId: 'excused', points: 8, state: 'excused' });
  });
  await page.waitForFunction(() => document.querySelector('.score-grid tfoot td')?.textContent === '40%');
  assert.deepEqual(await row(), ['Average (mean)', '40%', '4']);
  for (const [label, score, final] of [['Median', '3', '30%'], ['Minimum', '0', '0%'], ['Maximum', '9', '90%'], ['Average (mean)', '4', '40%']]) {
    await page.click('.score-grid tfoot td button');
    assert.deepEqual(await row(), [label, final, score]);
  }
  await page.evaluate(() => [...document.querySelectorAll('[aria-label="Assessment score display"] button')].find(button => button.textContent === 'Percentage').click());
  assert.deepEqual(await row(), ['Average (mean)', '40%', '40%']);
  await page.evaluate(async () => {
    const { gradebook } = await import('/src/lib/gradebook.svelte.ts');
    const student = gradebook.addStudent({ firstName: 'Fourth', lastName: 'Student', sectionId: 'section' });
    gradebook.updateScore({ sectionId: 'section', assessmentId: gradebook.assessments[0].id, studentId: student.id, points: 1, state: 'normal' });
  });
  await page.waitForFunction(() => document.querySelector('.score-grid tfoot td')?.textContent === '32.5%');
  await page.click('.score-grid tfoot th button');
  assert.deepEqual(await row(), ['Median', '20%', '20%'], 'even median averages the two central scores');
  assert.ok(await page.$('.detail-rail .section-removal'), 'section actions are in the right pane');
  assert.equal(await page.$('.overview-stack .section-removal'), null);
  await page.click('[title="Hide section tools"]');
  assert.equal(await page.$('.section-removal'), null, 'section actions hide with the right pane');

  await page.click('.score-grid .score-cell');
  const gradingColors = await page.$eval('.grading-grid', grid => {
    const colors = row => [...row.cells].map(cell => getComputedStyle(cell).backgroundColor);
    const [first, second] = grid.tBodies[0].rows;
    return { header: colors(grid.tHead.rows[0]), first: colors(first), second: colors(second) };
  });
  assert.ok(gradingColors.second.every((color, index) => color !== gradingColors.first[index] && color !== gradingColors.header[index]),
    'Grading has distinct stripes across its editable and frozen cells');
  const gradingRow = () => page.$$eval('.grading-grid tfoot button', buttons => buttons.map(button => button.textContent.trim()));
  assert.deepEqual(await gradingRow(), ['Median', '2 – 20%', '1', '2'], 'Grading shares the summary mode and ignores blank question scores');
  for (const expected of [
    ['Minimum', '0 – 0%', '0', '0'],
    ['Maximum', '9 – 90%', '3', '6'],
    ['Average (mean)', '3.3 – 32.5%', '1.3', '2.7'],
  ]) {
    await page.click('.grading-grid tfoot td:nth-child(3) button');
    assert.deepEqual(await gradingRow(), expected);
  }
  const clickControl = (group, label) => page.$eval(`[aria-label="${group}"]`, (element, text) => {
    [...element.querySelectorAll('button')].find(button => button.textContent === text).click();
  }, label);
  await clickControl('Grade total display', 'Percent');
  assert.deepEqual(await gradingRow(), ['Average (mean)', '32.5%', '1.3', '2.7']);

  const questionInput = '.grading-grid [aria-label="Q1 score for zero Student"]';
  await page.$eval(questionInput, input => {
    input.value = '2';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.deepEqual(await gradingRow(), ['Average (mean)', '37.5%', '2', '2.7'], 'question summaries update during score entry');
  await page.click('.score-history button:first-child');
  assert.deepEqual(await gradingRow(), ['Average (mean)', '32.5%', '1.3', '2.7'], 'undo restores the summary');

  await clickControl('Record scores', 'Total only');
  assert.deepEqual(await gradingRow(), ['Average (mean)', '3.3', '32.5%']);
  await page.evaluate(async () => {
    const { gradebook } = await import('/src/lib/gradebook.svelte.ts');
    const assessmentId = gradebook.assessments[0].id;
    const fourth = gradebook.students.find(student => student.firstName === 'Fourth');
    gradebook.updateScore({ sectionId: 'section', assessmentId, studentId: fourth.id, state: 'alternative', points: 1, alternativeTotalPoints: 2 });
    gradebook.updateScore({ sectionId: 'section', assessmentId, studentId: 'ungraded', state: 'missing', points: null });
    gradebook.updateSection('section', { missingGradePolicy: 'zero' });
  });
  assert.deepEqual(await gradingRow(), ['Average (mean)', '2.6', '34%'], 'totals respect alternative denominators and missing-as-zero policy');
  await page.setViewport({ width: 390, height: 844 });
  await page.waitForFunction(() => document.querySelector('.mobile-score-entry-list .class-summary').checkVisibility());
  assert.match(await page.$eval('.mobile-score-entry-list .class-summary', element => element.textContent), /34%/);
  await page.click('.mobile-score-entry-list .class-summary button');
  await page.evaluate(() => [...document.querySelectorAll('.view-switch button')].find(button => button.textContent === 'Overview').click());
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.mobile-score-cards')).display !== 'none');
  assert.match(await page.$eval('.mobile-score-cards .class-summary', element => element.textContent), /Median/);
  await page.click('.mobile-score-cards .class-summary .mobile-student-summary');
  assert.match(await page.$eval('.mobile-score-cards .class-summary', element => element.textContent), /Minimum/);
  assert.deepEqual(errors, []);
  console.log('Gradebook summary: Overview and Grading totals, per-question statistics, live edits and undo, alternate denominators, missing scores, and mobile passed.');
} finally {
  await browser?.close();
  await server.close();
}
