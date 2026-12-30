## 1. Documentation Update

- [x] 1.1 Add `## When Not to Use SDO` to `README.md` and collapse the Quickstart into one self-contained copy-paste agent prompt plus an `### Or do it by hand` section; verify readability and completeness by reviewing `git diff README.md`.

## 2. Verification & Archive

- [x] 2.1 Validate OpenSpec artifacts (`openspec validate --all --strict`, `openspec validate --archived --strict`), archive `readme-when-not-and-quickstart`, run `pnpm verify` and `pnpm sdo check`, and open the `sdo/chore/readme-when-not-and-quickstart` PR.
