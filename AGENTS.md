# Guide for coding agents

Development rules live in [`CONTRIBUTING.md`](CONTRIBUTING.md): the checks CI runs, the design rules (no backend names in the UI, one main page per object, access per section, code layout), how to bump an OpenAPI pin or add a backend, the route rule, the conflict rule and the repository rules. Read it before changing code. The README shows how to run the app and its tests.

- Requirements live in GitHub issues and in each backend's OpenAPI file; design rules live in `CONTRIBUTING.md`. Comments must not refer to documents that are not in the repository.
- Local files that are not tracked (notes, hand-off files) are not part of the repository: never commit them and do not copy their content into tracked files. Put lasting rules in `CONTRIBUTING.md`. Hide personal or temporary files with `.git/info/exclude`, not with `.gitignore`, which lists only what the project itself generates.
- Nothing organization-specific goes into the repository (see "Repository rules" in `CONTRIBUTING.md`).
- The API clients are generated from the pinned OpenAPI files and are not committed: run `npm run gen:api` after changing a pin.
