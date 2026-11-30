---
title: Test Builder and Saved Tests
sidebar_position: 7
---

The Test Builder turns selected bank questions into a Typst-backed PDF. It also saves test templates you can reuse later.

![Build workspace with Page setup on the left, a two-column preview in the center, and Selected question cards on the right.](../assets/screenshots/build-test.png)

## Layout

The Build view has three panels.

- Page setup and other formatting sections on the left
- PDF preview in the center
- **Browse** and **Selected** on the right

The picker's class filter follows the last class viewed in the Bank. It only filters questions; it never changes the test's title.

## Working with Test Tabs

Build opens tests and drafts in a tab strip above the editor. Opening a saved test creates a tab; opening the same test again selects its existing tab. Each unsaved tab keeps its own independent draft, and the open tabs survive a page reload.

- **Alt+T** opens a new blank test tab.
- **Alt+W** closes the current test tab.
- **Alt+Shift+T** restores the most recently closed test tab.

Use **Settings → Test Builder → Workspace** to turn **Open tests in tabs** off. With tabs off, opening or starting a test reuses the single editor as before.

## Saving Tests

The test you're working on saves automatically. A named test is updated in place a moment after each change, and a recovery copy is kept in the browser immediately, so closing the tab or refreshing never loses edits. The status next to the test name shows **Saved locally** once the browser copy is written; a connected folder or sync shows its own status. **Save** (Ctrl/Cmd+S) saves right away. If a save fails, the message has **Retry save**, and your edits stay on screen.

- **Save As…** saves a copy under a new name, with its class, unit and type. You can create a class or unit, or a custom type with **Other…**, in the same dialog.
- **New** opens a new unsaved test tab. With tabs turned off, it replaces the current unsaved test after asking before discarding any content.
- Double-click the test name to rename it.

Saved tests keep the selected questions and their order, layout settings, answer-key settings, point display, bonus flags, curriculum and test type.

The **Saved Tests** library can open a test, edit its details, archive or restore it, delete an archived test, or add it to the Gradebook. Opening an already-open test selects its tab instead of making a duplicate.

## Editing a Question in a Test

Use **+ New question** in the Build question picker to open a blank question in the Editor.
**Save for this test** adds it to your current test. To keep a reusable copy as well, choose
a bank and click **Save to test and bank**. The chooser starts at **Homemade**, which is
created if needed when you save the bank copy.

Use **Edit** on a card in **Selected** to open that question in the Editor. The Editor shows three choices.

- **Save for this test** keeps the change in this test only. The bank question is not changed.
- **Save in original bank** overwrites the question in the bank it came from, even when that is another bank in a connected workspace folder, and uses the change in this test too. Other saved tests keep their own copies.
- **Cancel** leaves without saving.

A question made in Generate has no bank. It offers **Edit in Generator** instead, which opens its settings in Generate; the questions you make there replace it in the test. If a question's bank original has been deleted, only **Save for this test** is offered.

Changing a question's choices or solution clears any shuffled choice order for it in this test.

For a multiple-choice question in **Selected**, use **Choice columns** to set a target of 1–5 columns or let **Auto** fit the choices. Choose **Use test setting** to follow the test-wide setting again. The override is saved with this test and used in its preview and export.

## Shared Instructions and Narratives

Questions in a row that share the same instruction or narrative print it once, as one numbered item, with the questions lettered a), b), c) under it. This happens wherever the questions came from and whatever they ask: a passage shared by bank questions, two Generate sections that are both "Evaluate.", or the Easy, Medium, and Hard sections of one outcome. The match is on the text, so the same wording on two unrelated questions counts too. A question on its own, or the same narrative further down the test after something else, starts a new number.

## Questions from Generate

Each section of a Generate worksheet prints as one numbered item: its instruction once, then its questions lettered a), b), c) across the row, like LaTeX's `tasks`. For example:

> **1.** Factor completely.
> a) x² + 3x + 2 &nbsp;&nbsp; b) x² − 9 &nbsp;&nbsp; c) x² − 5x + 6

