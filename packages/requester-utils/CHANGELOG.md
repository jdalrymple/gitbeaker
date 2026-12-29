# @gitbeaker/requester-utils

## 44.2.4

### Patch Changes

- fix: Send the job name in JobArtifacts.downloadArchive ([#3918](https://github.com/jdalrymple/gitbeaker/pull/3918)) ([@Mikeyp170](https://github.com/Mikeyp170))

  Fixes [#3917](https://github.com/jdalrymple/gitbeaker/issues/3917)

  `JobArtifacts.downloadArchive` left the required `job` query param out of the request when downloading by `job` and `ref`, so GitLab answered with `job is missing`. It is now sent, with or without `artifactPath`. Downloads by `jobId` are unchanged.

  ### Tests
  - The existing unit tests for the `job` and `ref` forms are named `...?job=:name` but expected a request without `job`. They now expect it, and fail without the fix.
  - `pnpm test:unit` and `pnpm test:types` pass for `core` and `rest` (run by Claude).
  - The built `@gitbeaker/rest` was also run by Claude against a local stub server that requires `job`. The e2e tests were not run against a real GitLab instance.

  This change was written, and the tests above were run, by an AI assistant (Claude).

## 44.2.3

### Patch Changes

- fix: Allow a null description in IssueSchema ([#3916](https://github.com/jdalrymple/gitbeaker/pull/3916)) ([@pataar](https://github.com/pataar))

  Closes [#3798](https://github.com/jdalrymple/gitbeaker/issues/3798)

  ## Problem

  GitLab returns `"description": null` for an issue created without a description. Observed on a self-managed instance, from both the list and the single-issue endpoints of the [issues API](https://docs.gitlab.com/api/issues/):

  ```json
  {
    "id": 101,
    "iid": 1,
    "project_id": 5,
    "title": "Example issue",
    "description": null,
    "state": "closed",
    "...": "..."
  }
  ```

  The issues API entity exposes the database column as-is ([`lib/api/entities/issuable_entity.rb`](https://gitlab.com/gitlab-org/gitlab/-/blob/master/lib/api/entities/issuable_entity.rb)):

  ```ruby
  expose :description, documentation: { type: 'String', example: '...' }
  ```

  and that column is nullable ([`db/structure.sql`](https://gitlab.com/gitlab-org/gitlab/-/blob/master/db/structure.sql)):

  ```sql
  CREATE TABLE issues (
      ...
      description text,
  ```

  `IssueSchema` types it as `description: string`, so `issue.description.includes(...)` type-checks and then throws at runtime on these issues. Consumers have to cast to `string | null` to handle them safely.

  ## Change

  `description: string` → `description: string | null` in:

  - `IssueSchema`, and through it `IssueSchemaWithBasicLabels` and `IssueSchemaWithExpandedLabels`. That covers the `Issues` responses, the issues a merge request closes or relates to, issue search results and milestone issues.
  - `IssueLinkSchema`, which declares its own copy of the field. Issue link responses use the same entity (`RelatedIssue < Issue < IssueBasic < IssuableEntity`), and `ExpandedIssueLinkSchema` picks the change up through `MappedOmit<IssueLinkSchema, ...>`.

  The request options (`CreateIssueOptions`, `EditIssueOptions`) are written by hand rather than derived from the schema, so `description?: string` there is unchanged.

  Types only, no runtime change. Code that uses `issue.description` as a plain `string` (calling string methods on it, or passing it where a `string` is required) is now flagged and needs a null check. It could already receive `null` at runtime.

  A possible follow-up: `merge_requests.description` is a nullable `text` column as well, and `MergeRequestBasic` exposes it through the same `IssuableEntity`, so `MergeRequestSchema.description` likely needs the same change. I left it out to keep this PR to issues.

## 44.2.2

### Patch Changes

- fix(types): Type diff note position line numbers as numbers ([#3915](https://github.com/jdalrymple/gitbeaker/pull/3915)) ([@pataar](https://github.com/pataar))

  ## Problem

  `DiscussionNotePositionTextSchema` types `new_line` and `old_line` as strings, but the [discussions API](https://docs.gitlab.com/api/discussions/#list-all-merge-request-discussion-items) returns them as numbers, and as `null` for the side of the diff a line doesn't exist on. A diff note on an added line comes back as:

  ```json
  {
    "position": {
      "base_sha": "b5d6e7b1613fca24d250fa8e5bc7bcc3dd6002ef",
      "start_sha": "7c9c2ead8a320fb7ba0b4e234bd9529a2614e306",
      "head_sha": "4803c71e6b1833ca72b8b26ef2ecd5adc8a38031",
      "old_path": "package.json",
      "new_path": "package.json",
      "position_type": "text",
      "old_line": null,
      "new_line": 19
    }
  }
  ```

  Observed on every diff note sampled on a self-managed GitLab instance; the docs example shows the same numbers (`"old_line": 27, "new_line": 27`). The sibling `DiscussionNotePositionTextLineSchema` (used by `line_range`) already types these fields as `number`.

  Consumers reading a note's position currently have to cast `new_line` to `number`.

  ## Change

  `new_line?: string; old_line?: string` → `new_line?: number | null; old_line?: number | null` on `DiscussionNotePositionTextSchema`.

  `DiscussionNotePositionOptions` was derived from this schema with `Camelize<>`, so a plain edit would also have turned the request option `position.newLine` into a number and broken every caller passing a string. The text variant's shared fields move to a local `DiscussionNotePositionTextBaseSchema`, and the options keep their `string` line numbers on top of it. The request type is unchanged; I checked that the old and new `DiscussionNotePositionOptions` are identical types.

  Types only, no runtime change. Code that reads `position.new_line` as a string (for example `.padStart()` or a comparison against a string) is now flagged; it was receiving numbers at runtime already. `MergeRequestDraftNotePositionSchema` builds on the same union, so draft note positions get the same correction.

  The docs example also shows `"old_line": null` inside `line_range.start`, so `DiscussionNotePositionTextLineSchema` is probably nullable too. I left it alone here because the options type still derives from it.

## 44.2.1

### Patch Changes

- fix(types): Allow all GitLab state values in StateEventSchema ([#3914](https://github.com/jdalrymple/gitbeaker/pull/3914)) ([@pataar](https://github.com/pataar))

  ## Problem

  The [resource state events endpoints](https://docs.gitlab.com/api/resource_state_events/) (`IssueStateEvents`, `MergeRequestStateEvents`) can return more `state` values than `StateEventSchema` allows. For an issue that was reopened, GitLab returns `"state": "reopened"`:

  ```json
  {
    "id": 143,
    "user": { "id": 1, "username": "jane", "...": "..." },
    "created_at": "2024-01-29T14:26:49.909+01:00",
    "resource_type": "Issue",
    "resource_id": 456,
    "source_commit": null,
    "source_merge_request_id": null,
    "state": "reopened"
  }
  ```

  An issue that was closed and reopened a few times lists `closed`, `reopened`, `closed`, `reopened`, … Observed on a self-managed GitLab instance.

  The docs page only shows `opened` and `closed` in its examples, but GitLab defines the full set on the model itself. `ResourceStateEvent` declares ([`app/models/resource_state_event.rb`](https://gitlab.com/gitlab-org/gitlab/-/blob/master/app/models/resource_state_event.rb)):

  ```ruby
  enum :state, Issue.available_states.merge(MergeRequest.available_states).merge(reopened: 5)
  ```

  That gives five values:

  - `opened`, `closed`: issue and merge request states
  - `merged`, `locked`: merge request states. `MergeRequestStateEvents` shares this schema, so these come back for merge requests (`merged` whenever one is merged)
  - `reopened`: added on top for reopen events

  `StateEventSchema` types the field as `state: 'opened' | 'closed'`, so `event.state === 'reopened'` (or `'merged'`) fails to compile with "This comparison appears to be unintentional", and consumers have to cast to `string` to handle these events.

  ## Change

  `state: 'opened' | 'closed'` → `state: 'opened' | 'closed' | 'reopened' | 'merged' | 'locked'`.

  Types only, no runtime change. Nothing inside gitbeaker reads the field. The only consumer code this can flag is an exhaustive `switch` over `state`, which now has to handle the values it was already receiving at runtime.

## 44.2.0

### Minor Changes

- feat: Support asStream in JobArtifacts.downloadArchive ([#3913](https://github.com/jdalrymple/gitbeaker/pull/3913)) ([@kang8](https://github.com/kang8))

  > Stacked on [#3912](https://github.com/jdalrymple/gitbeaker/issues/3912), which makes `asStream` reach the requester again. Without it this option has no effect. This PR contains [#3912](https://github.com/jdalrymple/gitbeaker/issues/3912)'s commit; the change to review is the last commit, `feat: Support asStream in JobArtifacts.downloadArchive`. I will rebase once [#3912](https://github.com/jdalrymple/gitbeaker/issues/3912) is merged.

  `JobArtifacts.downloadArchive` now accepts `asStream`, with an overload that returns `ReadableStream` when it is `true`. This follows the existing [`Repositories.showArchive` overloads](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/core/src/resources/Repositories.ts#L241-L287).

  ### Why

  GitLab's [Download a single artifact file by job ID](https://docs.gitlab.com/api/job_artifacts/#download-a-single-artifact-file-by-job-id) endpoint "sends a single artifact file" extracted from the archive, whatever its type. Without `asStream`, the requester [parses the body by its content type](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/rest/src/Requester.ts#L11-L24), so a JSON artifact comes back as a parsed object and a text artifact as a string. Reading it as a stream is the only way to get the file's raw bytes.

  Up to v43 the option worked here untyped, because [the method forwarded every extra option to the request helper](https://github.com/jdalrymple/gitbeaker/blob/8e9bcd9f709bac69ac7e723419906752dfad2181/packages/core/src/resources/JobArtifacts.ts#L31-L55). Since [#3645](https://github.com/jdalrymple/gitbeaker/issues/3645) the method [collects unknown options into `searchParams`](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/core/src/resources/JobArtifacts.ts#L23-L77), so `asStream` is sent to GitLab as a query param instead.

  The options union moves into an exported `DownloadArchiveOptions` type so the overloads can share it.

  ### Tests
  - `asStream` reaches the request helper for both the job ID and the job name + ref forms.
  - `expectTypeOf` checks that the response is a `ReadableStream` with `asStream: true` and a `Blob` without it.
  - Together with [#3912](https://github.com/jdalrymple/gitbeaker/issues/3912), I checked the built `@gitbeaker/rest` against a stubbed `fetch` returning `application/json`: `downloadArchive(1, { jobId, artifactPath, asStream: true })` resolves to a `ReadableStream` holding the raw JSON.

### Patch Changes

- fix: Pass asStream through to the requester ([#3912](https://github.com/jdalrymple/gitbeaker/pull/3912)) ([@kang8](https://github.com/kang8))

  Since v44.0.0, passing `asStream: true` no longer returns a stream. This affects every method that offers `asStream`: `Repositories.showArchive`, `ProjectImportExports.download`, `GroupImportExports.download` and `GroupPlaceholderReassignments.all`.

  ### Cause
  - In v43.8.0, `RequestHelper.get` [passed `asStream` to the requester](https://github.com/jdalrymple/gitbeaker/blob/8e9bcd9f709bac69ac7e723419906752dfad2181/packages/core/src/infrastructure/RequestHelper.ts#L282-L295).
  - The refactor in [#3645](https://github.com/jdalrymple/gitbeaker/issues/3645) ([19ce619](https://github.com/jdalrymple/gitbeaker/commit/19ce6192c45d4fd6163b79657a172de139b13132)) dropped it from that call. On `main`, `RequestHelper.get` [still reads `asStream` but no longer forwards it](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/core/src/infrastructure/RequestHelper.ts#L342-L354).
  - The requester only returns `response.body` as a stream [when it receives `asStream`](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/rest/src/Requester.ts#L56-L67). Otherwise it [parses the body by its content type](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/rest/src/Requester.ts#L11-L24): an object for `application/json`, a string for `text/*`, a `Blob` for anything else.
  - `RequestHelper.get` then hands that parsed body back as the "stream", while the method's type promises a `ReadableStream`.

  ### Changes
  - `RequestHelper.get` forwards `asStream` to the requester again, as it did in v43.
  - `ProjectImportExports.download` passes `asStream` to the request helper. It was [spreading it into `searchParams`](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/core/src/resources/ProjectImportExports.ts#L75), which sends it to GitLab as a query param, and its unit test expected that. The other methods already [pass it as an option](https://github.com/jdalrymple/gitbeaker/blob/30704369fb0ac416ed5c353611fac35eac2e9b02/packages/core/src/resources/Repositories.ts#L275-L286).

  ### Tests

  The `RequestHelper.get` stream test now asserts that the requester receives `asStream`. Before, the mocked requester returned a stream whatever it was passed, so the test could not catch this regression. The new assertion fails without the fix.

## 44.1.10

### Patch Changes

- fix(types): Type repository search refs ([#3911](https://github.com/jdalrymple/gitbeaker/pull/3911))

  Search.all has no explicit ref option for repository searches. This adds ref?: string to the blobs, commits, and wiki_blobs overloads, matching the [GitLab project search API](https://docs.gitlab.com/api/search/#search-a-project), and documents a branch search example.

  The existing generic search parameters already forward ref at runtime; this change makes the option discoverable and checks its type. Regression tests cover branch and tag forwarding for all three scopes, reject numeric refs during type checking, and preserve the result types.

  Fixes [#3860](https://github.com/jdalrymple/gitbeaker/issues/3860)
  Relates [#3862](https://github.com/jdalrymple/gitbeaker/issues/3862)

## 44.1.9

### Patch Changes

- chore(ci): Post Codecov coverage without waiting for CI to finish ([#3909](https://github.com/jdalrymple/gitbeaker/pull/3909))

## 44.1.8

### Patch Changes

- fix: `NuGet.downloadSymbolFile` header assignment ([#3906](https://github.com/jdalrymple/gitbeaker/pull/3906))

  ## Summary

  As a portion of the [#3898](https://github.com/jdalrymple/gitbeaker/issues/3898) i had missed this change that effectively broke the header assignment. While this implementation has its flaws, it at least works for the short term until i can refactor passing custom headers for specific endpoints.

- fix(types): Correct webhook and merge request discussion note types ([#3863](https://github.com/jdalrymple/gitbeaker/pull/3863)) ([@dmitryuk](https://github.com/dmitryuk))

  ## Summary

  Various event webhook types were out of date:
  - WebhookBaseNoteEventSchema: add object_attributes.action
  - WebhookMergeRequestEventSchema: add optional object_attributes.oldrev
  - WebhookEmojiEventSchema: allow event_type 'revoke', make note and issue optional
  - MergeRequestDiscussionNoteSchema: add optional suggestions

## 44.1.7

### Patch Changes

- chore(release): Make the tests scope a non-release scope ([#3905](https://github.com/jdalrymple/gitbeaker/pull/3905))

## 44.1.6

### Patch Changes

- fix: Removing deprecated API `UserStarredMetricsDashboard` ([#3901](https://github.com/jdalrymple/gitbeaker/pull/3901))

  ## Summary

  The UserStarredMetricsDashboard API was deprecated back in v16, but was missed during the last major update PR. This will not be marked as breaking since the recommended Gitlab support for the library is set to v19+ which already does not support this API.

- chore(tests): Add unit tests for Git, MergeRequest, and Issue resources ([#3903](https://github.com/jdalrymple/gitbeaker/pull/3903))
- fix: Update `ContainerRegistryProtectionTagRule` edit and prefixUrl usage ([#3898](https://github.com/jdalrymple/gitbeaker/pull/3898))

  ## Summary

  The url generation through getProfixURL kept failing the way the baseUrl was being set.

  Additionally, updated the broken ContainerRegistryProtectionTagRule edit function which returns the wrong type

- chore(tests): Add unit tests for security and analytics resources ([#3902](https://github.com/jdalrymple/gitbeaker/pull/3902))
- fix: Incorrect path in various services ([#3899](https://github.com/jdalrymple/gitbeaker/pull/3899))

  ## Summary
  - Fix incorrect paths in three services
  - Add missing unit tests

## 44.1.5

### Patch Changes

- fix: Seperate our e2e testing branch and update READMEs ([#3897](https://github.com/jdalrymple/gitbeaker/pull/3897))

  ## Summary
  - Readme's have been outdated for a while, using the wrong badges for example
  - e2e tests on main pointing to a PR, but this would set the wrong status on the main branch pipeline. Instead, move the tests to a dedicated pipeline and branch to keep the status consistent

## 44.1.4

### Patch Changes

- fix: `Projects.edit` incorrectly nested its body parameter ([#3896](https://github.com/jdalrymple/gitbeaker/pull/3896))

  fixes [#3895](https://github.com/jdalrymple/gitbeaker/issues/3895)

## 44.1.3

### Patch Changes

- fix(ci): Restricting the scopes of the gcp service account ([#3894](https://github.com/jdalrymple/gitbeaker/pull/3894))

## 44.1.2

### Patch Changes

- fix(types): Allow a null label in LabelEventSchema ([#3859](https://github.com/jdalrymple/gitbeaker/pull/3859)) ([@pataar](https://github.com/pataar))

  ## Problem

  The resource label events endpoints (`IssueLabelEvents`, `MergeRequestLabelEvents`, `EpicLabelEvents`) return `"label": null` for an event whose label has since been deleted:

  ```json
  {
    "id": 123,
    "user": { "id": 1, "username": "jane", "...": "..." },
    "created_at": "2024-01-29T14:26:49.909+01:00",
    "resource_type": "Issue",
    "resource_id": 456,
    "label": null,
    "action": "add"
  }
  ```

  GitLab keeps the event and nullifies its label reference when the label is removed from the project or group, so any long-lived issue or merge request can carry a few of these. Observed on a self-managed GitLab instance.

  `LabelEventSchema` types the field as `label: LabelSchema`, so `event.label.name` compiles without complaint and throws `TypeError: Cannot read properties of null (reading 'name')` at runtime.

  ## Change

  `label: LabelSchema` → `label: LabelSchema | null`.

  Types only, no runtime change. Nothing inside gitbeaker reads the field. For consumers this surfaces the missing null check at compile time — which is the point, but it does mean code doing `event.label.name` will need a `?.` after upgrading.

## 44.1.1

### Patch Changes

- chore(ci): Authenticate e2e to GCP with OIDC and support e2e for fork PRs ([#3893](https://github.com/jdalrymple/gitbeaker/pull/3893))

  ## Summary
  - **GCP authentication without a stored key**
    - e2e jobs now exchange their CircleCI OIDC token for short-lived GCP credentials (Workload Identity Federation), so CircleCI no longer stores a GCP service account key.
    - GCP only accepts tokens from this project's jobs that use the new gcp context. Only the e2e setup, teardown and image cleanup jobs use it.
    - Packer takes a short-lived access token instead of the key.

  - **E2E tests for PRs from forks**
    - Fork PRs never get credentials, so their e2e tests couldn't run. A maintainer can now trigger the validate-and-test pipeline on main with e2e_pr=<PR number>.
    - That run uses main's config: only main's code creates and deletes the GitLab instance. The PR's code runs in jobs with no context, which never save caches.
    - Teardown now finds a pipeline's GitLab instances by label instead of reading the workspace, which the PR's code can write to.
    - Fork PR pipelines no longer show the approve-e2e-tests button, which could only fail there.
    - CODECOV_TOKEN moves into a codecov context, so no secrets are left in project environment variables.

  - **Misc CI changes**
    - The main workflow is renamed to validate-and-test.
    - The GitLab image cleanup moves out of validate-and-test, where its approval left main's status pending forever, into its own manually triggered pipeline (.circleci/cleanup-gitlab-images.yml).

## 44.1.0

### Minor Changes

- feat: Honour the Retry-After header when retrying rate limited requests ([#3865](https://github.com/jdalrymple/gitbeaker/pull/3865)) ([@X-Guardian](https://github.com/X-Guardian))

  ### Summary

  GitLab asks clients to wait for the number of seconds given in the `Retry-After` header before retrying a `429 Too Many Requests` response ([When you exceed a limit](https://docs.gitlab.com/user/gitlab_com/rate_limits/#when-you-exceed-a-limit)). `@gitbeaker/rest` currently ignores the header and retries on a fixed exponential schedule, so it either calls the endpoint again before the quota resets or gives up after about 4 minutes when GitLab has asked for a longer wait.

  This used to work incidentally. Before [#2258](https://github.com/jdalrymple/gitbeaker/issues/2258) the node requester ran on `got@11.8.3`, whose built-in retry honours `Retry-After` on `429`. When that release replaced `got` with native `fetch`, the outer backoff loop was ported across but the header-aware wait underneath it was not. This PR adds it to gitbeaker directly.

  - Closes [#3864](https://github.com/jdalrymple/gitbeaker/issues/3864)

  ### Changes:
  1. Adds `getRetryAfterDelay`, which parses `Retry-After` as either the seconds form GitLab sends or an RFC 9110 HTTP-date. Missing, non-numeric or negative values return `undefined`.
  2. Uses that delay in `defaultRequestHandler` when present, falling back to the existing `2 ** i * 250` backoff otherwise. The 10-attempt cap still counts attempts, so a long `Retry-After` is waited out in full rather than cut short.
  3. Adds unit tests for the parser and fake-timer tests confirming a `429` with `Retry-After: 30` is not refetched until 30 seconds have passed, and that backoff still applies without the header.

  The header is honoured for both retryable status codes (`429` and `502`). GitLab only documents it for `429`, but respecting it on any retryable response is harmless and matches how `got` behaved.

## 44.0.7

### Patch Changes

- chore(ci): Move production releases into their own pipeline ([#3892](https://github.com/jdalrymple/gitbeaker/pull/3892))

  ## Summary

  Production releases now run in a separate CircleCI pipeline, release-production (.circleci/release-production.yml), instead of as a job in the main pipeline.

  **Why**: npm trusted publishing identifies a CircleCI publisher by its pipeline definition. The main pipeline also builds PRs from forks, so it shouldn't be the pipeline npm trusts to publish. With this change, only release-production (and release-preview for canary/pre) can publish.

  **How it works**
  - Once every test passes on main, trigger-release-production calls the new pipeline's custom webhook with the commit it tested. No CircleCI API token is involved; the webhook can only start that one pipeline, on main.
  - The release pipeline's first step checks that the tested commit is still the latest merge on main. If another PR has merged since, it stops and leaves the release to that PR's pipeline, which releases both. This check moved from auto-release.mjs into the pipeline, so a deferred run skips the install and build.
  - Releases run one at a time (serial group), with the npm-production context.

## 44.0.6

### Patch Changes

- fix(ci): Harden the pre-release flow ([#3891](https://github.com/jdalrymple/gitbeaker/pull/3891))

  ## Summary

  Add dedicated context for pre-releases to also have them leverage a trusted-publisher configuration

## 44.0.5

### Patch Changes

- fix(security): Bump to address security alerts ([#3889](https://github.com/jdalrymple/gitbeaker/pull/3889))

  ## Summary

  Fixes the open critical and high Dependabot alerts. They all come from development tooling, so nothing that ships to users changes.

  | Alerts                                                                                                                                                                                                                                                                                                            | Package                                                                  | Pulled in by                                | Fix                                                    |
  | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------- | ------------------------------------------------------ |
  | [#241](https://github.com/jdalrymple/gitbeaker/issues/241), [#242](https://github.com/jdalrymple/gitbeaker/issues/242) (critical)                                                                                                                                                                                 | `tinypool` < 2.1.2: prototype pollution leading to remote code execution | `oxfmt@0.61.0`, which pins `tinypool@2.1.0` | `oxfmt` `^0.61.0` → `^0.78.0` (ships `tinypool@2.2.0`) |
  | [#265](https://github.com/jdalrymple/gitbeaker/issues/265), [#274](https://github.com/jdalrymple/gitbeaker/issues/274), [#277](https://github.com/jdalrymple/gitbeaker/issues/277), [#278](https://github.com/jdalrymple/gitbeaker/issues/278), [#279](https://github.com/jdalrymple/gitbeaker/issues/279) (high) | `undici` 7.x < 7.30.1: TLS validation bypass, cache poisoning, DoS       | `nx@23.3.1`, which pins `undici@7.29.0`     | `nx` `^23.1.1` → `^24.0.5` (ships `undici@7.30.1`)     |

  Also removes the `lodash`, `tar` and `undici` overrides from `.npmrc`. pnpm no longer reads overrides from `.npmrc`, so they weren't doing anything. lodash and tar are no longer in the lockfile.

  ## Additional Notes
  - nx 23 → 24 is a major version bump. `nx.json` only uses basic settings and nothing depends on `@nx/*` packages, so no migration was needed.
  - I picked nx 24.0.5 over 24.0.6 because 24.0.6 was still inside pnpm's one-day `minimumReleaseAge` window.

## 44.0.4

### Patch Changes

- fix(build): Typescript bump introduced additional build files ([#3888](https://github.com/jdalrymple/gitbeaker/pull/3888))

  ## Summary

  Previous work that bumped TS to v7 ([#3879](https://github.com/jdalrymple/gitbeaker/issues/3879)), generated a ton of build files that were not required. This should resolve that reconfiguration.

## 44.0.3

### Patch Changes

- fix: Playwright version blocked local testing ([#3887](https://github.com/jdalrymple/gitbeaker/pull/3887))

  ## Summary

  Playwright version <= 1.60 was stalling browser installation during e2e tests locally.

  See: https://github.com/microsoft/playwright/issues/41092

## 44.0.2

### Patch Changes

- fix(ci): Address minimumReleaseAge for pnpm versions coming from renovate ([#3886](https://github.com/jdalrymple/gitbeaker/pull/3886))

  ## Summary

  To address this issue in the [CI](https://app.circleci.com/pipelines/github/jdalrymple/gitbeaker/419/workflows/9a5f24bb-12cd-45cb-a615-1c9c45034536/jobs/8875):

  ```
    Error: ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION

      × installing dependencies
      ╰─▶ 1 lockfile entries failed verification:
            rate-limiter-flexible@11.4.1 was published at 2026-11-
          10T12:55:58.525Z, within the minimumReleaseAge cutoff (2026-11-
          10T04:36:06.231Z)
      help: The lockfile contains entries that the active policies reject. This
            can mean the lockfile is stale, or that someone committed a lockfile
            that bypassed the policy locally — inspect recent changes to pnpm-
            lock.yaml before trusting it. If the changes look expected, run "pnpm
            clean --lockfile" and then "pnpm install" to rebuild from a fresh
            resolution. If the fresh resolution still fails and you trust the
            affected packages, relax the policy that flagged them.
  ```

- chore(deps): update dependency rate-limiter-flexible to v11.4.1 ([#3871](https://github.com/jdalrymple/gitbeaker/pull/3871)) ([@renovate](https://github.com/apps/renovate))

  This PR contains the following updates:

  | Package                                                                                | Change                                                                                       | [Age](https://docs.renovatebot.com/merge-confidence/)                                          | [Confidence](https://docs.renovatebot.com/merge-confidence/)                                                        |
  | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
  | [rate-limiter-flexible](https://redirect.github.com/animir/node-rate-limiter-flexible) | [`11.4.0` → `11.4.1`](https://renovatebot.com/diffs/npm/rate-limiter-flexible/11.4.0/11.4.1) | ![age](https://developer.mend.io/api/mc/badges/age/npm/rate-limiter-flexible/11.4.1?slim=true) | ![confidence](https://developer.mend.io/api/mc/badges/confidence/npm/rate-limiter-flexible/11.4.0/11.4.1?slim=true) |

  ***

  ### Release Notes

  <details>
  <summary>animir/node-rate-limiter-flexible (rate-limiter-flexible)</summary>

  ### [`v11.4.1`](https://redirect.github.com/animir/node-rate-limiter-flexible/releases/tag/v11.4.1): npm: exclude llm folder with worktree

  [Compare Source](https://redirect.github.com/animir/node-rate-limiter-flexible/compare/v11.4.0...v11.4.1)

  Remove the `.claude` folder that was shipped by mistake in the npm package since 11.2.4, halving the package size.
  No code changes.

  🌤️

  </details>

  ***

  ### Configuration

  📅 **Schedule**: (in timezone America/Toronto)

  - Branch creation
    - Between 12:00 AM and 03:59 AM, only on Monday (`* 0-3 * * 1`)
  - Automerge
    - At any time (no schedule defined)

  🚦 **Automerge**: Disabled by config. Please merge this manually once you are satisfied.

  ♻ **Rebasing**: Whenever PR is behind base branch, or you tick the rebase/retry checkbox.

  🔕 **Ignore**: Close this PR and you won't be reminded about this update again.

  ***
  - [ ] <!-- rebase-check -->If you want to rebase/retry this PR, check this box

  ***

  This PR was generated by [Mend Renovate](https://mend.io/renovate/). View the [repository job log](https://developer.mend.io/github/jdalrymple/gitbeaker).
  <!--renovate-debug:eyJjcmVhdGVkSW5WZXIiOiI0NC4yMjIuNSIsInVwZGF0ZWRJblZlciI6IjQ0LjIyOC4wIiwidGFyZ2V0QnJhbmNoIjoibWFpbiIsImxhYmVscyI6W119-->

## 44.0.1

### Patch Changes

- fix(deps): update dependency chalk to v6 ([#3884](https://github.com/jdalrymple/gitbeaker/pull/3884)) ([@renovate](https://github.com/apps/renovate))

  This PR contains the following updates:

  | Package                                          | Change                                                                     | [Age](https://docs.renovatebot.com/merge-confidence/)                         | [Confidence](https://docs.renovatebot.com/merge-confidence/)                                      |
  | ------------------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
  | [chalk](https://redirect.github.com/chalk/chalk) | [`^5.6.2` → `^6.0.0`](https://renovatebot.com/diffs/npm/chalk/5.6.2/6.0.1) | ![age](https://developer.mend.io/api/mc/badges/age/npm/chalk/6.0.1?slim=true) | ![confidence](https://developer.mend.io/api/mc/badges/confidence/npm/chalk/5.6.2/6.0.1?slim=true) |

  ***

  ### Release Notes

  <details>
  <summary>chalk/chalk (chalk)</summary>

  ### [`v6.0.1`](https://redirect.github.com/chalk/chalk/releases/tag/v6.0.1)

  [Compare Source](https://redirect.github.com/chalk/chalk/compare/v6.0.0...v6.0.1)

  - Fix inconsistent coercion of two arguments [`9c93a04`](https://redirect.github.com/chalk/chalk/commit/9c93a04)

  ***

  ### [`v6.0.0`](https://redirect.github.com/chalk/chalk/releases/tag/v6.0.0)

  [Compare Source](https://redirect.github.com/chalk/chalk/compare/v5.6.2...v6.0.0)

  ##### Breaking
  - Require Node.js 22 [`8a94e0e`](https://redirect.github.com/chalk/chalk/commit/8a94e0e)

  ##### Improvements
  - Add underline styles and underline colors ([#&#8203;689](https://redirect.github.com/chalk/chalk/issues/689)) [`4c304dd`](https://redirect.github.com/chalk/chalk/commit/4c304dd)
  - Improve performance [`5729845`](https://redirect.github.com/chalk/chalk/commit/5729845) [`fa5cff2`](https://redirect.github.com/chalk/chalk/commit/fa5cff2)

  ##### Fixes
  - Treat a numeric `FORCE_COLOR` as an exact level ([#&#8203;688](https://redirect.github.com/chalk/chalk/issues/688)) [`e912931`](https://redirect.github.com/chalk/chalk/commit/e912931)
  - Downsample `ansi256()` and `bgAnsi256()` to 16 colors at level 1 ([#&#8203;687](https://redirect.github.com/chalk/chalk/issues/687)) [`ff549c5`](https://redirect.github.com/chalk/chalk/commit/ff549c5)

  ***

  </details>

  ***

  ### Configuration

  📅 **Schedule**: (in timezone America/Toronto)

  - Branch creation
    - Between 12:00 AM and 03:59 AM, only on Monday (`* 0-3 * * 1`)
  - Automerge
    - At any time (no schedule defined)

  🚦 **Automerge**: Disabled by config. Please merge this manually once you are satisfied.

  ♻ **Rebasing**: Whenever PR is behind base branch, or you tick the rebase/retry checkbox.

  🔕 **Ignore**: Close this PR and you won't be reminded about this update again.

  ***
  - [ ] <!-- rebase-check -->If you want to rebase/retry this PR, check this box

  ***

  This PR was generated by [Mend Renovate](https://mend.io/renovate/). View the [repository job log](https://developer.mend.io/github/jdalrymple/gitbeaker).
  <!--renovate-debug:eyJjcmVhdGVkSW5WZXIiOiI0NC4yMjIuNSIsInVwZGF0ZWRJblZlciI6IjQ0LjIyMi41IiwidGFyZ2V0QnJhbmNoIjoibWFpbiIsImxhYmVscyI6W119-->

## 44.0.0

### Major Changes

- feat!: Major Release v44 ([#3841](https://github.com/jdalrymple/gitbeaker/pull/3841))

  #### 🔧 Dependencies & Build Tools
  - chore(dep): Switch from eslint to oxlint ([#3839](https://github.com/jdalrymple/gitbeaker/issues/3839))
  - chore(dep): Replace tsup with tsdown ([#3837](https://github.com/jdalrymple/gitbeaker/issues/3837))
  - chore: Switch to pnpm ([#3820](https://github.com/jdalrymple/gitbeaker/issues/3820))
  - chore(dep): Migrate off of auto-it to remove lerna dep ([#3819](https://github.com/jdalrymple/gitbeaker/issues/3819))
  - chore(dep): Bump picomatch from 4.0.3 to 4.0.4 ([#3836](https://github.com/jdalrymple/gitbeaker/issues/3836))
  - chore(dep): Bump qs from 6.14.0 to 6.14.1 ([#3808](https://github.com/jdalrymple/gitbeaker/issues/3808))
  - chore(dep): switch to esm-only distributable ([#3849](https://github.com/jdalrymple/gitbeaker/issues/3849))

  #### ✨ Features
  - feat: Add support for filtering Jobs by an array of scopes ([#3827](https://github.com/jdalrymple/gitbeaker/issues/3827))
  - feat: Support inputs on pipeline creation ([#3810](https://github.com/jdalrymple/gitbeaker/issues/3810))
  - feat: JobArtifacts.downloadArchive: Add support for search_recent_successful_pipelines ([#3812](https://github.com/jdalrymple/gitbeaker/issues/3812))
  - refactor: Comprehensive API refactoring and type improvements ([#3645](https://github.com/jdalrymple/gitbeaker/issues/3645))
  - chore: Update API support to match latest Gitlab v19.0 ([#3846](https://github.com/jdalrymple/gitbeaker/issues/3846))
  - chore(dep): Migrate from jest to vitest to leverage native ESM support ([#3838](https://github.com/jdalrymple/gitbeaker/issues/3838) )

  #### 🐛 Bug Fixes
  - fix: Replace qs with picoquery ([#3822](https://github.com/jdalrymple/gitbeaker/issues/3822)) - Security improvement replacing qs dependency
  - fix: Updating picomatch and all-contributors-cli ([#3821](https://github.com/jdalrymple/gitbeaker/issues/3821))
  - fix(rest): correct exponential backoff delay from seconds to milliseconds ([#3806](https://github.com/jdalrymple/gitbeaker/issues/3806))

  #### 🔒 Security
  - security: Update latest security CVE's for lodash and udicii ([#3824](https://github.com/jdalrymple/gitbeaker/issues/3824))
  - security: Update dependencies to address security alerts ([#3799](https://github.com/jdalrymple/gitbeaker/issues/3799))

  #### 🏗️ Infrastructure & CI
  - ci: Adding dedicated codecov upload job ([#3817](https://github.com/jdalrymple/gitbeaker/issues/3817))
  - ci: Improving pipeline config ([#3816](https://github.com/jdalrymple/gitbeaker/issues/3816))
  - ci: Fix codeql-analysis branch reference from master to main ([#3813](https://github.com/jdalrymple/gitbeaker/issues/3813))

  #### 🔧 Enhancements
  - chore(types): Improve webhook reviewer type definitions ([#3803](https://github.com/jdalrymple/gitbeaker/issues/3803))
  - chore(types): Add memberEvents option to AddResourceHookOptions ([#3804](https://github.com/jdalrymple/gitbeaker/issues/3804))

## v44.0.0-pre.0 (Wed, Aug 12, 2026)

### Major Changes

- breaking: Major Release v44 ([#3841](https://github.com/jdalrymple/gitbeaker/pull/3841))

  #### 🔧 Dependencies & Build Tools
  - chore(dep): Switch from eslint to oxlint ([#3839](https://github.com/jdalrymple/gitbeaker/issues/3839))
  - chore(dep): Replace tsup with tsdown ([#3837](https://github.com/jdalrymple/gitbeaker/issues/3837))
  - chore: Switch to pnpm ([#3820](https://github.com/jdalrymple/gitbeaker/issues/3820))
  - chore(dep): Migrate off of auto-it to remove lerna dep ([#3819](https://github.com/jdalrymple/gitbeaker/issues/3819))
  - chore(dep): Bump picomatch from 4.0.3 to 4.0.4 ([#3836](https://github.com/jdalrymple/gitbeaker/issues/3836))
  - chore(dep): Bump qs from 6.14.0 to 6.14.1 ([#3808](https://github.com/jdalrymple/gitbeaker/issues/3808))
  - chore(dep): switch to esm-only distributable ([#3849](https://github.com/jdalrymple/gitbeaker/issues/3849))

  #### ✨ Features
  - feat: Add support for filtering Jobs by an array of scopes ([#3827](https://github.com/jdalrymple/gitbeaker/issues/3827))
  - feat: Support inputs on pipeline creation ([#3810](https://github.com/jdalrymple/gitbeaker/issues/3810))
  - feat: JobArtifacts.downloadArchive: Add support for search_recent_successful_pipelines ([#3812](https://github.com/jdalrymple/gitbeaker/issues/3812))
  - refactor: Comprehensive API refactoring and type improvements ([#3645](https://github.com/jdalrymple/gitbeaker/issues/3645))
  - chore: Update API support to match latest Gitlab v19.0 ([#3846](https://github.com/jdalrymple/gitbeaker/issues/3846))
  - chore(dep): Migrate from jest to vitest to leverage native ESM support ([#3838](https://github.com/jdalrymple/gitbeaker/issues/3838) )

  #### 🐛 Bug Fixes
  - fix: Replace qs with picoquery ([#3822](https://github.com/jdalrymple/gitbeaker/issues/3822)) - Security improvement replacing qs dependency
  - fix: Updating picomatch and all-contributors-cli ([#3821](https://github.com/jdalrymple/gitbeaker/issues/3821))
  - fix(rest): correct exponential backoff delay from seconds to milliseconds ([#3806](https://github.com/jdalrymple/gitbeaker/issues/3806))

  #### 🔒 Security
  - security: Update latest security CVE's for lodash and udicii ([#3824](https://github.com/jdalrymple/gitbeaker/issues/3824))
  - security: Update dependencies to address security alerts ([#3799](https://github.com/jdalrymple/gitbeaker/issues/3799))

  #### 🏗️ Infrastructure & CI
  - ci: Adding dedicated codecov upload job ([#3817](https://github.com/jdalrymple/gitbeaker/issues/3817))
  - ci: Improving pipeline config ([#3816](https://github.com/jdalrymple/gitbeaker/issues/3816))
  - ci: Fix codeql-analysis branch reference from master to main ([#3813](https://github.com/jdalrymple/gitbeaker/issues/3813))

  #### 🔧 Enhancements
  - chore(types): Improve webhook reviewer type definitions ([#3803](https://github.com/jdalrymple/gitbeaker/issues/3803))
  - chore(types): Add memberEvents option to AddResourceHookOptions ([#3804](https://github.com/jdalrymple/gitbeaker/issues/3804))

## v43.6.0 (Sun Oct 26 2025)

:tada: This release contains work from a new contributor! :tada:

Thank you, ShaoWei Teo ([@Teo-ShaoWei](https://github.com/Teo-ShaoWei)), for all your work!

#### ✨ Feature

- Add support for passing custom agents [#3716](https://github.com/jdalrymple/gitbeaker/pull/3716) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fix compilation issue due to rate-limiter-flexible [#3769](https://github.com/jdalrymple/gitbeaker/pull/3769) ([@Teo-ShaoWei](https://github.com/Teo-ShaoWei))

#### 🗃️ Typescript Definitions

- Add pagination types to MergeRequests.allPipelines [#3784](https://github.com/jdalrymple/gitbeaker/pull/3784) ([@jdalrymple](https://github.com/jdalrymple))
- Fix typing of Resource exports in @gitbeaker/rest [#3767](https://github.com/jdalrymple/gitbeaker/pull/3767) ([@jdalrymple](https://github.com/jdalrymple))

#### 🚨 Tests

- Migrate to Circle CI to improve PR cycle time [#3788](https://github.com/jdalrymple/gitbeaker/pull/3788) ([@jdalrymple](https://github.com/jdalrymple))

#### 📚 Documentation

- Add improved codecov support and further repo maintenance [#3790](https://github.com/jdalrymple/gitbeaker/pull/3790) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- ShaoWei Teo ([@Teo-ShaoWei](https://github.com/Teo-ShaoWei))

---

## v43.5.0 (Tue Sep 02 2025)

#### 🔒 Security

- Update dependencies and address security alert [#3763](https://github.com/jdalrymple/gitbeaker/pull/3763) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v43.4.0 (Thu Aug 07 2025)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@tcasebiw](https://github.com/tcasebiw), for all your work!

#### ✨ Feature

- Add support for configuring the rate limit duration [#3753](https://github.com/jdalrymple/gitbeaker/pull/3753) ([@tcasebiw](https://github.com/tcasebiw) [@jdalrymple](https://github.com/jdalrymple))

#### 🔒 Security

- Addressing security alert through updating affected packages [#3756](https://github.com/jdalrymple/gitbeaker/pull/3756) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@tcasebiw](https://github.com/tcasebiw)
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v43.0.0 (Sun Jul 13 2025)

:tada: This release contains work from a new contributor! :tada:

Thank you, Aidin Abedi ([@aidinabedi](https://github.com/aidinabedi)), for all your work!

#### ✨ Feature

- Add support for Markdown Uploads [#3737](https://github.com/jdalrymple/gitbeaker/pull/3737) ([@aidinabedi](https://github.com/aidinabedi) [@jdalrymple](https://github.com/jdalrymple))

#### 🔨 Technical Debt

- Merge branch 'chore/assets' ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Major dep update ([@jdalrymple](https://github.com/jdalrymple))
- Removing CWS from the README ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Aidin Abedi ([@aidinabedi](https://github.com/aidinabedi))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.2.0 (Sat Sep 07 2024)

#### 📚 Documentation

- Adding directory information to the package.json file to fix npm relative path resolution [#3622](https://github.com/jdalrymple/gitbeaker/pull/3622) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.1.4 (Thu Sep 05 2024)

#### 📚 Documentation

- Updating sponsors and broken logo links [#3621](https://github.com/jdalrymple/gitbeaker/pull/3621) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.1.0 (Mon Jul 08 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@michael-smt](https://github.com/michael-smt), for all your work!

#### ✨ Feature

- Remove token requirement to support access without authentication [#3588](https://github.com/jdalrymple/gitbeaker/pull/3588) ([@michael-smt](https://github.com/michael-smt))

#### 🚑 Hot Fix

- Updating minimum node version and JSON assert keyword [#3592](https://github.com/jdalrymple/gitbeaker/pull/3592) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Minor dependency changes ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@michael-smt](https://github.com/michael-smt)
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.34.3 (Tue Feb 20 2024)

#### 🔨 Technical Debt

- Removing native support for rejectUnauthorized - Suggest nodejs env NODE_TLS_REJECT_UNAUTHORIZED=0 instead [#3540](https://github.com/jdalrymple/gitbeaker/pull/3540) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.33.1 (Mon Jan 29 2024)

#### 🔨 Technical Debt

- CI/CD Re-organization and Optimization [#3515](https://github.com/jdalrymple/gitbeaker/pull/3515) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.32.0 (Tue Jan 23 2024)

#### 🐛 Bug Fix

- Updating Gitbeaker Error typings [#3513](https://github.com/jdalrymple/gitbeaker/pull/3513) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.30.0 (Wed Jan 17 2024)

#### 🐛 Bug Fix

- Update rate limit feature to be more browser freindly [#3428](https://github.com/jdalrymple/gitbeaker/pull/3428) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.28.0 (Sun Dec 31 2023)

#### 📚 Documentation

- Updating sponsors header [#3504](https://github.com/jdalrymple/gitbeaker/pull/3504) ([@jdalrymple](https://github.com/jdalrymple))
- Updating badges [#3502](https://github.com/jdalrymple/gitbeaker/pull/3502) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.27.1 (Tue Dec 26 2023)

#### 🔨 Technical Debt

- Add explicit error types for easier debugging [#3496](https://github.com/jdalrymple/gitbeaker/pull/3496) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.25.1 (Sat Dec 09 2023)

#### ↕️ Dependencies

- Updating all package deps [#3483](https://github.com/jdalrymple/gitbeaker/pull/3483) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.24.0 (Fri Nov 17 2023)

#### ↕️ Dependencies

- Dependencies [#3457](https://github.com/jdalrymple/gitbeaker/pull/3457) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Merge branch 'docs/updating-readme' into main ([@jdalrymple](https://github.com/jdalrymple))
- Updating contributors settings and the readme image url ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.23.0 (Thu Nov 16 2023)

#### 🐛 Bug Fix

- Fix typing on Project.show methods [#3456](https://github.com/jdalrymple/gitbeaker/pull/3456) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.21.1 (Sat Oct 21 2023)

#### ↕️ Dependencies

- Updating all dependencies to their latest supported versions [#3441](https://github.com/jdalrymple/gitbeaker/pull/3441) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.21.0 (Sat Oct 21 2023)

#### ✨ Feature

- Add support for Service Accounts API [#3438](https://github.com/jdalrymple/gitbeaker/pull/3438) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Add approvals property to Deployments Schema [#3439](https://github.com/jdalrymple/gitbeaker/pull/3439) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.19.0 (Sat Oct 07 2023)

#### ✨ Feature

- Support for endpoint rate limits [#3426](https://github.com/jdalrymple/gitbeaker/pull/3426) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.18.0 (Wed Oct 04 2023)

#### 🐛 Bug Fix

- Improve docs to highlight supported APIs [#3423](https://github.com/jdalrymple/gitbeaker/pull/3423) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.10.3 (Tue Aug 08 2023)

#### 🔨 Technical Debt

- Embedding the request options normalization [#3374](https://github.com/jdalrymple/gitbeaker/pull/3374) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.6.0 (Wed Jul 12 2023)

#### ↕️ Dependencies

- Dependency updates [#3341](https://github.com/jdalrymple/gitbeaker/pull/3341) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.2.0 (Mon Jun 26 2023)

#### ✨ Feature

- Support defered token retrieval [#3317](https://github.com/jdalrymple/gitbeaker/pull/3317) ([@jdalrymple](https://github.com/jdalrymple))

#### ↕️ Dependencies

- Batch dependency update [#3325](https://github.com/jdalrymple/gitbeaker/pull/3325) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.1.1 (Mon Jun 26 2023)

#### 🔨 Technical Debt

- Include request in error cause [#3309](https://github.com/jdalrymple/gitbeaker/pull/3309) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.10.0 (Fri Jun 02 2023)

#### 📚 Documentation

- Updating FAQ broken link [#3291](https://github.com/jdalrymple/gitbeaker/pull/3291) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.8.0 (Mon May 22 2023)

#### ✨ Feature

- Add support for a query timeout [#3271](https://github.com/jdalrymple/gitbeaker/pull/3271) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.3.0 (Sat May 06 2023)

#### ↕️ Dependencies

- Bump @types/node from 18.16.2 to 20.0.0 [#3242](https://github.com/jdalrymple/gitbeaker/pull/3242) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 1

- [@dependabot[bot]](https://github.com/dependabot[bot])

---

## v38.2.0 (Fri May 05 2023)

#### 📚 Documentation

- Remove usage of skypack for esm.sh [#3241](https://github.com/jdalrymple/gitbeaker/pull/3241) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.1.1 (Wed May 03 2023)

#### 📚 Documentation

- Update sponsors list [#3235](https://github.com/jdalrymple/gitbeaker/pull/3235) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.0.0 (Sat Apr 29 2023)

#### 💥 Breaking Change

- v37 Release Housekeeping - Part 2 [#3226](https://github.com/jdalrymple/gitbeaker/pull/3226) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v37.1.0 (Thu Apr 27 2023)

#### 🚑 Hot Fix

- v37 Release Housekeeping [#3222](https://github.com/jdalrymple/gitbeaker/pull/3222) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v37.0.0 (Wed Apr 26 2023)

#### 💥 Breaking Change

- Major Release v36.0.0 - Improved Typing, and API support (16.0) [#2258](https://github.com/jdalrymple/gitbeaker/pull/2258) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v35.8.0 (Wed Nov 16 2022)

#### 🔩 Dependency Updates

- Bump @types/node from 17.0.15 to 18.0.3 [#2586](https://github.com/jdalrymple/gitbeaker/pull/2586) ([@dependabot[bot]](https://github.com/dependabot[bot]))
- Bump jest-extended from 1.2.0 to 3.0.0 [#2590](https://github.com/jdalrymple/gitbeaker/pull/2590) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 1

- [@dependabot[bot]](https://github.com/dependabot[bot])

---

## v35.6.1 (Mon Jul 11 2022)

:tada: This release contains work from a new contributor! :tada:

Thank you, Jeff Bacon ([@thesuavehog](https://github.com/thesuavehog)), for all your work!

#### 🐛 Bug Fix

- fixes #2545 - compile error in RequesterUtils [#2546](https://github.com/jdalrymple/gitbeaker/pull/2546) ([@thesuavehog](https://github.com/thesuavehog))

#### Authors: 1

- Jeff Bacon ([@thesuavehog](https://github.com/thesuavehog))

---

## v35.3.0 (Sat Feb 05 2022)

#### 🐛 Bug Fix

- Set the minimum supported node version [#2353](https://github.com/jdalrymple/gitbeaker/pull/2353) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v35.2.0 (Sat Feb 05 2022)

#### ⚠️ Pushed to `master`

- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/rollup-2.61.1' ([@jdalrymple](https://github.com/jdalrymple))
- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/qs-6.10.2' ([@jdalrymple](https://github.com/jdalrymple))
- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/packages/requester-utils/types/node-17.0.0' ([@jdalrymple](https://github.com/jdalrymple))
- Bump @types/node from 16.11.14 to 17.0.0 in /packages/requester-utils ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### 🔩 Dependency Updates

- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/jest-27.4.5' [#2287](https://github.com/jdalrymple/gitbeaker/pull/2287) ([@jdalrymple](https://github.com/jdalrymple))
- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/auto-10.32.5' [#2288](https://github.com/jdalrymple/gitbeaker/pull/2288) ([@jdalrymple](https://github.com/jdalrymple))
- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/prettier-2.5.1' [#2261](https://github.com/jdalrymple/gitbeaker/pull/2261) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v34.7.0 (Tue Nov 30 2021)

#### 🔩 Dependency Updates

- Bump rollup-plugin-typescript2 from 0.30.0 to 0.31.1 [#2229](https://github.com/jdalrymple/gitbeaker/pull/2229) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 1

- [@dependabot[bot]](https://github.com/dependabot[bot])

---

## v34.3.0 (Sun Oct 17 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, nilennoct ([@nilennoct](https://github.com/nilennoct)), for all your work!

#### 🐛 Bug Fix

- Fix the typing for the supported links functions [#2154](https://github.com/jdalrymple/gitbeaker/pull/2154) ([@jdalrymple](https://github.com/jdalrymple))
- Fix a query formatting issue [#2142](https://github.com/jdalrymple/gitbeaker/pull/2142) ([@nilennoct](https://github.com/nilennoct) [@jdalrymple](https://github.com/jdalrymple))
- Circleci editor/circleci project setup [#2124](https://github.com/jdalrymple/gitbeaker/pull/2124) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Bump jest-extended from 0.11.5 to 1.0.0 in /packages/requester-utils [#2138](https://github.com/jdalrymple/gitbeaker/pull/2138) ([@dependabot[bot]](https://github.com/dependabot[bot]) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- nilennoct ([@nilennoct](https://github.com/nilennoct))

---

## v34.1.0 (Sat Sep 04 2021)

#### 🐛 Bug Fix

- Fixing stringify of hash arguments [#2057](https://github.com/jdalrymple/gitbeaker/pull/2057) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v31.1.0 (Tue Jul 27 2021)

#### 🔩 Dependency Updates

- Bump @types/node from 15.14.0 to 16.0.0 [#1914](https://github.com/jdalrymple/gitbeaker/pull/1914) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 1

- [@dependabot[bot]](https://github.com/dependabot[bot])

---

## v31.0.0 (Mon Jul 05 2021)

#### 💥 Breaking Change

- Expose typing to consumer and remove export complexity [#1818](https://github.com/jdalrymple/gitbeaker/pull/1818) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v29.3.0 (Mon Jun 07 2021)

#### 🐛 Bug Fix

- Revert build system changes [#1851](https://github.com/jdalrymple/gitbeaker/pull/1851) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v29.2.4 (Sun May 30 2021)

#### 🐛 Bug Fix

- Updating browser build and testing [#1780](https://github.com/jdalrymple/gitbeaker/pull/1780) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v29.2.2 (Sat May 29 2021)

#### ⚠️ Pushed to `master`

- Merge remote-tracking branch 'origin/master' ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v29.2.1 (Sat May 29 2021)

#### 🔩 Dependency Updates

- Bump ts-node from 9.1.1 to 10.0.0 [#1798](https://github.com/jdalrymple/gitbeaker/pull/1798) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 1

- [@dependabot[bot]](https://github.com/dependabot[bot])

---

## v29.2.0 (Tue May 18 2021)

#### 🔩 Dependency Updates

- Updating all dependencies [#1775](https://github.com/jdalrymple/gitbeaker/pull/1775) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v29.0.0 (Fri May 14 2021)

#### 💥 Breaking Change

- Update service typing and peripheral endpoints [#1768](https://github.com/jdalrymple/gitbeaker/pull/1768) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v28.4.0 (Tue May 04 2021)

#### 🔩 Dependency Updates

- chore(deps-dev): bump @types/node from 14.14.41 to 15.0.1 [#1719](https://github.com/jdalrymple/gitbeaker/pull/1719) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])

---

## v28.2.0 (Sat Mar 20 2021)

#### 🔩 Dependency Updates

- chore(deps): bump query-string from 6.14.1 to 7.0.0 [#1628](https://github.com/jdalrymple/gitbeaker/pull/1628) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])

---

## v28.1.0 (Sun Mar 14 2021)

#### 🐛 Bug Fix

- Package updates to fix build pipeline \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- chore(deps): bump form-data from 3.0.0 to 4.0.0 [#1558](https://github.com/jdalrymple/gitbeaker/pull/1558) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 2

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## vnull (Sun Jan 03 2021)

#### 🐛 Bug Fix

- Removing debug message \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `master`

- Merge remote-tracking branch 'origin/master' ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v28.0.0 (Mon Dec 28 2020)

#### 💥 Breaking Change

- Replacing BaseService 'url' constructor argument with 'prefixUrl' for clarity [#1412](https://github.com/jdalrymple/gitbeaker/pull/1412) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fixing incorrect scoping of the createRequesterFn function [#1413](https://github.com/jdalrymple/gitbeaker/pull/1413) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v27.0.0 (Fri Dec 18 2020)

#### 💥 Breaking Change

- Removed circular references [#1387](https://github.com/jdalrymple/gitbeaker/pull/1387) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v26.0.0 (Sun Dec 06 2020)

#### 💥 Breaking Change

- Export the APIMap through a compile-time replacement [#1352](https://github.com/jdalrymple/gitbeaker/pull/1352) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v25.5.0 (Sun Nov 29 2020)

#### 🔩 Dependency Updates

- chore(deps-dev): bump rollup-plugin-typescript2 from 0.28.0 to 0.29.0 [#1324](https://github.com/jdalrymple/gitbeaker/pull/1324) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])

---

## v25.1.0 (Tue Oct 20 2020)

#### 🔩 Dependency Updates

- chore(deps-dev): bump rollup-plugin-typescript2 from 0.27.3 to 0.28.0 [#1248](https://github.com/jdalrymple/gitbeaker/pull/1248) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])

---

## v24.2.0 (Tue Oct 13 2020)

#### 🐛 Bug Fix

- Handling nesting of not query parameter [#1223](https://github.com/jdalrymple/gitbeaker/pull/1223) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.7.0 (Tue Sep 29 2020)

#### 🐛 Bug Fix

- Updating changelog \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.6.0 (Mon Sep 28 2020)

#### 🚀 Enhancement

- Restructuring the requester utils and update the related typings [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@jdalrymple](https://github.com/jdalrymple))
- Updating terser usage to be only on the browser release [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- chore(deps-dev): bump typescript from 3.9.7 to 4.0.3 [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))
- chore(deps-dev): bump rollup-plugin-terser from 6.1.0 to 7.0.0 [#1058](https://github.com/jdalrymple/gitbeaker/pull/1058) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Max Wittig ([@max-wittig](https://github.com/max-wittig))

---

## v23.5.0 (Sun Aug 09 2020)

#### 🐛 Bug Fix

- Fixing check for FormData [#1056](https://github.com/jdalrymple/gitbeaker/pull/1056) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.4.0 (Sun Jul 12 2020)

#### 🐛 Bug Fix

- Updating min node version supported [#957](https://github.com/jdalrymple/gitbeaker/pull/957) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.1.0 (Wed Jul 08 2020)

#### 🐛 Bug Fix

- Fixing up the Type exports for all the distributed libraries [#795](https://github.com/jdalrymple/gitbeaker/pull/795) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v22.0.0 (Sat Jun 20 2020)

#### 💥 Breaking Change

- Reach > 90% coverage and add Integration Testing [#709](https://github.com/jdalrymple/gitbeaker/pull/709) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.7.0 (Tue Jun 16 2020)

#### 🐛 Bug Fix

- Fixing extendClass function to properly handle custom configuration passed to constructor [#896](https://github.com/jdalrymple/gitbeaker/pull/896) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.6.0 (Tue Jun 16 2020)

#### 🐛 Bug Fix

- Removal of esinterlop to prefer namespace imports over default exports [#893](https://github.com/jdalrymple/gitbeaker/pull/893) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.4.0 (Sun Jun 14 2020)

#### 🐛 Bug Fix

- Adding more tests and adjusting Form Data import [#887](https://github.com/jdalrymple/gitbeaker/pull/887) ([@jdalrymple](https://github.com/jdalrymple))
- Updating Changelog.md \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.3.0 (Sun Jun 14 2020)

#### 🐛 Bug Fix

- Bump version to: 21.3.0 \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.2.0 (Sun Jun 14 2020)

#### 🐛 Bug Fix

- Fixing package versions \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.0.1 (Fri Jun 12 2020)

#### 👷🏼‍♀️ Technical Debt

- Remove Gitlab Instance dependency for CLI tests [#883](https://github.com/jdalrymple/gitbeaker/pull/883) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v19.6.0 (Sat May 16 2020)

#### 🔩 Dependencies

- chore(deps-dev): bump @types/node from 13.13.5 to 14.0.1 [#790](https://github.com/jdalrymple/gitbeaker/pull/790) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])

---

## v19.3.0 (Fri May 01 2020)

#### 🐛 Bug Fix

- Fixing types field to utils and browser package.json [#742](https://github.com/jdalrymple/gitbeaker/pull/742) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v19.0.0 (Thu Apr 23 2020)

#### 💥 Breaking Change

- Adding CLI Integration Tests and Preferring named exports [#711](https://github.com/jdalrymple/gitbeaker/pull/711) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v18.2.0 (Wed Apr 22 2020)

#### 🐛 Bug Fix

- Updating agent property based on new changes in Got [#712](https://github.com/jdalrymple/gitbeaker/pull/712) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v18.1.0 (Wed Apr 22 2020)

#### 🚀 Enhancement

- Adding integration tests for the browser usage [#697](https://github.com/jdalrymple/gitbeaker/pull/697) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v18.0.0 (Tue Apr 21 2020)

#### 🐛 Bug Fix

- Testing with verbose logs ([@jdalrymple](https://github.com/jdalrymple))
- docs: Updating README badges ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v17.0.2 (Sun Apr 19 2020)

#### 🔩 Dependencies

- chore(deps-dev): bump rollup-plugin-typescript2 from 0.26.0 to 0.27.0 [#654](https://github.com/jdalrymple/gitbeaker/pull/654) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
