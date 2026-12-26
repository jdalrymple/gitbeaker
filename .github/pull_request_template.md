<!--
PR title: use Conventional Commits, e.g. `fix(types): Correct webhook note types`.
The type decides the release (feat = minor; fix, perf, security, refactor, chore = patch;
docs = none; `!` = major). The `dev-deps` and `tests` scopes never release.
See CONTRIBUTING.md#pr-titles-and-releases.

The title and the description become the changelog entry, so write them for people
using the library.
-->

## Problem

<!-- What's wrong or missing, and who it affects. Link the GitLab API docs for any endpoint involved. -->

## Solution

<!-- What this PR changes, and why this approach. -->

## Validation

<!-- How you know it works: the tests you added or updated, and anything you checked by hand. -->

-

<!-- Uncomment and fill in if this PR fixes or relates to issues or other PRs:
## Related

- Fixes #
- Relates #
-->

## Checklist

- [ ] The PR title follows Conventional Commits, with the right type and scope for the release
- [ ] Tests are added or updated for the change
- [ ] `pnpm lint`, `pnpm format`, `pnpm test:types` and `pnpm test:unit` pass
- [ ] The README and the docs are updated if the change affects how the library is used
- [ ] Version numbers and changelogs are left untouched

<!-- Uncomment and fill in if this is a breaking change:
BREAKING CHANGE: what breaks, and how to migrate.
-->