- **Instruction.** When the questions in a section share their wording, it is stated once as the instruction, and each lettered question keeps only the part that changes. For example:
  - "Solve for $n$: …" becomes "For each equation, solve for $n$."
  - "Write the prime factorization of 4732 using exponents." becomes "Write the prime factorization of each number using exponents.", with a) 4732.
  - "Find the slope of the line." above a different graph becomes "Find the slope of each line.", with each letter showing its graph.

  Questions with nothing in common, such as word problems, stay whole under "Answer each question." Edit the instruction in the box at the top of the section in Generate.
- **Columns.** Auto fits short items four to a row and long items one to a row. Multiple-choice options and drawings get more room. Choose 1 to 4 to set it yourself. When sections with the same instruction continue one item, each column setting gets its own rows and the letters carry on.
- **Continuing sections.** In Generate, a section with the same instruction as the one above shows the same number with a dashed border and "Continues 2". Its letters carry on from the section above. Give it a different instruction to make it its own item.
- **Numbering.** Build's list and the answer key use the printed labels, such as 2b. With **MCQs first**, a whole multiple-choice section moves together. A section with one question prints as an ordinary numbered question.
- **Points** print once for the item, as the section's total. Each question keeps its own answer space.

Questions made in Generate after you edit or replace one keep their place in the lettered item.

## Test Type

Saved tests can be labeled as:

- Quiz
- Test
- Assignment
- Exam
- Formative
- Worksheet
- Other

The Gradebook uses this type for category grouping and course-section weights.

## Bonus Questions

On a **Selected** card, choose **More actions → Bonus** to mark a question as bonus. Bonus questions keep their own point value and are labeled in the generated Typst/PDF output. In Gradebook snapshots, bonus points are kept separate from the base denominator.

## Adding a Saved Test to Gradebook

In the Saved Tests panel, use the add-to-gradebook action on a saved test. This creates a Gradebook assessment snapshot. Later edits to the saved test or question point values do not change old grades.

If the saved test type/category changes later, matching Gradebook assessments update that category for totals. The frozen question order and point values stay the same.

## Settings

### Page setup

| Setting | Description |
|---|---|
| Paper | US Letter, US Legal, US Ledger / Tabloid, A3, A4, A5, B4 or B5. |
| Orientation | Portrait or landscape. |
| Test columns | Choose one or two columns for the student test. With two columns, you can show a vertical rule between them. |
| Margins | Page margins in inches. |
| Page numbers | Place numbers at the bottom inside, centre or outside. Inside and outside alternate sides for double-sided printing. |

### Advanced formatting

Open **Advanced formatting** directly below **Page setup** to choose the document font, set the font size to 10, 11 or 12 pt, or change **Flush-left display math**. Use **Edit Typst preamble…** to edit the source for page styling and the test header. The section shows **Custom Typst** while a custom preamble is active. **Reset** restores the automatic preamble.

### Test header

| Setting | Description |
|---|---|
| Title | Printed at the top of the test. |
| Test name | Optional text printed after the title. |
| Instructions | Shown below the name line. |
| Include date line | Adds a space for students to write the date. |

### Question layout

| Setting | Description |
|---|---|
| Answer space | Blank vertical space below each question, in centimeters. With **Fill remaining space** on, this is the minimum. Set it to 0 to allocate only the unused space. |
| Fill remaining space | After reserving the minimum answer space, eligible questions share the unused height in their page or column. A numbered group gets one share of the unused height after its lettered parts. In the selected list, edit a question's amount and toggle **Fill** independently. |
| Keep each question together | Moves a question to the next page or column when it fits there as a whole. Taller questions can continue across breaks. |
| First question number | The number of the first question, for a test that continues another, such as part 2 starting at 21. |
| MCQ choice columns | **Auto** fits as many choices per row as possible without wrapping. Choose 1–5 to set a target. Wide choices can wrap or use fewer columns. |
| MCQs first | Places multiple-choice questions before free-response questions. |
| MCQ answer boxes | Adds a box for students to write their answer letter. |

### Scoring

| Setting | Description |
|---|---|
| Show point values | Point labels next to question numbers. **Bold point values** makes them bold. |
| Show points total | Prints the test's total points. Use **Total placement** to choose where it appears and **Wording** to set the text. Use `{total}` for the number. |

### Answer Key

