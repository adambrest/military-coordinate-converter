# Working in this project

## Spelling: American English

Write everything in American English: UI text, comments, identifiers, tests, docs and commit messages. That means center, color, gray, meter/kilometer, neighbor, labeled, traveled, canceled, recognize, organize, toward, afterward.

Leave a British form alone only where code outside this project defines the name:

- `aria-labelledby` is the HTML attribute's real name.
- `vendor/` and `proj4.js` are third-party libraries.
- The CSS `animation-fill-mode` keywords `forwards` and `backwards` are part of CSS.

## iCloud duplicate files: clear them periodically

This project lives in iCloud Drive. When a file is saved again while iCloud is still uploading the previous version, iCloud can treat that as a conflict. It keeps both copies, names one `name 2.ext` (or `3`, and so on), and sometimes leaves the original deleted so that only the numbered copy remains. On 2026-11-30 this happened twice:

- after a `sed -i` on `index.html` and `version.js`;
- after a run of quick Edit-tool saves to `field-map.js`, `field-map.css` and `point-picker.js`.

The first time, the browser tests hung waiting for a page that returned 404. Any tool can trigger it, so check rather than trust:

- Batch changes to a file into as few saves as possible: one script that writes each file once, not many small edits in a row.
- After editing, before running tests, and before every commit, look for duplicates:

  ```sh
  find . -name "* [0-9].*" -not -path "./node_modules/*" -not -path "./.git/*"
  ```

- For each one, compare it with the file of the same name without the number:
  - original missing: the numbered copy is usually the newest. Check that it holds the latest edits, copy it back to the original name, confirm the two are identical (`cmp`), then delete the numbered copy;
  - identical: delete the numbered copy;
  - different: show the diff and ask which to keep.
- Never commit a numbered copy.
