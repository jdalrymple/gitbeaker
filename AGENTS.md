# AGENTS.md

Rules for AI coding agents working in this repository. Humans should read
[CONTRIBUTING.md](./CONTRIBUTING.md); this file follows it, and CONTRIBUTING.md wins if they
disagree.

## Project

Gitbeaker is a typed GitLab API client, published as a pnpm + Nx monorepo:

- `packages/core`: the API resources (`src/resources`), shared types and helpers
  (`src/infrastructure`). Most changes happen here.
- `packages/requester-utils`: `BaseResource` and the requester plumbing.
- `packages/rest`: the `fetch` based requester, re-exporting every resource from core.
- `packages/cli`: the `gitbeaker` CLI, built from a map generated from core.

## Commands

Use `pnpm`, never `npm` or `yarn`. Run these from the root before proposing a change:

```sh
pnpm lint          # oxlint
pnpm format        # oxfmt check (pnpm format:fix to write)
pnpm test:types    # tsc
pnpm test:unit     # vitest
```

To work on one package, use `pnpm --filter @gitbeaker/core <script>`. Integration and e2e tests
need a real GitLab instance (see [docs/TESTING.md](./docs/TESTING.md)); don't run them unless asked.

## Code conventions

- Each GitLab API area is one class in `packages/core/src/resources/<Name>.ts` extending
  `BaseResource<C>`, with its `*Schema` interfaces in the same file. Follow the shape of a
  neighbouring resource, e.g. `Avatar.ts`.
- Make requests through `RequestHelper` (`get`, `post`, `put`, `del`), passing `sudo` and
  `showExpanded` through and putting the remaining options in `searchParams` or the body.
- Match option and schema names to the GitLab API docs (snake_case in schemas, as GitLab returns
  them), and link the docs page in the PR.
- A new resource must be exported from `resources/index.ts`, added to the `Gitlab` bundle in
  `resources/Gitlab.ts` (and any other bundle it belongs to, such as `Projects` or `Groups`), and
  re-exported from `packages/rest/src/index.ts`.
- Use type-only imports for types (`import type`). Avoid `any` in `src`; prefer precise types.
- Keep changes focused. Don't reformat, rename or refactor code unrelated to the task.

## Tests

- Every change to a resource needs unit tests in `packages/core/test/unit/resources/<Name>.ts`.
  They mock `RequestHelper` and assert the exact call: method, endpoint and options. Copy the setup
  from an existing test file.
- Cover the call with and without options, and any path encoding or option renaming.
- For type-level changes, add type tests (`expectTypeOf`) where existing tests do.

## Commits, PRs and releases

- Releases are automated from the PR title, which must follow Conventional Commits:
  `type(scope)!: Subject`, with a capitalized subject. See the release table in
  [CONTRIBUTING.md](./CONTRIBUTING.md#pr-titles-and-releases). Pick the type for what users get:
  `chore(tests)` and `chore(dev-deps)` never release.
- Fill in [the PR template](./.github/pull_request_template.md). The title and description become
  the changelog entry, so write them for people using the library, not about the implementation
  process.
- Never edit version numbers, `CHANGELOG.md` files or anything under `.changeset/` for a release;
  the release pipeline does that.
- Don't add `[skip ci]` unless asked.
- **Open every PR as a draft** (`gh pr create --draft`). The person you're working with must review
  it before it is marked "Ready for review". Never mark a PR as ready yourself.
- **Write PRs for human reviewers.** Keep each PR small and focused on one change, so it can be
  reviewed in one sitting. Split unrelated or large changes into separate PRs. Write the description
  in plain language, explaining the problem, the solution and how it was validated, without filler
  or generated boilerplate.

## Boundaries

- Don't change CI (`.circleci/`, `.github/workflows/`), release scripts (`scripts/`) or publishing
  configuration unless the task is about them.
- Never print, log or commit secrets, tokens or `.env` files. `gitlab-env.txt` only holds local
  test defaults; never put real credentials in it.
- Don't add dependencies without saying why; prefer what's already in the workspace.
- Don't push, merge, publish or trigger CI pipelines unless explicitly asked.