| Setting | Description |
|---|---|
| Include answer key | Appends an answer key headed with the class and test name. |
| Answer key columns | Choose one or two columns for the key and solutions. Applies to Answer Key PDF and Test + Answer Key PDF. The answer-strip page keeps its original alignment. |
| Keep each solution together | Moves a solution to the next page or column instead of splitting it. Solutions taller than a full column can still split so their content stays visible. |
| Include full MCQ solutions | Includes MCQ explanations in the verbose solution section. |

Defaults for new tests are set in **Settings → Test Builder**.

### Graph Defaults

Graph defaults configure `simple-plot` graphs written in question source (see [Typst Authoring](./typst-authoring.md)): grid color, axis weight, curve weight, asymptote color, width, height, and x and y tick steps. They don't change pictures, such as Math Graph drawings.

## Selecting Questions

The picker on the right has **Browse** and **Selected** tabs. Each tab keeps its scroll position when you switch, and the question count and total points remain visible. Adding a question keeps you in **Browse**. Use **Expand** beside the tabs to give either view the full workspace. Select **Preview** or press **Esc** in the picker to return. On small screens, **Show questions** opens the picker using the full available space.

In **Browse**, search and choose banks and classes from their menus. Check as many as you like, or use **only** beside one to pick just that one. The menu button names your choice, such as "Algebra 1 +1", and each option shows how many questions match the other filters. With nothing checked, the menu includes everything. Choosing a class in the Bank switches Build to that class.

Choose **All types**, **MCQ**, or **FRQ** beside **Filters**. Open **Filters** to choose units, sections, a curricular outcome, or tags. Type part of a code or name, such as `exp`, in the search box above **Sections** or **Curricular outcomes** to narrow those options. Checking several units or sections includes questions from any checked option in that group. Different groups combine to narrow the results. Tags can match **all** or **any** checked tags. Changing a class or unit clears section choices that no longer apply.

Filters chosen in the panel appear as removable chips. **Clear filters** resets all choices, search, classes, and banks. In a [local workspace](./local-workspace.md), the bank menu searches **All workspace banks**, or any mix of the **Active bank** and the workspace's banks. Questions whose last render check failed aren't offered.

Use **Used on tests** to hide questions that already appear elsewhere. **Any other active test** checks all current Saved Tests and Test Generator assessments in active Gradebook sections. **Specific tests or groups** lets you combine classes, Gradebook sections, saved tests, and individual Gradebook assessments; class and section choices include all of their listed tests. The test currently open in Build and its Gradebook copies are ignored, archived history and external assessments are not included, and this filter never removes questions already selected for the test.

- Check a question to add it; uncheck it to remove it.
- **All** adds every matching question, across all pages.
- **Random** adds the number of randomly chosen matching questions set in the count box.

### Work with selected questions

Use **Show options** above **Selected** to show or hide formatting controls and **More actions** on all cards. Use **Points** to change the score on the test copy. For a question scored by part, open **Part points** to edit the individual scores and see the total. The bank question and any administered assessment keep their own scores.

Use the pencil icon in the card header to edit the question or **×** to remove it from the test. The bank copy stays available, and **Undo** restores a removed question.

Use the card's **Answer space** field to set a fixed amount, **Fill** to take up the remaining space, or **Break** to start the next item in a new column or page. **More actions** includes **Move up**, **Move down**, **Add narrative**, **Swap question**, and **Bonus**. Multiple-choice cards also offer **Shuffle choices**.

Click a question number, enter its new printed number, and press **Enter** to move it. This uses the test’s **First question number** and moves lettered groups together. Turn off **MCQs first** to move between question types. **Esc** cancels the number edit. You can also drag a card by its handle to reorder it.

![Expanded Selected workspace showing question cards with Points and Answer space alongside their stems and layout warnings.](../assets/screenshots/build-selected-expanded.png)

**Shuffle MCQ** shuffles choices on all multiple-choice questions. **Shuffle order** randomizes question order while keeping lettered questions in a generated section together. **Clear all** empties the test. Build's **Undo** can recover test edits.

Long tests show 100 selected items at a time. Use **Previous** and **Next** to browse them. **Move up** and **Move down** can move a question across page boundaries.

