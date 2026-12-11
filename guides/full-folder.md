# Splitting a full folder

A `folder-size` finding means the folder holds more source files than its limit. Split it by topic, not by count.

## 1. Name the topics

- Write down what each file in the folder is about, in one line each.
- Name the topics as a user of the code would: `printing`, `invoices`, `sync`, not `handlers` or `misc`.
- Files that belong to one topic move together. A file that fits no topic stays beside its neighbours.

## 2. Choose an exit, in this order

1. A subfolder named after one topic, where the finding's message says the layout permits one.
2. A second area or a new module, when the topic stands alone: it has its own types, rules or screens.
3. The layout's place for shared code, for code that two or more modules use: `shared/` in an app, a second package in a
   package. The finding's message names it. Code one module uses stays in that module.

## 3. Do not split by count

These moves make the number fit and leave the folder harder to read:

- A sibling that repeats the folder's name with a suffix: `printer-routes/` beside `printer/` (`folder-suffix-sibling`).
- A folder made for the one file that did not fit, or a module that holds one file (`one-file-folder`).
- A helper parked in another module because that module had room.
- Two files joined into one to make room.

## 4. Check after the move

- Each module's public entry, such as `index.ts`, lists its exports by name; never `export *`.
- Imports still point one way: no cycle between modules, and shared code imports no module.
- `node tooling/harness/cli.ts audit` no longer reports the `folder-size` finding on the original folder, and reports
  no new finding anywhere: a file left behind can lose a test that moved, or a moved file can leave its test behind.