You can also add questions from the Question Bank or the Editor: check them and choose **Add to…** → **Current test** or **New test**. See [Adding Questions to a Test](./question-bank.md#adding-questions-to-a-test).

### Fix equations that are too wide

If a display equation overflows in a two-column layout, **Review layout** jumps to the first affected card in **Selected**. The card identifies whether the equation is in the **Question** or the **Solution**. Solution warnings appear when the two-column answer key is included in the preview.

![Selected question card with separate Too wide warnings for question and solution equations, followed by the inline Points and Answer space fields.](../assets/screenshots/build-equation-warning.png)

- **Reclaim equation indent** removes the inset from a flush-left display equation.
- **Shrink to fit** reduces the equation to the available width and shows the size used on the card. Below 60% of its original size, the card flags it for a readability check. Try **Full width** or a line break if the print is too small.
- **Full width** spans both columns for the affected question or solution.
- **Add a line break in Editor** opens the test copy. Inside the equation, type a backslash (`\`) followed by a newline where the expression can continue. Choose **Save for this test** to apply the edit.

Question and solution layout fixes are saved separately and carry through to PDF export. Reopen the applied fix on the card and choose **Reset** to clear it.

Choose **Shrink all to fit** beside **Review layout** to apply **Shrink to fit** to every overflowing question and solution in the test. **Review layout** also takes you to cards flagged for small print. One **Undo** reverses the bulk change.

## Preview and Export

The preview pane compiles the current test with the Typst WebAssembly compiler and displays it inline. The first compile on a fresh page load downloads the Typst engine, which the browser caches.

Double-click a card in **Selected** to scroll to its question in the preview. Double-click a question or an answer in the preview to find its card in **Selected**, including cards on another page of the list. You can also choose **More actions → Show in preview** from a card, or focus a question or answer in the preview and press **Enter**.

The preview toolbar has zoom (**−**, **+**, reset to 100%, and **Fit** to width) and a print-preview toggle that shows the test black on white regardless of the app theme.

For a long or image-heavy test, use **Pause preview** to stop rendering while you edit. Printing and export still use the current test. **Resume preview** renders your latest changes.

The **Print** button opens a print sheet. Choose the student test, the answer key,
the test followed by its answer key, or a complete **Class set**. For a class set:

- Choose an active Gradebook class to use its current student count, or enter a
  custom number of papers. Use the **−** and **+** controls beside **Student
  papers** to account for absences or make extra copies; the roster itself is not
  changed.
- Choose how many MCQ versions to make. Version A keeps the choice order shown in
  Build. Version B and later deterministically scramble the choices. TestGen
  remembers the last MCQ version count and custom paper count in this browser.
- Turn **Print version label on student papers** on or off. This only controls the
  Version A/B label on tests; answer lists in the key always identify their version.
  TestGen remembers this choice and the alternating/grouped paper order for the
  next print job.
- Choose **Alternate versions** for A, B, A, B… or **Group by version** for all A
  papers followed by all B papers, and so on.
- Use **Include answer key** and **Include answer strip page** to choose what
  follows the student papers. The combined key contains a labeled MCQ list for
  each version and one copy of the written solutions. All version strips share
  one page. The print sheet starts with the strip setting from Build. Changes
  here apply to the print job.
- Print **one copy** in the browser dialog because the PDF already contains
  every student paper.

For **Test + answer key** and **Class set**, the print sheet warns if a student
copy has an odd number of pages, excluding the key and answer strip. Turn on
the blank-page option to start the key or the next student copy on a fresh
sheet when printing double-sided. Blank pages may count toward your printing
allowance. To avoid adding them, print **Student test** separately, enter the
number of copies in the browser’s print dialog, and print the **Answer key**
separately. The **Student test** option repeats the version shown in Build.

The sheet confirms the version distribution, paper, orientation, page count and
readiness before opening the browser print dialog. The browser controls duplex
printing, colour, scaling and printer trays. In Build, **Ctrl/Cmd+P** opens this
print sheet instead of printing the application screen.

The **Export** menu has:

- **Test PDF** (no answer key)
- **Answer Key PDF**
- **Test + Answer Key PDF** in one file
- **Everything (.zip)**: test PDF, answer key PDF and Typst source

Downloaded files are named from the title and test name, for example `AP Calculus - Test 1.pdf` and `AP Calculus - Test 1 - Answer Key.pdf`.
- **Typst Source (.typ)**, to open in any Typst installation

If the test fails to compile, **Show Typst source** shows the source so the error can be found.
