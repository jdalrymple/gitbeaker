# @gitbeaker/core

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.2.4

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.2.3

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.2.2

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.2.1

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.2.0

## 44.1.10

### Patch Changes

- fix(types): Type repository search refs ([#3911](https://github.com/jdalrymple/gitbeaker/pull/3911))

  Search.all has no explicit ref option for repository searches. This adds ref?: string to the blobs, commits, and wiki_blobs overloads, matching the [GitLab project search API](https://docs.gitlab.com/api/search/#search-a-project), and documents a branch search example.

  The existing generic search parameters already forward ref at runtime; this change makes the option discoverable and checks its type. Regression tests cover branch and tag forwarding for all three scopes, reject numeric refs during type checking, and preserve the result types.

  Fixes [#3860](https://github.com/jdalrymple/gitbeaker/issues/3860)
  Relates [#3862](https://github.com/jdalrymple/gitbeaker/issues/3862)

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.10

## 44.1.9

### Patch Changes

- chore(ci): Post Codecov coverage without waiting for CI to finish ([#3909](https://github.com/jdalrymple/gitbeaker/pull/3909))
- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.9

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.8

## 44.1.7

### Patch Changes

- chore(release): Make the tests scope a non-release scope ([#3905](https://github.com/jdalrymple/gitbeaker/pull/3905))
- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.7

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.6

## 44.1.5

### Patch Changes

- fix: Seperate our e2e testing branch and update READMEs ([#3897](https://github.com/jdalrymple/gitbeaker/pull/3897))

  ## Summary
  - Readme's have been outdated for a while, using the wrong badges for example
  - e2e tests on main pointing to a PR, but this would set the wrong status on the main branch pipeline. Instead, move the tests to a dedicated pipeline and branch to keep the status consistent

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.5

## 44.1.4

### Patch Changes

- fix: `Projects.edit` incorrectly nested its body parameter ([#3896](https://github.com/jdalrymple/gitbeaker/pull/3896))

  fixes [#3895](https://github.com/jdalrymple/gitbeaker/issues/3895)

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.4

## 44.1.3

### Patch Changes

- fix(ci): Restricting the scopes of the gcp service account ([#3894](https://github.com/jdalrymple/gitbeaker/pull/3894))
- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.3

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.2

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.1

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

### Patch Changes

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.1.0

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.7

## 44.0.6

### Patch Changes

- fix(ci): Harden the pre-release flow ([#3891](https://github.com/jdalrymple/gitbeaker/pull/3891))

  ## Summary

  Add dedicated context for pre-releases to also have them leverage a trusted-publisher configuration

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.6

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.5

## 44.0.4

### Patch Changes

- fix(build): Typescript bump introduced additional build files ([#3888](https://github.com/jdalrymple/gitbeaker/pull/3888))

  ## Summary

  Previous work that bumped TS to v7 ([#3879](https://github.com/jdalrymple/gitbeaker/issues/3879)), generated a ton of build files that were not required. This should resolve that reconfiguration.

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.4

## 44.0.3

### Patch Changes

- fix: Playwright version blocked local testing ([#3887](https://github.com/jdalrymple/gitbeaker/pull/3887))

  ## Summary

  Playwright version <= 1.60 was stalling browser installation during e2e tests locally.

  See: https://github.com/microsoft/playwright/issues/41092

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.3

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.2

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

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.1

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

### Patch Changes

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.0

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

### Patch Changes

- Updated dependencies []:
  - @gitbeaker/requester-utils@44.0.0-pre.0

## v43.8.0 (Sat Nov 01 2025)

:tada: This release contains work from a new contributor! :tada:

Thank you, Matěj Smíšek ([@matejsmisek](https://github.com/matejsmisek)), for all your work!

#### ✨ Feature

- Add "reviewers" sub-resource for MergeRequests resource [#3796](https://github.com/jdalrymple/gitbeaker/pull/3796) (matej.smisek@shipmonk.com [@matejsmisek](https://github.com/matejsmisek))

#### Authors: 2

- Matěj Smíšek ([@matejsmisek](https://github.com/matejsmisek))
- Matej Smisek (matej.smisek@shipmonk.com)

---

## v43.7.0 (Sun Oct 26 2025)

#### 🐛 Bug Fix

- Fix Discussions addNote function arguments [#3792](https://github.com/jdalrymple/gitbeaker/pull/3792) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- fix: return type of "MergeRequests.allPipelines" is "PipelineSchema[]" [#3794](https://github.com/jdalrymple/gitbeaker/pull/3794) ([@danielrentz](https://github.com/danielrentz))

#### Authors: 2

- Daniel Rentz ([@danielrentz](https://github.com/danielrentz))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v43.6.0 (Sun Oct 26 2025)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: null[@fabb](https://github.com/fabb)

:heart: Daniel Rentz ([@danielrentz](https://github.com/danielrentz))

#### ✨ Feature

- Add support for passing custom agents [#3716](https://github.com/jdalrymple/gitbeaker/pull/3716) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- Add pagination types to MergeRequests.allPipelines [#3784](https://github.com/jdalrymple/gitbeaker/pull/3784) ([@jdalrymple](https://github.com/jdalrymple))
- Add discussion_id to WebhookBaseNoteEventSchema [#3775](https://github.com/jdalrymple/gitbeaker/pull/3775) ([@fabb](https://github.com/fabb))
- Add missing query parameters "archived", "active" to Groups|Projects.all [#3778](https://github.com/jdalrymple/gitbeaker/pull/3778) ([@danielrentz](https://github.com/danielrentz))
- Add missing "null" type for response properties [#3780](https://github.com/jdalrymple/gitbeaker/pull/3780) ([@danielrentz](https://github.com/danielrentz))

#### 📚 Documentation

- Add improved codecov support and further repo maintenance [#3790](https://github.com/jdalrymple/gitbeaker/pull/3790) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- [@fabb](https://github.com/fabb)
- Daniel Rentz ([@danielrentz](https://github.com/danielrentz))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v43.5.0 (Tue Sep 02 2025)

#### ✨ Feature

- Add support for EpicStateEvents [#3757](https://github.com/jdalrymple/gitbeaker/pull/3757) ([@Suhas-Kalagotla](https://github.com/Suhas-Kalagotla))

#### 🔒 Security

- Update dependencies and address security alert [#3763](https://github.com/jdalrymple/gitbeaker/pull/3763) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- Add ciDeletePipeLineInSeconds to CreateProjectOptions [#3758](https://github.com/jdalrymple/gitbeaker/pull/3758) ([@Suhas-Kalagotla](https://github.com/Suhas-Kalagotla))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Suhas Kalagotla ([@Suhas-Kalagotla](https://github.com/Suhas-Kalagotla))

---

## v43.4.0 (Thu Aug 07 2025)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Suhas Kalagotla ([@Suhas-Kalagotla](https://github.com/Suhas-Kalagotla))

:heart: Cody Hutchins ([@cody-hutchins](https://github.com/cody-hutchins))

:heart: Florian Imdahl ([@ffflorian](https://github.com/ffflorian))

#### ✨ Feature

- Adding support for Commit sequences [#3755](https://github.com/jdalrymple/gitbeaker/pull/3755) ([@jdalrymple](https://github.com/jdalrymple))
- Add support for MergeRequestStateEvents [#3754](https://github.com/jdalrymple/gitbeaker/pull/3754) ([@Suhas-Kalagotla](https://github.com/Suhas-Kalagotla) [@jdalrymple](https://github.com/jdalrymple))
- Add missing function definitions for Markdown Uploads [#3742](https://github.com/jdalrymple/gitbeaker/pull/3742) (chutchins@teamraft.com [@jdalrymple](https://github.com/jdalrymple))

#### 🔒 Security

- Addressing security alert through updating affected packages [#3756](https://github.com/jdalrymple/gitbeaker/pull/3756) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- fix(core): Rename projectId to groupId in types [#3749](https://github.com/jdalrymple/gitbeaker/pull/3749) ([@ffflorian](https://github.com/ffflorian))

#### 📚 Documentation

- docs: Renamed Gitlab to GitLab [#3750](https://github.com/jdalrymple/gitbeaker/pull/3750) ([@ffflorian](https://github.com/ffflorian) [@jdalrymple](https://github.com/jdalrymple))
- docs: Remove 'ee' from URLs [#3751](https://github.com/jdalrymple/gitbeaker/pull/3751) ([@ffflorian](https://github.com/ffflorian))

#### Authors: 4

- Cody Hutchins ([@cody-hutchins](https://github.com/cody-hutchins))
- Florian Imdahl ([@ffflorian](https://github.com/ffflorian))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Suhas Kalagotla ([@Suhas-Kalagotla](https://github.com/Suhas-Kalagotla))

---

## v43.3.0 (Sat Jul 19 2025)

#### 🐛 Bug Fix

- fix: Parsing param names from functions with destructured params was not working correctly [#3746](https://github.com/jdalrymple/gitbeaker/pull/3746) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- types: Adding upcoming_release to Project Release type [#3745](https://github.com/jdalrymple/gitbeaker/pull/3745) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v43.1.0 (Sat Jul 19 2025)

#### 🐛 Bug Fix

- fix: Mapping export is incorrectly generating argument lists [#3743](https://github.com/jdalrymple/gitbeaker/pull/3743) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v43.0.0 (Sun Jul 13 2025)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Aidin Abedi ([@aidinabedi](https://github.com/aidinabedi))

:heart: Jiahao Guo ([@frantic1048](https://github.com/frantic1048))

:heart: Damien Lajarretie ([@dlajarretie](https://github.com/dlajarretie))

:heart: Kay W. ([@kayw-geek](https://github.com/kayw-geek))

#### ✨ Feature

- Add support for Markdown Uploads [#3737](https://github.com/jdalrymple/gitbeaker/pull/3737) ([@aidinabedi](https://github.com/aidinabedi) [@jdalrymple](https://github.com/jdalrymple))
- Formatting [#3717](https://github.com/jdalrymple/gitbeaker/pull/3717) ([@jdalrymple](https://github.com/jdalrymple))
- Adding support for getting the latest pipeline [#3717](https://github.com/jdalrymple/gitbeaker/pull/3717) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Updating variable names, and adding tests [#3715](https://github.com/jdalrymple/gitbeaker/pull/3715) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔨 Technical Debt

- Merge branch 'chore/assets' ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- Fix includeDivergedCommitsCount Type Definition [#3732](https://github.com/jdalrymple/gitbeaker/pull/3732) ([@liby](https://github.com/liby))
- Set merge request `description` type to nullable [#3733](https://github.com/jdalrymple/gitbeaker/pull/3733) ([@frantic1048](https://github.com/frantic1048))
- Move maxPages under BasePaginationRequestOptions [#3736](https://github.com/jdalrymple/gitbeaker/pull/3736) ([@dlajarretie](https://github.com/dlajarretie))
- Update AcceptMergeRequestOptions type definition [#3734](https://github.com/jdalrymple/gitbeaker/pull/3734) ([@liby](https://github.com/liby) [@jdalrymple](https://github.com/jdalrymple))
- Updating test typing [#3739](https://github.com/jdalrymple/gitbeaker/pull/3739) ([@jdalrymple](https://github.com/jdalrymple))
- feat: Support pagination on runner jobs [#3739](https://github.com/jdalrymple/gitbeaker/pull/3739) ([@sandercox](https://github.com/sandercox))
- Add missing `detailed_status` field to WebhookPipelineEventSchema [#3729](https://github.com/jdalrymple/gitbeaker/pull/3729) ([@kayw-geek](https://github.com/kayw-geek))
- Update `WebhookEmojiEventSchema` to include `merge_request` attribute [#3725](https://github.com/jdalrymple/gitbeaker/pull/3725) ([@liby](https://github.com/liby))
- Adding expires_at to the rotate method of the AccessToken resources [#3714](https://github.com/jdalrymple/gitbeaker/pull/3714) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Major dep update ([@jdalrymple](https://github.com/jdalrymple))
- Removing CWS from the README ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 7

- Aidin Abedi ([@aidinabedi](https://github.com/aidinabedi))
- Bryan Lee ([@liby](https://github.com/liby))
- Damien Lajarretie ([@dlajarretie](https://github.com/dlajarretie))
- Jiahao Guo ([@frantic1048](https://github.com/frantic1048))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Kay W. ([@kayw-geek](https://github.com/kayw-geek))
- Sander Cox ([@sandercox](https://github.com/sandercox))

---

## v42.5.0 (Sat Apr 26 2025)

#### ✨ Feature

- Updating Gitlab export [#3711](https://github.com/jdalrymple/gitbeaker/pull/3711) ([@jdalrymple](https://github.com/jdalrymple))
- Linting [#3711](https://github.com/jdalrymple/gitbeaker/pull/3711) ([@jdalrymple](https://github.com/jdalrymple))
- Add Terraform State API [#3711](https://github.com/jdalrymple/gitbeaker/pull/3711) ([@zk-kb4](https://github.com/zk-kb4))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Zack ([@zk-kb4](https://github.com/zk-kb4))

---

## v42.4.1 (Thu Apr 24 2025)

#### 🗃️ Typescript Definitions

- Update EnvironmentSchema with additional fields [#3713](https://github.com/jdalrymple/gitbeaker/pull/3713) ([@liby](https://github.com/liby))

#### Authors: 1

- Bryan Lee ([@liby](https://github.com/liby))

---

## v42.4.0 (Mon Apr 21 2025)

#### 🐛 Bug Fix

- Add comprehensive unit tests for endpoint utility [#3708](https://github.com/jdalrymple/gitbeaker/pull/3708) ([@liby](https://github.com/liby))
- Add RawPathSegment class to preserve slashes in API paths [#3708](https://github.com/jdalrymple/gitbeaker/pull/3708) ([@liby](https://github.com/liby))

#### Authors: 1

- Bryan Lee ([@liby](https://github.com/liby))

---

## v42.3.0 (Mon Apr 21 2025)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Zack ([@zk-kb4](https://github.com/zk-kb4))

:heart: Bryan Lee ([@liby](https://github.com/liby))

#### ✨ Feature

- Update packages/core/test/unit/resources/Projects.ts [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@jdalrymple](https://github.com/jdalrymple))
- Update packages/core/src/resources/Projects.ts [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@jdalrymple](https://github.com/jdalrymple))
- fix linter errors [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@zk-kb4](https://github.com/zk-kb4))
- revert version numbers back [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@zk-kb4](https://github.com/zk-kb4))
- remove wrong attribute [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@zk-kb4](https://github.com/zk-kb4))
- fix test call [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@zk-kb4](https://github.com/zk-kb4))
- fix invalid get call [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@zk-kb4](https://github.com/zk-kb4))
- Add invited_groups API request for projects [#3710](https://github.com/jdalrymple/gitbeaker/pull/3710) ([@zk-kb4](https://github.com/zk-kb4))

#### 🗃️ Typescript Definitions

- Adding `assignees` to changes of the `MergeRequestWebhookEvent.changes` [#3706](https://github.com/jdalrymple/gitbeaker/pull/3706) ([@liby](https://github.com/liby))

#### Authors: 3

- Bryan Lee ([@liby](https://github.com/liby))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Zack ([@zk-kb4](https://github.com/zk-kb4))

---

## v42.2.0 (Mon Mar 24 2025)

:tada: This release contains work from a new contributor! :tada:

Thank you, Lucas ([@cz-lucas](https://github.com/cz-lucas)), for all your work!

#### 🐛 Bug Fix

- Allow using falsey values in isForm requests [#3702](https://github.com/jdalrymple/gitbeaker/pull/3702) ([@Scrumplex](https://github.com/Scrumplex) [@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- Added masked_and_hidden option to the ProjectVariables [#3701](https://github.com/jdalrymple/gitbeaker/pull/3701) ([@cz-lucas](https://github.com/cz-lucas))
- Make offset pagination for listing all CI Pipelines explicit [#3694](https://github.com/jdalrymple/gitbeaker/pull/3694) ([@jdalrymple](https://github.com/jdalrymple))
- Remove filtering options from the Commit.mergeRequests function [#3698](https://github.com/jdalrymple/gitbeaker/pull/3698) ([@jdalrymple](https://github.com/jdalrymple))
- Support ci_pipeline_variables_minimum_override_role in the Projects API [#3696](https://github.com/jdalrymple/gitbeaker/pull/3696) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing typo in CreateAndEditPushRuleOptions [#3697](https://github.com/jdalrymple/gitbeaker/pull/3697) ([@jdalrymple](https://github.com/jdalrymple))
- Make an Issues milestone property optional [#3695](https://github.com/jdalrymple/gitbeaker/pull/3695) ([@jdalrymple](https://github.com/jdalrymple))
- Adding missing Id attribute to the WebhookUserSchema [#3693](https://github.com/jdalrymple/gitbeaker/pull/3693) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Lucas ([@cz-lucas](https://github.com/cz-lucas))
- Sefa Eyeoglu ([@Scrumplex](https://github.com/Scrumplex))

---

## v42.1.0 (Mon Jan 20 2025)

:tada: This release contains work from a new contributor! :tada:

Thank you, Marco ([@Sephyr0s](https://github.com/Sephyr0s)), for all your work!

#### 🐛 Bug Fix

- Fixing ProjectProtectedEnvironments using correct api [#3678](https://github.com/jdalrymple/gitbeaker/pull/3678) (marco.vermeulen@leaseplan.com [@Sephyr0s](https://github.com/Sephyr0s))

#### Authors: 2

- Marco ([@Sephyr0s](https://github.com/Sephyr0s))
- Marco Vermeulen (External) (marco.vermeulen@leaseplan.com)

---

## v42.0.2 (Thu Jan 02 2025)

#### 🗃️ Typescript Definitions

- Remove unsupported `MergeRequest.create` option `reviewerId` [#3673](https://github.com/jdalrymple/gitbeaker/pull/3673) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v42.0.1 (Tue Dec 31 2024)

#### 🗃️ Typescript Definitions

- Updating `DeployTokens.create` to return the `token` [#3672](https://github.com/jdalrymple/gitbeaker/pull/3672) ([@jdalrymple](https://github.com/jdalrymple))
- Adding `reviewers` to changes of the MergeRequestWebhookEvent [#3671](https://github.com/jdalrymple/gitbeaker/pull/3671) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v42.0.0 (Tue Dec 31 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Talysson de Oliveira Cassiano ([@talyssonoc](https://github.com/talyssonoc)), for all your work!

#### 💥 Breaking Change

- Accept username in ProjectMembers#add [#3666](https://github.com/jdalrymple/gitbeaker/pull/3666) ([@talyssonoc](https://github.com/talyssonoc) [@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Updating endpoint for Job Token Scopes support [#3669](https://github.com/jdalrymple/gitbeaker/pull/3669) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- Add the `internal` option to `MergeRequestNotes.create` [#3670](https://github.com/jdalrymple/gitbeaker/pull/3670) ([@jdalrymple](https://github.com/jdalrymple))
- Updating orderBy options for the Tags API [#3668](https://github.com/jdalrymple/gitbeaker/pull/3668) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Talysson de Oliveira Cassiano ([@talyssonoc](https://github.com/talyssonoc))

---

## v41.3.0 (Sun Nov 24 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Giannis Kepas ([@Retr0-01](https://github.com/Retr0-01)), for all your work!

#### 🐛 Bug Fix

- Use correct HTTP method on AccessRequest approve [#3660](https://github.com/jdalrymple/gitbeaker/pull/3660) ([@Retr0-01](https://github.com/Retr0-01))

#### Authors: 1

- Giannis Kepas ([@Retr0-01](https://github.com/Retr0-01))

---

## v41.2.0 (Sun Nov 10 2024)

#### 🐛 Bug Fix

- Fix ProjectJobTokenScopes to use the correct endpoints [#3650](https://github.com/jdalrymple/gitbeaker/pull/3650) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v41.1.2 (Sat Nov 09 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Miguel ([@mpsanchis](https://github.com/mpsanchis)), for all your work!

#### 🔨 Technical Debt

- Add options `username` and `expires_at` to DeployTokens.create [#3652](https://github.com/jdalrymple/gitbeaker/pull/3652) ([@mpsanchis](https://github.com/mpsanchis))

#### Authors: 1

- Miguel ([@mpsanchis](https://github.com/mpsanchis))

---

## v41.1.1 (Sat Nov 02 2024)

#### 🗃️ Typescript Definitions

- Add support for topic filtering in `AllGroupProjectsOptions` type [#3651](https://github.com/jdalrymple/gitbeaker/pull/3651) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v41.1.0 (Sun Oct 20 2024)

#### 🐛 Bug Fix

- Update `Users.edit` to use FormData when submitting `avatar` updates [#3644](https://github.com/jdalrymple/gitbeaker/pull/3644) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v41.0.0 (Sat Oct 19 2024)

#### 💥 Breaking Change

- Adding support for `GroupJobTokenScopes` and moved `JobTokenScopes` to `ProjectJobTokenScopes`(#3643) [#3643](https://github.com/jdalrymple/gitbeaker/pull/3643) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.6.0 (Sat Oct 19 2024)

#### ✨ Feature

- Implement MergeRequests.allIssuesRelated() [#3642](https://github.com/jdalrymple/gitbeaker/pull/3642) ([@kouak](https://github.com/kouak))

#### 🗃️ Typescript Definitions

- Updating missing expanded types for `Issues.all` [#3640](https://github.com/jdalrymple/gitbeaker/pull/3640) ([@jdalrymple](https://github.com/jdalrymple))
- Updating `allowedToCreate` type to an array [#3641](https://github.com/jdalrymple/gitbeaker/pull/3641) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Benjamin Beret ([@kouak](https://github.com/kouak))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.5.1 (Sun Oct 13 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Youssef ([@yousinix](https://github.com/yousinix)), for all your work!

#### 🗃️ Typescript Definitions

- Add missing `topLevelOnly` typing to `Namespaces.all` [#3637](https://github.com/jdalrymple/gitbeaker/pull/3637) ([@yousinix](https://github.com/yousinix))

#### Authors: 1

- Youssef ([@yousinix](https://github.com/yousinix))

---

## v40.5.0 (Thu Oct 10 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@roberta-pavel](https://github.com/roberta-pavel), for all your work!

#### 🐛 Bug Fix

- Update method for removing invitations [#3639](https://github.com/jdalrymple/gitbeaker/pull/3639) ([@roberta-pavel](https://github.com/roberta-pavel))

#### Authors: 1

- [@roberta-pavel](https://github.com/roberta-pavel)

---

## v40.4.0 (Wed Oct 02 2024)

#### 🐛 Bug Fix

- Fix Namespace `exists` method typing [#3635](https://github.com/jdalrymple/gitbeaker/pull/3635) ([@Scrumplex](https://github.com/Scrumplex))

#### Authors: 1

- Sefa Eyeoglu ([@Scrumplex](https://github.com/Scrumplex))

---

## v40.3.0 (Thu Sep 26 2024)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Akhil Babu Vazheparambil ([@akhilbv](https://github.com/akhilbv))

:heart: Andy ([@andys8](https://github.com/andys8))

#### 🐛 Bug Fix

- Fix `upcoming jobs by resource group` endpoint [#3632](https://github.com/jdalrymple/gitbeaker/pull/3632) ([@akhilbv](https://github.com/akhilbv))

#### 🗃️ Typescript Definitions

- Include additional job scope "waiting_for_resource" [#3631](https://github.com/jdalrymple/gitbeaker/pull/3631) ([@andys8](https://github.com/andys8))

#### Authors: 2

- Akhil Babu Vazheparambil ([@akhilbv](https://github.com/akhilbv))
- Andy ([@andys8](https://github.com/andys8))

---

## v40.2.2 (Sat Sep 21 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Baylee Schmeisser ([@mxbaylee](https://github.com/mxbaylee)), for all your work!

#### 🗃️ Typescript Definitions

- 🐛 Update Deployment.tag to be a boolean. [#3627](https://github.com/jdalrymple/gitbeaker/pull/3627) ([@mxbaylee](https://github.com/mxbaylee))

#### Authors: 1

- Baylee Schmeisser ([@mxbaylee](https://github.com/mxbaylee))

---

## v40.2.1 (Sat Sep 14 2024)

#### 🗃️ Typescript Definitions

- Declare Groups API `allProjects` function default type first (#3624) [#3624](https://github.com/jdalrymple/gitbeaker/pull/3624) ([@ArnaudTA](https://github.com/ArnaudTA))

#### Authors: 1

- Nonot ([@ArnaudTA](https://github.com/ArnaudTA))

---

## v40.2.0 (Sat Sep 07 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Arnold Hendriks ([@unilynx](https://github.com/unilynx)), for all your work!

#### ✨ Feature

- Add sync to ProjectRemoteMirrors (#3616) [#3623](https://github.com/jdalrymple/gitbeaker/pull/3623) (arnold@webhare.nl)

#### 📚 Documentation

- Adding directory information to the package.json file to fix npm relative path resolution [#3622](https://github.com/jdalrymple/gitbeaker/pull/3622) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Arnold Hendriks ([@unilynx](https://github.com/unilynx))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.1.4 (Thu Sep 05 2024)

#### 📚 Documentation

- Updating sponsors and broken logo links [#3621](https://github.com/jdalrymple/gitbeaker/pull/3621) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.1.3 (Wed Aug 21 2024)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Peace ([@julian-piehl](https://github.com/julian-piehl))

:heart: Carmi Raz ([@crazfb](https://github.com/crazfb))

#### 🗃️ Typescript Definitions

- Add changes.target_branch to WebhookMergeRequestEventSchema [#3617](https://github.com/jdalrymple/gitbeaker/pull/3617) ([@julian-piehl](https://github.com/julian-piehl) [@jdalrymple](https://github.com/jdalrymple))
- Fix/webhook project schema add [#3612](https://github.com/jdalrymple/gitbeaker/pull/3612) ([@crazfb](https://github.com/crazfb))

#### Authors: 3

- Carmi Raz ([@crazfb](https://github.com/crazfb))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Peace ([@julian-piehl](https://github.com/julian-piehl))

---

## v40.1.2 (Thu Jul 11 2024)

#### 🗃️ Typescript Definitions

- Adding filtering support for `marked for deletion on` [#3609](https://github.com/jdalrymple/gitbeaker/pull/3609) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.1.0 (Mon Jul 08 2024)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: null[@YupaTT](https://github.com/YupaTT)

:heart: null[@nhollander-alert](https://github.com/nhollander-alert)

:heart: Ali Souidan ([@ali-souidan](https://github.com/ali-souidan))

:heart: null[@omer-rivlin-platinum](https://github.com/omer-rivlin-platinum)

:heart: Sefa Eyeoglu ([@Scrumplex](https://github.com/Scrumplex))

#### ✨ Feature

- Add support for the JobTokenScopes API [#3571](https://github.com/jdalrymple/gitbeaker/pull/3571) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Epic label events super used singular 'epic', not 'epics' [#3594](https://github.com/jdalrymple/gitbeaker/pull/3594) ([@arsdehnel](https://github.com/arsdehnel))

#### 🚑 Hot Fix

- Updating minimum node version and JSON assert keyword [#3592](https://github.com/jdalrymple/gitbeaker/pull/3592) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔨 Technical Debt

- Added created_at attribute [#3605](https://github.com/jdalrymple/gitbeaker/pull/3605) ([@nhollander-alert](https://github.com/nhollander-alert))
- Adding merge_commit_sha to WebhookMergeRequestEventSchema [#3600](https://github.com/jdalrymple/gitbeaker/pull/3600) ([@ali-souidan](https://github.com/ali-souidan))
- Extend support for the reformat function & add tests for verification [#3576](https://github.com/jdalrymple/gitbeaker/pull/3576) ([@jdalrymple](https://github.com/jdalrymple))

#### 🗃️ Typescript Definitions

- feat: Add 'branches' field to ForkProjectOptions type [#3606](https://github.com/jdalrymple/gitbeaker/pull/3606) ([@YupaTT](https://github.com/YupaTT))
- Fixing missing types reference for shared_with_groups (Groups Schema) [#3589](https://github.com/jdalrymple/gitbeaker/pull/3589) ([@jdalrymple](https://github.com/jdalrymple))
- Add `rebase_in_progress` to `ExpandedMergeRequestSchema` [#3585](https://github.com/jdalrymple/gitbeaker/pull/3585) ([@omer-rivlin-platinum](https://github.com/omer-rivlin-platinum))
- Handling Admin endpoints for the Users API [#3584](https://github.com/jdalrymple/gitbeaker/pull/3584) ([@jdalrymple](https://github.com/jdalrymple))
- Updating ProjectSchema to include `marked_for_deletion_on` and adding includeHidden and includePendingDelete to AllProjectOptions [#3583](https://github.com/jdalrymple/gitbeaker/pull/3583) ([@jdalrymple](https://github.com/jdalrymple))
- Update visibility typing for Groups and Projects APIs [#3582](https://github.com/jdalrymple/gitbeaker/pull/3582) ([@jdalrymple](https://github.com/jdalrymple))
- Add ServiceAccount creation options [#3560](https://github.com/jdalrymple/gitbeaker/pull/3560) ([@Scrumplex](https://github.com/Scrumplex) [@jdalrymple](https://github.com/jdalrymple))
- Use extended type as primary return type of the Users.all function [#3577](https://github.com/jdalrymple/gitbeaker/pull/3577) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Minor dependency changes ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 7

- [@nhollander-alert](https://github.com/nhollander-alert)
- [@omer-rivlin-platinum](https://github.com/omer-rivlin-platinum)
- [@YupaTT](https://github.com/YupaTT)
- Adam Dehnel ([@arsdehnel](https://github.com/arsdehnel))
- Ali Souidan ([@ali-souidan](https://github.com/ali-souidan))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Sefa Eyeoglu ([@Scrumplex](https://github.com/Scrumplex))

---

## v40.0.3 (Fri Apr 12 2024)

#### 🗃️ Typescript Definitions

- Updating groups schema to use email_enabled updated min version of Gitlab supported [#3569](https://github.com/jdalrymple/gitbeaker/pull/3569) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing Keyset Pagination sort option from 'dec' to 'desc' [#3570](https://github.com/jdalrymple/gitbeaker/pull/3570) ([@jdalrymple](https://github.com/jdalrymple))
- Adding missing field for DiscussionNotePositionTextSchema [#3572](https://github.com/jdalrymple/gitbeaker/pull/3572) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing search commit types [#3573](https://github.com/jdalrymple/gitbeaker/pull/3573) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.0.2 (Tue Mar 26 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Koen Brouwer ([@KoenBrouwer](https://github.com/KoenBrouwer)), for all your work!

#### 🗃️ Typescript Definitions

- Allow "Any" and "None" for AllMergeRequestsOptions["assigneeId"] [#3563](https://github.com/jdalrymple/gitbeaker/pull/3563) ([@KoenBrouwer](https://github.com/KoenBrouwer))

#### Authors: 1

- Koen Brouwer ([@KoenBrouwer](https://github.com/KoenBrouwer))

---

## v40.0.1 (Mon Mar 18 2024)

#### 🗃️ Typescript Definitions

- Fixing incorrect Pick typing within the Webhooks API [#3558](https://github.com/jdalrymple/gitbeaker/pull/3558) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v40.0.0 (Mon Mar 18 2024)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: null[@nhollander-alert](https://github.com/nhollander-alert)

:heart: DK ([@vitamindck](https://github.com/vitamindck))

#### 💥 Breaking Change

- Updating Access Token API wrapper [#3554](https://github.com/jdalrymple/gitbeaker/pull/3554) ([@jdalrymple](https://github.com/jdalrymple))

#### ✨ Feature

- Implement GitlabPages.showSettings() [#3546](https://github.com/jdalrymple/gitbeaker/pull/3546) ([@kouak](https://github.com/kouak))
- Allow 'self' for personal access token rotation [#3547](https://github.com/jdalrymple/gitbeaker/pull/3547) ([@nhollander-alert](https://github.com/nhollander-alert))

#### 🐛 Bug Fix

- Fix endpoint for the removal of remote mirrors [#3550](https://github.com/jdalrymple/gitbeaker/pull/3550) ([@vitamindck](https://github.com/vitamindck))

#### 🗃️ Typescript Definitions

- Adding skipci type for rebase [#3552](https://github.com/jdalrymple/gitbeaker/pull/3552) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 4

- [@nhollander-alert](https://github.com/nhollander-alert)
- Benjamin Beret ([@kouak](https://github.com/kouak))
- DK ([@vitamindck](https://github.com/vitamindck))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.34.3 (Tue Feb 20 2024)

#### 🗃️ Typescript Definitions

- Fixing types to include description, raw for edit and create for the CI/CD Variables API [#3542](https://github.com/jdalrymple/gitbeaker/pull/3542) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.34.1 (Wed Jan 31 2024)

#### 🗃️ Typescript Definitions

- Changing project create types for path and name [#3528](https://github.com/jdalrymple/gitbeaker/pull/3528) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.34.0 (Mon Jan 29 2024)

#### 🚑 Hot Fix

- Missing build files [#3522](https://github.com/jdalrymple/gitbeaker/pull/3522) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.33.1 (Mon Jan 29 2024)

#### 🔨 Technical Debt

- CI/CD Re-organization and Optimization [#3515](https://github.com/jdalrymple/gitbeaker/pull/3515) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.33.0 (Tue Jan 23 2024)

:tada: This release contains work from a new contributor! :tada:

Thank you, Elaine Mattos ([@elaine-mattos](https://github.com/elaine-mattos)), for all your work!

#### 🐛 Bug Fix

- Fix - export Webhook Interfaces [#3514](https://github.com/jdalrymple/gitbeaker/pull/3514) (elaine.mattos@gmail.com= [@elaine-mattos](https://github.com/elaine-mattos))

#### Authors: 2

- Elaine Mattos ([@elaine-mattos](https://github.com/elaine-mattos))
- elaine-mattos= (elaine.mattos@gmail.com=)

---

## v39.31.1 (Tue Jan 23 2024)

#### 🗃️ Typescript Definitions

- Add typing exports for Webhook Events [#3511](https://github.com/jdalrymple/gitbeaker/pull/3511) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.31.0 (Mon Jan 22 2024)

#### 🐛 Bug Fix

- Add missing premium/ultimate Project attributes [#3512](https://github.com/jdalrymple/gitbeaker/pull/3512) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.30.0 (Wed Jan 17 2024)

#### 🐛 Bug Fix

- Update rate limit feature to be more browser freindly [#3428](https://github.com/jdalrymple/gitbeaker/pull/3428) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.29.0 (Sun Jan 14 2024)

#### 🐛 Bug Fix

- Fix bad externUid type in Users API [#3508](https://github.com/jdalrymple/gitbeaker/pull/3508) ([@ArnaudTA](https://github.com/ArnaudTA))

#### Authors: 1

- [@ArnaudTA](https://github.com/ArnaudTA)

---

## v39.28.0 (Sun Dec 31 2023)

#### 🐛 Bug Fix

- Fixing Users.edit HTTP Method [#3503](https://github.com/jdalrymple/gitbeaker/pull/3503) ([@jdalrymple](https://github.com/jdalrymple))
- Add back isForm when setting position within the create Discussions API [#3497](https://github.com/jdalrymple/gitbeaker/pull/3497) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔨 Technical Debt

- Restructuring the AccessLevel enum [#3501](https://github.com/jdalrymple/gitbeaker/pull/3501) ([@jdalrymple](https://github.com/jdalrymple))
- Types - Add more options to MR create [#3498](https://github.com/jdalrymple/gitbeaker/pull/3498) ([@pataar](https://github.com/pataar))

#### 📚 Documentation

- Updating sponsors header [#3504](https://github.com/jdalrymple/gitbeaker/pull/3504) ([@jdalrymple](https://github.com/jdalrymple))
- Updating badges [#3502](https://github.com/jdalrymple/gitbeaker/pull/3502) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Pieter Willekens ([@pataar](https://github.com/pataar))

---

## v39.27.0 (Mon Dec 25 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, JounQin ([@JounQin](https://github.com/JounQin)), for all your work!

#### 🐛 Bug Fix

- fix: incorrect `noteable_type` type for `MergeRequest` [#3491](https://github.com/jdalrymple/gitbeaker/pull/3491) ([@JounQin](https://github.com/JounQin) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- JounQin ([@JounQin](https://github.com/JounQin))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.26.1 (Wed Dec 13 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Kohei Seino ([@kseino](https://github.com/kseino)), for all your work!

#### 🔨 Technical Debt

- add detailed_merge_status to MergeRequestSchema [#3488](https://github.com/jdalrymple/gitbeaker/pull/3488) ([@kseino](https://github.com/kseino))

#### Authors: 1

- Kohei Seino ([@kseino](https://github.com/kseino))

---

## v39.26.0 (Sat Dec 09 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Dom Harrington ([@domharrington](https://github.com/domharrington)), for all your work!

#### 🐛 Bug Fix

- Updating MergeRequestDiscussion's endpoints [#3479](https://github.com/jdalrymple/gitbeaker/pull/3479) ([@jdalrymple](https://github.com/jdalrymple))
- Fix a couple of types in Users and PersonalAccessTokens resources [#3482](https://github.com/jdalrymple/gitbeaker/pull/3482) ([@domharrington](https://github.com/domharrington))

#### Authors: 2

- Dom Harrington ([@domharrington](https://github.com/domharrington))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.25.1 (Sat Dec 09 2023)

#### ↕️ Dependencies

- Updating all package deps [#3483](https://github.com/jdalrymple/gitbeaker/pull/3483) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.25.0 (Wed Nov 22 2023)

#### 🐛 Bug Fix

- Fixing position argument naming [#3473](https://github.com/jdalrymple/gitbeaker/pull/3473) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing Group SAML Links API for the show and remove methods [#3474](https://github.com/jdalrymple/gitbeaker/pull/3474) ([@jdalrymple](https://github.com/jdalrymple))

#### 📚 Documentation

- Update commitId to be of type string [#3475](https://github.com/jdalrymple/gitbeaker/pull/3475) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.24.0 (Fri Nov 17 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, David Claybourne ([@Djcd](https://github.com/Djcd)), for all your work!

#### ✨ Feature

- Add creation for service accounts on selfhosted instances [#3458](https://github.com/jdalrymple/gitbeaker/pull/3458) ([@Djcd](https://github.com/Djcd))
- Add rotate to PersonalAccessTokens resource [#3459](https://github.com/jdalrymple/gitbeaker/pull/3459) ([@Djcd](https://github.com/Djcd))

#### ↕️ Dependencies

- Dependencies [#3457](https://github.com/jdalrymple/gitbeaker/pull/3457) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Merge branch 'docs/updating-readme' into main ([@jdalrymple](https://github.com/jdalrymple))
- Updating contributors settings and the readme image url ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- David Claybourne ([@Djcd](https://github.com/Djcd))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.23.0 (Thu Nov 16 2023)

#### 🐛 Bug Fix

- Fix typing on Project.show methods [#3456](https://github.com/jdalrymple/gitbeaker/pull/3456) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.22.0 (Wed Nov 15 2023)

#### 🐛 Bug Fix

- Add addLabels and removeLabels properties to EditMergeRequestOptions [#3454](https://github.com/jdalrymple/gitbeaker/pull/3454) ([@pataar](https://github.com/pataar))

#### Authors: 1

- Pieter Willekens ([@pataar](https://github.com/pataar))

---

## v39.21.1 (Sat Oct 21 2023)

#### ↕️ Dependencies

- Updating all dependencies to their latest supported versions [#3441](https://github.com/jdalrymple/gitbeaker/pull/3441) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.21.0 (Sat Oct 21 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, artemoire ([@Artemoire](https://github.com/Artemoire)), for all your work!

#### ✨ Feature

- Add support for Service Accounts API [#3438](https://github.com/jdalrymple/gitbeaker/pull/3438) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Add approvals property to Deployments Schema [#3439](https://github.com/jdalrymple/gitbeaker/pull/3439) ([@jdalrymple](https://github.com/jdalrymple))
- Add Missing PaginationRequestOptions in allDiffs and allCommits [#3431](https://github.com/jdalrymple/gitbeaker/pull/3431) ([@Artemoire](https://github.com/Artemoire))

#### Authors: 2

- artemoire ([@Artemoire](https://github.com/Artemoire))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.20.0 (Sat Oct 14 2023)

#### 🐛 Bug Fix

- Fix incorrect HTTP method used in IssueLinks API create method [#3430](https://github.com/jdalrymple/gitbeaker/pull/3430) ([@jdalrymple](https://github.com/jdalrymple))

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

#### ✨ Feature

- Add support for the SearchAdmin, GroupEpicBoards, GeoSites and CodeSuggestion APIs [#3424](https://github.com/jdalrymple/gitbeaker/pull/3424) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Improve docs to highlight supported APIs [#3423](https://github.com/jdalrymple/gitbeaker/pull/3423) ([@jdalrymple](https://github.com/jdalrymple))
- Adding missed push rule attributes [#3425](https://github.com/jdalrymple/gitbeaker/pull/3425) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.17.0 (Mon Oct 02 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Martin Dreher ([@mercutiodesign](https://github.com/mercutiodesign)), for all your work!

#### 🐛 Bug Fix

- Add Blob to RepositoryFiles.showRaw response type [#3418](https://github.com/jdalrymple/gitbeaker/pull/3418) ([@mercutiodesign](https://github.com/mercutiodesign))

#### Authors: 1

- Martin Dreher ([@mercutiodesign](https://github.com/mercutiodesign))

---

## v39.16.0 (Tue Sep 26 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@artlist-scottambrose](https://github.com/artlist-scottambrose), for all your work!

#### 🐛 Bug Fix

- Fixed issue 3414: Add merge request to merge train using the wrong HT… [#3415](https://github.com/jdalrymple/gitbeaker/pull/3415) ([@artlist-scottambrose](https://github.com/artlist-scottambrose))

#### Authors: 1

- [@artlist-scottambrose](https://github.com/artlist-scottambrose)

---

## v39.15.0 (Tue Sep 12 2023)

#### 🐛 Bug Fix

- Property should be `archived` not `archive` [#3409](https://github.com/jdalrymple/gitbeaker/pull/3409) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.14.0 (Mon Sep 11 2023)

#### 🐛 Bug Fix

- Add archive type to the allProjects function under the Groups API [#3407](https://github.com/jdalrymple/gitbeaker/pull/3407) ([@jdalrymple](https://github.com/jdalrymple))
- Updating NoteSchema [#3408](https://github.com/jdalrymple/gitbeaker/pull/3408) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.13.0 (Fri Sep 01 2023)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: null[@davidclaybourne](https://github.com/davidclaybourne)

:heart: David Claybourne ([@Djcd](https://github.com/Djcd))

#### 🐛 Bug Fix

- Fixing `straight` option type for Repositories.compare [#3401](https://github.com/jdalrymple/gitbeaker/pull/3401) ([@jdalrymple](https://github.com/jdalrymple))
- Adding more argument options to the MergeRequestDraftNotes create and edit methods [#3400](https://github.com/jdalrymple/gitbeaker/pull/3400) ([@jdalrymple](https://github.com/jdalrymple))
- Update DiscussionNoteSchema to include proper type values [#3397](https://github.com/jdalrymple/gitbeaker/pull/3397) ([@jdalrymple](https://github.com/jdalrymple))
- Add missing Access Token scopes and token attribute to Schema [#3395](https://github.com/jdalrymple/gitbeaker/pull/3395) ([@davidclaybourne](https://github.com/davidclaybourne) [@Djcd](https://github.com/Djcd))
- Adding the prepared_at attribute to the MergeRequest schema [#3393](https://github.com/jdalrymple/gitbeaker/pull/3393) ([@demedos](https://github.com/demedos))

#### Authors: 4

- [@davidclaybourne](https://github.com/davidclaybourne)
- Alessandro Diez ([@demedos](https://github.com/demedos))
- David Claybourne ([@Djcd](https://github.com/Djcd))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.12.0 (Mon Aug 21 2023)

#### 🐛 Bug Fix

- Expanding typing for dynamic payload response functions [#3386](https://github.com/jdalrymple/gitbeaker/pull/3386) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing pagination for allDiffs and allCommits methods [#3388](https://github.com/jdalrymple/gitbeaker/pull/3388) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing statistics parameter on groups [#3387](https://github.com/jdalrymple/gitbeaker/pull/3387) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.11.0 (Thu Aug 17 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Benjamin Beret ([@kouak](https://github.com/kouak)), for all your work!

#### 🐛 Bug Fix

- Fix MergeRequestSchema.closed_at property type [#3381](https://github.com/jdalrymple/gitbeaker/pull/3381) ([@kouak](https://github.com/kouak))
- Fix missing ProjectReleaseSchema._links property [#3382](https://github.com/jdalrymple/gitbeaker/pull/3382) ([@kouak](https://github.com/kouak))
- Additional tweaks to protected branch types [#3375](https://github.com/jdalrymple/gitbeaker/pull/3375) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Benjamin Beret ([@kouak](https://github.com/kouak))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.10.2 (Sun Jul 30 2023)

#### 🔨 Technical Debt

- Expand the typing for the project endpoints on users [#3370](https://github.com/jdalrymple/gitbeaker/pull/3370) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.10.0 (Sun Jul 30 2023)

#### 🐛 Bug Fix

- Updating protected branched types [#3360](https://github.com/jdalrymple/gitbeaker/pull/3360) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.9.0 (Fri Jul 28 2023)

#### 🐛 Bug Fix

- Make camelize type recursive [#3361](https://github.com/jdalrymple/gitbeaker/pull/3361) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔨 Technical Debt

- Replace Either and EitherOrNone varients with oneOf and oneOrNoneOf [#3362](https://github.com/jdalrymple/gitbeaker/pull/3362) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.8.0 (Mon Jul 17 2023)

#### 🐛 Bug Fix

- Fixing projectsLimit type in the CreateUsersOptions type [#3354](https://github.com/jdalrymple/gitbeaker/pull/3354) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.7.0 (Fri Jul 14 2023)

#### 🐛 Bug Fix

- Update Release schema to allow for null properties [#3351](https://github.com/jdalrymple/gitbeaker/pull/3351) ([@jdalrymple](https://github.com/jdalrymple))
- Adding groups property to the Runners schema [#3352](https://github.com/jdalrymple/gitbeaker/pull/3352) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.6.0 (Wed Jul 12 2023)

#### 🐛 Bug Fix

- Fix search params in JobArtifact.downloadArchive endpoints [#3346](https://github.com/jdalrymple/gitbeaker/pull/3346) ([@jdalrymple](https://github.com/jdalrymple))

#### ↕️ Dependencies

- Bump @typescript-eslint/eslint-plugin from 5.61.0 to 6.0.0 [#3343](https://github.com/jdalrymple/gitbeaker/pull/3343) ([@dependabot[bot]](https://github.com/dependabot[bot]) [@jdalrymple](https://github.com/jdalrymple))
- Dependency updates [#3341](https://github.com/jdalrymple/gitbeaker/pull/3341) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `main`

- Merge branch 'dep/lerna' into main ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.5.0 (Mon Jul 03 2023)

#### 🐛 Bug Fix

- Ensure the combined nested object options are handled correctly [#3331](https://github.com/jdalrymple/gitbeaker/pull/3331) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.4.0 (Tue Jun 27 2023)

#### 🐛 Bug Fix

- Adding unit tests and fixing the trigger and remove methods for PipelineTriggerTokens [#3328](https://github.com/jdalrymple/gitbeaker/pull/3328) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.3.0 (Mon Jun 26 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@ArnaudTA](https://github.com/ArnaudTA), for all your work!

#### 🐛 Bug Fix

- Add missing administrator-only Users.all search params [#3327](https://github.com/jdalrymple/gitbeaker/pull/3327) ([@ArnaudTA](https://github.com/ArnaudTA) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@ArnaudTA](https://github.com/ArnaudTA)
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.2.0 (Mon Jun 26 2023)

#### ✨ Feature

- Adding streaming support to project and group import/exports [#3326](https://github.com/jdalrymple/gitbeaker/pull/3326) ([@jdalrymple](https://github.com/jdalrymple))
- Support defered token retrieval [#3317](https://github.com/jdalrymple/gitbeaker/pull/3317) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Add missing types to PipelineTriggerTokenSchema [#3318](https://github.com/jdalrymple/gitbeaker/pull/3318) ([@jdalrymple](https://github.com/jdalrymple))
- Add search specific query params to the AllUsersOptions type [#3319](https://github.com/jdalrymple/gitbeaker/pull/3319) ([@jdalrymple](https://github.com/jdalrymple))

#### ↕️ Dependencies

- Batch dependency update [#3325](https://github.com/jdalrymple/gitbeaker/pull/3325) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.1.0 (Sun Jun 11 2023)

#### 🐛 Bug Fix

- Fixing typo in the `edit` function of Resource/Group/Project Milestones [#3308](https://github.com/jdalrymple/gitbeaker/pull/3308) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v39.0.0 (Thu Jun 08 2023)

#### 💥 Breaking Change

- Renaming downloadTraceFile to showLog and updating return type [#3301](https://github.com/jdalrymple/gitbeaker/pull/3301) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fix the pipeline trigger endpoint [#3305](https://github.com/jdalrymple/gitbeaker/pull/3305) ([@jdalrymple](https://github.com/jdalrymple))
- Adding missing property `is_admin` to `ExpandedUserSchema` type [#3304](https://github.com/jdalrymple/gitbeaker/pull/3304) ([@jdalrymple](https://github.com/jdalrymple))
- Fix `CreateProtectedBranchOptions` type to properly reflect access levels [#3302](https://github.com/jdalrymple/gitbeaker/pull/3302) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.12.1 (Wed Jun 07 2023)

#### 🔨 Technical Debt

- Updating typing for `MergeRequests.all()` to properly support not passing `groupId` or `projectId` [#3298](https://github.com/jdalrymple/gitbeaker/pull/3298) (rafael.mello@ifood.com.br)

#### Authors: 1

- Rafael Mello ([@merorafael](https://github.com/merorafael))

---

## v38.12.0 (Tue Jun 06 2023)

#### 🐛 Bug Fix

- Switching to a more strict "Omit" type to support better mapped typing [#3297](https://github.com/jdalrymple/gitbeaker/pull/3297) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.11.0 (Tue Jun 06 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Rafael Mello ([@merorafael](https://github.com/merorafael)), for all your work!

#### ✨ Feature

- Adding Mergerequest "changes" endpoint for backwards compatibility until full deprecation [#3293](https://github.com/jdalrymple/gitbeaker/pull/3293) (rafael.mello@ifood.com.br [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Rafael Mello ([@merorafael](https://github.com/merorafael))

---

## v38.10.0 (Fri Jun 02 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Will ([@ravewill](https://github.com/ravewill)), for all your work!

#### 🐛 Bug Fix

- Change ProjectImportExport to ProjectImportExports [#3292](https://github.com/jdalrymple/gitbeaker/pull/3292) ([@jdalrymple](https://github.com/jdalrymple))
- Fix return types for a few MR methods [#3290](https://github.com/jdalrymple/gitbeaker/pull/3290) ([@jdalrymple](https://github.com/jdalrymple))
- Add missing pagination type exports [#3281](https://github.com/jdalrymple/gitbeaker/pull/3281) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔨 Technical Debt

- Improving pagination types for easier usage [#3280](https://github.com/jdalrymple/gitbeaker/pull/3280) ([@jdalrymple](https://github.com/jdalrymple))

#### 📚 Documentation

- Updating FAQ broken link [#3291](https://github.com/jdalrymple/gitbeaker/pull/3291) ([@jdalrymple](https://github.com/jdalrymple))
- Mark some MR nullable types as nullable [#3286](https://github.com/jdalrymple/gitbeaker/pull/3286) ([@ravewill](https://github.com/ravewill))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Will ([@ravewill](https://github.com/ravewill))

---

## v38.9.0 (Sun May 28 2023)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Roman Khristoforov ([@ksilligan](https://github.com/ksilligan))

:heart: Bambii ([@Bambii556](https://github.com/Bambii556))

#### 🐛 Bug Fix

- Updating CI Lint API Support to match Gitlab API v16 [#3278](https://github.com/jdalrymple/gitbeaker/pull/3278) ([@jdalrymple](https://github.com/jdalrymple))
- Fix ExternalStatusChecks arguments [#3276](https://github.com/jdalrymple/gitbeaker/pull/3276) ([@ksilligan](https://github.com/ksilligan) [@jdalrymple](https://github.com/jdalrymple))
- Added fix for Group Access tokens requests [#3275](https://github.com/jdalrymple/gitbeaker/pull/3275) (shaunbrown@capitecbank.co.za [@Bambii556](https://github.com/Bambii556))

#### Authors: 4

- Bambii ([@Bambii556](https://github.com/Bambii556))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Roman Khristoforov ([@ksilligan](https://github.com/ksilligan))
- Shaun Brown (shaunbrown@capitecbank.co.za)

---

## v38.8.0 (Mon May 22 2023)

#### ✨ Feature

- Add support for a query timeout [#3271](https://github.com/jdalrymple/gitbeaker/pull/3271) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fix typing for Projects, Users and Groups [#3272](https://github.com/jdalrymple/gitbeaker/pull/3272) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v38.7.0 (Sat May 20 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Marvin Altemeier ([@iMarv](https://github.com/iMarv)), for all your work!

#### ✨ Feature

- Add MergeRequestNoteAwardEmojis class [#3265](https://github.com/jdalrymple/gitbeaker/pull/3265) ([@iMarv](https://github.com/iMarv))

#### 🐛 Bug Fix

- Handle casing edge cases [#3268](https://github.com/jdalrymple/gitbeaker/pull/3268) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Marvin Altemeier ([@iMarv](https://github.com/iMarv))

---

## v38.6.0 (Mon May 15 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Spencer Salisbury ([@smsalisbury](https://github.com/smsalisbury)), for all your work!

#### 🐛 Bug Fix

- Add missing fields to EditMergeRequestOptions [#3262](https://github.com/jdalrymple/gitbeaker/pull/3262) ([@smsalisbury](https://github.com/smsalisbury))

#### Authors: 1

- Spencer Salisbury ([@smsalisbury](https://github.com/smsalisbury))

---

## v38.4.0 (Sat May 13 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Théis Bazin ([@tbazin](https://github.com/tbazin)), for all your work!

#### 🐛 Bug Fix

- bug: fix contenxt -> content typo [#3257](https://github.com/jdalrymple/gitbeaker/pull/3257) ([@tbazin](https://github.com/tbazin))
- Export additional template types [#3252](https://github.com/jdalrymple/gitbeaker/pull/3252) ([@jdalrymple](https://github.com/jdalrymple))
- Update fetch mode to exclude cors and add repository unit and integration tests [#3249](https://github.com/jdalrymple/gitbeaker/pull/3249) ([@jdalrymple](https://github.com/jdalrymple))

#### 🚑 Hot Fix

- Settings cors to same-origin conditionally for protected api route [#3258](https://github.com/jdalrymple/gitbeaker/pull/3258) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Théis Bazin ([@tbazin](https://github.com/tbazin))

---

## v38.3.0 (Sat May 06 2023)

#### 🐛 Bug Fix

- Fixing support for nested position arguments [#3246](https://github.com/jdalrymple/gitbeaker/pull/3246) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing support for nested position arguments [#3244](https://github.com/jdalrymple/gitbeaker/pull/3244) ([@jdalrymple](https://github.com/jdalrymple))

#### ↕️ Dependencies

- Merge remote-tracking branch 'origin/dependabot/npm_and_yarn/nx-16.1.1' into main [#3245](https://github.com/jdalrymple/gitbeaker/pull/3245) ([@jdalrymple](https://github.com/jdalrymple))
- Bump @types/node from 18.16.2 to 20.0.0 [#3242](https://github.com/jdalrymple/gitbeaker/pull/3242) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 2

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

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

## v38.1.0 (Sat Apr 29 2023)

:tada: This release contains work from a new contributor! :tada:

Thank you, Rafael Mello ([@merorafael](https://github.com/merorafael)), for all your work!

#### 🐛 Bug Fix

- Latest release housekeeping v3 [#3229](https://github.com/jdalrymple/gitbeaker/pull/3229) ([@jdalrymple](https://github.com/jdalrymple) [@merorafael](https://github.com/merorafael))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Rafael Mello ([@merorafael](https://github.com/merorafael))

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

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Sander Cox ([@sandercox](https://github.com/sandercox))

:heart: Ivan Katliarchuk ([@ivankatliarchuk](https://github.com/ivankatliarchuk))

:heart: null[@phillipB-nmprofile](https://github.com/phillipB-nmprofile)

:heart: Robert Donnelly ([@robdonn](https://github.com/robdonn))

:heart: Felix Herold ([@DerHerrGammler](https://github.com/DerHerrGammler))

#### 🐛 Bug Fix

- Allow MR discussions to be resolved [#2463](https://github.com/jdalrymple/gitbeaker/pull/2463) ([@sandercox](https://github.com/sandercox) [@jdalrymple](https://github.com/jdalrymple))
- fix: Update Users current method return type to UserExtendedSchema [#2737](https://github.com/jdalrymple/gitbeaker/pull/2737) ([@ivankatliarchuk](https://github.com/ivankatliarchuk) [@jdalrymple](https://github.com/jdalrymple))
- Expand Groups.search's options parameter type to PaginatedRequestOptions [#2813](https://github.com/jdalrymple/gitbeaker/pull/2813) ([@phillipB-nmprofile](https://github.com/phillipB-nmprofile) [@jdalrymple](https://github.com/jdalrymple))
- fix: allow string discussionId for MergeRequestDiscussions [#2818](https://github.com/jdalrymple/gitbeaker/pull/2818) ([@robdonn](https://github.com/robdonn) [@jdalrymple](https://github.com/jdalrymple))
- fix: missing resolved key in DiscussionNote interface [#2821](https://github.com/jdalrymple/gitbeaker/pull/2821) ([@DerHerrGammler](https://github.com/DerHerrGammler))

#### 🔩 Dependency Updates

- Bump @types/mime from 2.0.3 to 3.0.1 in /packages/core [#2636](https://github.com/jdalrymple/gitbeaker/pull/2636) ([@dependabot[bot]](https://github.com/dependabot[bot]))
- Bump @types/node from 17.0.15 to 18.0.3 [#2586](https://github.com/jdalrymple/gitbeaker/pull/2586) ([@dependabot[bot]](https://github.com/dependabot[bot]))
- Bump jest-extended from 1.2.0 to 3.0.0 [#2590](https://github.com/jdalrymple/gitbeaker/pull/2590) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 7

- [@dependabot[bot]](https://github.com/dependabot[bot])
- [@phillipB-nmprofile](https://github.com/phillipB-nmprofile)
- Felix Herold ([@DerHerrGammler](https://github.com/DerHerrGammler))
- Ivan Katliarchuk ([@ivankatliarchuk](https://github.com/ivankatliarchuk))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Robert Donnelly ([@robdonn](https://github.com/robdonn))
- Sander Cox ([@sandercox](https://github.com/sandercox))

---

## v35.7.0 (Mon Jul 11 2022)

:tada: This release contains work from a new contributor! :tada:

Thank you, Sullivan SENECHAL ([@soullivaneuh](https://github.com/soullivaneuh)), for all your work!

#### 🐛 Bug Fix

- fix(resources): missing project default branch possible undefined value [#2515](https://github.com/jdalrymple/gitbeaker/pull/2515) ([@soullivaneuh](https://github.com/soullivaneuh))

#### Authors: 1

- Sullivan SENECHAL ([@soullivaneuh](https://github.com/soullivaneuh))

---

## v35.6.0 (Wed Mar 23 2022)

:tada: This release contains work from a new contributor! :tada:

Thank you, youngje ([@siosio34](https://github.com/siosio34)), for all your work!

#### 🐛 Bug Fix

- Support camelized keys on discussions [#2433](https://github.com/jdalrymple/gitbeaker/pull/2433) ([@jdalrymple](https://github.com/jdalrymple))
- Typo in MergeRequest type [#2431](https://github.com/jdalrymple/gitbeaker/pull/2431) ([@siosio34](https://github.com/siosio34))
- Update del requests to accept body parameters [#2424](https://github.com/jdalrymple/gitbeaker/pull/2424) ([@jdalrymple](https://github.com/jdalrymple))
- Handle position arguments correctly [#2423](https://github.com/jdalrymple/gitbeaker/pull/2423) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- youngje ([@siosio34](https://github.com/siosio34))

---

## v35.5.0 (Wed Mar 16 2022)

:tada: This release contains work from a new contributor! :tada:

Thank you, Bilal Aslam ([@BilalAslam1](https://github.com/BilalAslam1)), for all your work!

#### 🐛 Bug Fix

- Remove double encoding [#2401](https://github.com/jdalrymple/gitbeaker/pull/2401) ([@jdalrymple](https://github.com/jdalrymple))
- Updating return type for repository files raw method [#2383](https://github.com/jdalrymple/gitbeaker/pull/2383) ([@jdalrymple](https://github.com/jdalrymple))

#### ⚠️ Pushed to `master`

- Updating tests to reflect recent bug fix ([@jdalrymple](https://github.com/jdalrymple))

#### 📝 Documentation

- Add reviewerId as a static type option for editing mergerequest approvals [#2368](https://github.com/jdalrymple/gitbeaker/pull/2368) (bilalaslam@carfax.com)

#### Authors: 2

- Bilal Aslam ([@BilalAslam1](https://github.com/BilalAslam1))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v35.4.0 (Mon Feb 07 2022)

#### 🐛 Bug Fix

- Fix the parsing of pagination link querystrings [#2366](https://github.com/jdalrymple/gitbeaker/pull/2366) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v35.3.0 (Sat Feb 05 2022)

#### 🐛 Bug Fix

- Set the minimum supported node version [#2353](https://github.com/jdalrymple/gitbeaker/pull/2353) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v35.2.0 (Sat Feb 05 2022)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Carsten Moberg Hammer ([@moberghammer](https://github.com/moberghammer))

:heart: null[@pataar](https://github.com/pataar)

#### 🐛 Bug Fix

- Return type of showPipelineBridge [#2311](https://github.com/jdalrymple/gitbeaker/pull/2311) ([@moberghammer](https://github.com/moberghammer) [@jdalrymple](https://github.com/jdalrymple))
- Fix typing for the particpants and relatedMergeRequests functions within the Issues API [#2262](https://github.com/jdalrymple/gitbeaker/pull/2262) ([@pataar](https://github.com/pataar))

#### 🔩 Dependency Updates

- Bump @types/node from 16.11.14 to 17.0.0 in /packages/core [#2282](https://github.com/jdalrymple/gitbeaker/pull/2282) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 4

- [@dependabot[bot]](https://github.com/dependabot[bot])
- [@pataar](https://github.com/pataar)
- Carsten Moberg Hammer ([@moberghammer](https://github.com/moberghammer))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v35.0.0 (Wed Dec 01 2021)

#### 💥 Breaking Change

- Merge branch '2246-tags-signature' [#2255](https://github.com/jdalrymple/gitbeaker/pull/2255) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Merge branch 'master' into 2246-tags-signature ([@jdalrymple](https://github.com/jdalrymple))
- Updating Tag.create function to match latest API ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v34.7.0 (Tue Nov 30 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Martin Howarth ([@MartinHowarth](https://github.com/MartinHowarth)), for all your work!

#### 💥 Feature

- Add support for CI lint with namespace context [#2222](https://github.com/jdalrymple/gitbeaker/pull/2222) ([@MartinHowarth](https://github.com/MartinHowarth) [@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fix lintWithNamespace integration test [#2247](https://github.com/jdalrymple/gitbeaker/pull/2247) ([@MartinHowarth](https://github.com/MartinHowarth))

#### ⚠️ Pushed to `master`

- Minor linting fix ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Bump rollup-plugin-typescript2 from 0.30.0 to 0.31.1 [#2229](https://github.com/jdalrymple/gitbeaker/pull/2229) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 3

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Martin Howarth ([@MartinHowarth](https://github.com/MartinHowarth))

---

## v34.6.0 (Mon Nov 15 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Laffargue Michael ([@mlaffargue](https://github.com/mlaffargue)), for all your work!

#### 🐛 Bug Fix

- Renamed parameter [#2205](https://github.com/jdalrymple/gitbeaker/pull/2205) ([@mlaffargue](https://github.com/mlaffargue))

#### 👷🏼‍♀️ Technical Debt

- Swap mime-types with mime for a smaller pkg size [#2195](https://github.com/jdalrymple/gitbeaker/pull/2195) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Laffargue Michael ([@mlaffargue](https://github.com/mlaffargue))

---

## v34.5.0 (Fri Nov 05 2021)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Martin Howarth ([@MartinHowarth](https://github.com/MartinHowarth))

:heart: Petr Plenkov ([@ThePlenkov](https://github.com/ThePlenkov))

#### 💥 Feature

- Add ability to request merged_yaml from the Gitlab Lint API [#2185](https://github.com/jdalrymple/gitbeaker/pull/2185) ([@MartinHowarth](https://github.com/MartinHowarth) [@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Commit merge requests should be an array instead of a record [#2192](https://github.com/jdalrymple/gitbeaker/pull/2192) ([@ThePlenkov](https://github.com/ThePlenkov))

#### 👷🏼‍♀️ Technical Debt

- Refactor endpoint generation, using tagged template to encode parameters [#2173](https://github.com/jdalrymple/gitbeaker/pull/2173) ([@nilennoct](https://github.com/nilennoct) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 4

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Martin Howarth ([@MartinHowarth](https://github.com/MartinHowarth))
- nilennoct ([@nilennoct](https://github.com/nilennoct))
- Petr Plenkov ([@ThePlenkov](https://github.com/ThePlenkov))

---

## v34.3.0 (Sun Oct 17 2021)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: null[@GMZwinge](https://github.com/GMZwinge)

:heart: Ian Jenkins ([@jenkoian](https://github.com/jenkoian))

#### 💥 Feature

- Add support for username lookup. [#2147](https://github.com/jdalrymple/gitbeaker/pull/2147) ([@jenkoian](https://github.com/jenkoian) [@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fixing protect request format [#2155](https://github.com/jdalrymple/gitbeaker/pull/2155) ([@jdalrymple](https://github.com/jdalrymple))
- Fix the typing for the supported links functions [#2154](https://github.com/jdalrymple/gitbeaker/pull/2154) ([@jdalrymple](https://github.com/jdalrymple))
- Correct approvalRules returned type [#2133](https://github.com/jdalrymple/gitbeaker/pull/2133) (gmzwingelstein@rockwellautomation.com [@jdalrymple](https://github.com/jdalrymple) [@GMZwinge](https://github.com/GMZwinge))
- Circleci editor/circleci project setup [#2124](https://github.com/jdalrymple/gitbeaker/pull/2124) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Bump jest-extended from 0.11.5 to 1.0.0 in /packages/core [#2141](https://github.com/jdalrymple/gitbeaker/pull/2141) ([@dependabot[bot]](https://github.com/dependabot[bot]) [@jdalrymple](https://github.com/jdalrymple))
- Bump @rollup/plugin-replace from 2.4.2 to 3.0.0 in /packages/core [#1948](https://github.com/jdalrymple/gitbeaker/pull/1948) ([@dependabot[bot]](https://github.com/dependabot[bot]) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 5

- [@dependabot[bot]](https://github.com/dependabot[bot])
- [@GMZwinge](https://github.com/GMZwinge)
- Georges M. Zwingelstein (gmzwingelstein@rockwellautomation.com)
- Ian Jenkins ([@jenkoian](https://github.com/jenkoian))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v34.2.0 (Sat Sep 18 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Roy Jacobs ([@sagacity](https://github.com/sagacity)), for all your work!

#### 🐛 Bug Fix

- Users.search should return an array [#2070](https://github.com/jdalrymple/gitbeaker/pull/2070) ([@sagacity](https://github.com/sagacity))

#### 🔩 Dependency Updates

- Bump @rollup/plugin-replace from 2.4.2 to 3.0.0 [#1947](https://github.com/jdalrymple/gitbeaker/pull/1947) ([@dependabot[bot]](https://github.com/dependabot[bot]) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Roy Jacobs ([@sagacity](https://github.com/sagacity))

---

## v34.1.0 (Sat Sep 04 2021)

#### 🐛 Bug Fix

- Fixing stringify of hash arguments [#2057](https://github.com/jdalrymple/gitbeaker/pull/2057) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Bump eslint-plugin-prettier from 3.4.1 to 4.0.0 [#2043](https://github.com/jdalrymple/gitbeaker/pull/2043) ([@dependabot[bot]](https://github.com/dependabot[bot]) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v34.0.0 (Sat Sep 04 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Paul Lemke ([@lemkepf](https://github.com/lemkepf)), for all your work!

#### 💥 Breaking Change

- Update Jobs showPipelineJobs to have correct array return type [#2056](https://github.com/jdalrymple/gitbeaker/pull/2056) (plemke@acculynx.com)

#### Authors: 1

- Paul Lemke ([@lemkepf](https://github.com/lemkepf))

---

## v33.0.0 (Fri Aug 27 2021)

#### 💥 Breaking Change

- Update MergeRequestApprovals API to match latest Gitlab API Release [#2035](https://github.com/jdalrymple/gitbeaker/pull/2035) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v32.3.0 (Fri Aug 27 2021)

#### 🐛 Bug Fix

- Adding a core integration test, and fixing the resource imports [#2039](https://github.com/jdalrymple/gitbeaker/pull/2039) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v32.2.0 (Mon Aug 23 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Feng Yu ([@F3n67u](https://github.com/F3n67u)), for all your work!

#### 🐛 Bug Fix

- fix(core): change Commits.diff response type to CommitDiffSchema[] [#2025](https://github.com/jdalrymple/gitbeaker/pull/2025) ([@F3n67u](https://github.com/F3n67u))

#### Authors: 1

- Feng Yu ([@F3n67u](https://github.com/F3n67u))

---

## v32.1.2 (Thu Aug 12 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Mahmoud Saada ([@saada](https://github.com/saada)), for all your work!

#### 🐛 Bug Fix

- Fix showArchive return type [#2001](https://github.com/jdalrymple/gitbeaker/pull/2001) ([@saada](https://github.com/saada) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Mahmoud Saada ([@saada](https://github.com/saada))

---

## v32.1.1 (Mon Aug 09 2021)

#### 👷🏼‍♀️ Technical Debt

- Improved mime handling [#1979](https://github.com/jdalrymple/gitbeaker/pull/1979) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v32.1.0 (Tue Aug 03 2021)

#### 🐛 Bug Fix

- Revert pagination changes. Information is available, just not through gitlab.com [#1985](https://github.com/jdalrymple/gitbeaker/pull/1985) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v32.0.0 (Tue Jul 27 2021)

#### 💥 Breaking Change

- Added Topics to ProjectSchema & Updated Commit.ts [#1932](https://github.com/jdalrymple/gitbeaker/pull/1932) ([@Aliyss](https://github.com/Aliyss) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Aliyss Snow ([@Aliyss](https://github.com/Aliyss))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v31.1.0 (Tue Jul 27 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Aliyss Snow ([@Aliyss](https://github.com/Aliyss)), for all your work!

#### 💥 Feature

- Added RepositorySubmodules.ts [#1931](https://github.com/jdalrymple/gitbeaker/pull/1931) ([@Aliyss](https://github.com/Aliyss) [@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Bump @types/node from 15.14.0 to 16.0.0 [#1914](https://github.com/jdalrymple/gitbeaker/pull/1914) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 3

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Aliyss Snow ([@Aliyss](https://github.com/Aliyss))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v31.0.0 (Mon Jul 05 2021)

#### 💥 Breaking Change

- Expose typing to consumer and remove export complexity [#1818](https://github.com/jdalrymple/gitbeaker/pull/1818) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v30.5.0 (Thu Jun 24 2021)

#### 🐛 Bug Fix

- Updating paginationInfo property to match latest API [#1898](https://github.com/jdalrymple/gitbeaker/pull/1898) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v30.4.0 (Tue Jun 22 2021)

#### 🐛 Bug Fix

- Remove log artifact [#1895](https://github.com/jdalrymple/gitbeaker/pull/1895) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v30.3.0 (Tue Jun 22 2021)

#### 🐛 Bug Fix

- Improve pagination logic by parsing query parameters explicitly on response [#1889](https://github.com/jdalrymple/gitbeaker/pull/1889) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v30.0.0 (Mon Jun 07 2021)

#### 💥 Breaking Change

- Package Registry Support [#1822](https://github.com/jdalrymple/gitbeaker/pull/1822) ([@jdalrymple](https://github.com/jdalrymple))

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

#### 🐛 Bug Fix

- Fixing weird request format for discussions [#1781](https://github.com/jdalrymple/gitbeaker/pull/1781) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Updating all dependencies [#1775](https://github.com/jdalrymple/gitbeaker/pull/1775) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v29.1.0 (Fri May 14 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, Vincent Boulaye ([@vboulaye](https://github.com/vboulaye)), for all your work!

#### 💥 Feature

- add Jobs.showPipelineBridges [#1766](https://github.com/jdalrymple/gitbeaker/pull/1766) ([@vboulaye](https://github.com/vboulaye) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Vincent Boulaye ([@vboulaye](https://github.com/vboulaye))

---

## v29.0.0 (Fri May 14 2021)

#### 💥 Breaking Change

- Update service typing and peripheral endpoints [#1768](https://github.com/jdalrymple/gitbeaker/pull/1768) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- Bump fs-extra from 9.1.0 to 10.0.0 [#1738](https://github.com/jdalrymple/gitbeaker/pull/1738) ([@dependabot[bot]](https://github.com/dependabot[bot]))

#### Authors: 2

- [@dependabot[bot]](https://github.com/dependabot[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v28.4.0 (Tue May 04 2021)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@divido](https://github.com/divido), for all your work!

#### 🐛 Bug Fix

- Change Issues.unsubscribe to a POST operation instead of DELETE [#1726](https://github.com/jdalrymple/gitbeaker/pull/1726) ([@divido](https://github.com/divido) [@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- chore(deps-dev): bump @types/node from 14.14.41 to 15.0.1 [#1719](https://github.com/jdalrymple/gitbeaker/pull/1719) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 3

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
- [@divido](https://github.com/divido)
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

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

#### ⚠️ Pushed to `master`

- Merge remote-tracking branch 'origin/master' ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v28.0.0 (Mon Dec 28 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Martin Helmich ([@martin-helmich](https://github.com/martin-helmich)), for all your work!

#### 💥 Breaking Change

- Replacing BaseService 'url' constructor argument with 'prefixUrl' for clarity [#1412](https://github.com/jdalrymple/gitbeaker/pull/1412) ([@jdalrymple](https://github.com/jdalrymple))

#### 💥 Feature

- Implement "Commits.signature" method [#1386](https://github.com/jdalrymple/gitbeaker/pull/1386) ([@martin-helmich](https://github.com/martin-helmich) [@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Fixing incorrect scoping of the createRequesterFn function [#1413](https://github.com/jdalrymple/gitbeaker/pull/1413) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Martin Helmich ([@martin-helmich](https://github.com/martin-helmich))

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

## v25.6.0 (Mon Nov 30 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Hennadii Varava ([@Sumragen](https://github.com/Sumragen)), for all your work!

#### 💥 Feature

- Revert project to commit [#1353](https://github.com/jdalrymple/gitbeaker/pull/1353) ([@Sumragen](https://github.com/Sumragen) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Hennadii Varava ([@Sumragen](https://github.com/Sumragen))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v25.5.0 (Sun Nov 29 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Omar Awamry ([@wamry](https://github.com/wamry)), for all your work!

#### 🐛 Bug Fix

- fix: change labels type in all MergeRequestPptions types [#1355](https://github.com/jdalrymple/gitbeaker/pull/1355) (omar.awamry@vodafone.com)

#### 🔩 Dependency Updates

- chore(deps-dev): bump rollup-plugin-typescript2 from 0.28.0 to 0.29.0 [#1324](https://github.com/jdalrymple/gitbeaker/pull/1324) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 2

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
- Omar Awamry ([@wamry](https://github.com/wamry))

---

## v25.4.0 (Tue Nov 24 2020)

#### 🐛 Bug Fix

- Supress Bundler typescript warnings [#1328](https://github.com/jdalrymple/gitbeaker/pull/1328) ([@kiprasmel](https://github.com/kiprasmel))

#### ⚠️ Pushed to `master`

- Temporary omission of ts error ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Kipras Melnikovas ([@kiprasmel](https://github.com/kiprasmel))

---

## v25.3.0 (Fri Nov 06 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Ilya Dus ([@illyaMs](https://github.com/illyaMs)), for all your work!

#### 🐛 Bug Fix

- refactor: export CommitAction interface [#1307](https://github.com/jdalrymple/gitbeaker/pull/1307) ([@illyaMs](https://github.com/illyaMs))

#### Authors: 1

- Ilya Dus ([@illyaMs](https://github.com/illyaMs))

---

## v25.1.0 (Tue Oct 20 2020)

#### 🔩 Dependency Updates

- chore(deps-dev): bump rollup-plugin-typescript2 from 0.27.3 to 0.28.0 [#1248](https://github.com/jdalrymple/gitbeaker/pull/1248) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])

---

## v25.0.0 (Thu Oct 15 2020)

#### 💥 Breaking Change

- Add approval rule management [#1233](https://github.com/jdalrymple/gitbeaker/pull/1233) ([@nlochschmidt](https://github.com/nlochschmidt))

#### Authors: 1

- Niklas Lochschmidt ([@nlochschmidt](https://github.com/nlochschmidt))

---

## v24.3.0 (Thu Oct 15 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Niklas Lochschmidt ([@nlochschmidt](https://github.com/nlochschmidt)), for all your work!

#### 💥 Feature

- Add support for Freeze Periods [#1231](https://github.com/jdalrymple/gitbeaker/pull/1231) ([@nlochschmidt](https://github.com/nlochschmidt) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Niklas Lochschmidt ([@nlochschmidt](https://github.com/nlochschmidt))

---

## v24.1.0 (Mon Oct 12 2020)

#### 💥 Feature

- Adding MR rebase endpoint [#1225](https://github.com/jdalrymple/gitbeaker/pull/1225) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## vnull (Sun Oct 11 2020)

#### 📝 Documentation

- Updating incorrect showExtended->showExpanded property documentation [#1205](https://github.com/jdalrymple/gitbeaker/pull/1205) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v24.0.0 (Mon Oct 05 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Sander Cox ([@sandercox](https://github.com/sandercox)), for all your work!

#### 💥 Breaking Change

- Feature: Support keyset pagination [#1184](https://github.com/jdalrymple/gitbeaker/pull/1184) ([@max-wittig](https://github.com/max-wittig) [@jdalrymple](https://github.com/jdalrymple))

#### 💥 Feature

- feat: Get runners for a group [#1182](https://github.com/jdalrymple/gitbeaker/pull/1182) ([@sandercox](https://github.com/sandercox) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Max Wittig ([@max-wittig](https://github.com/max-wittig))
- Sander Cox ([@sandercox](https://github.com/sandercox))

---

## v23.7.0 (Tue Sep 29 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@st1gok](https://github.com/st1gok), for all your work!

#### 🐛 Bug Fix

- Update CommitDiscussions.ts [#1168](https://github.com/jdalrymple/gitbeaker/pull/1168) ([@st1gok](https://github.com/st1gok) [@jdalrymple](https://github.com/jdalrymple))
- Updating changelog \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@st1gok](https://github.com/st1gok)
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.6.0 (Mon Sep 28 2020)

#### 🚀 Enhancement

- Restructuring the requester utils and update the related typings [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@jdalrymple](https://github.com/jdalrymple))
- Updating terser usage to be only on the browser release [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependency Updates

- chore(deps-dev): bump typescript from 3.9.7 to 4.0.3 [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))
- Update ts-node [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@jdalrymple](https://github.com/jdalrymple))
- Updating core deps [#1163](https://github.com/jdalrymple/gitbeaker/pull/1163) ([@jdalrymple](https://github.com/jdalrymple))
- chore(deps-dev): bump rollup-plugin-terser from 6.1.0 to 7.0.0 [#1058](https://github.com/jdalrymple/gitbeaker/pull/1058) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.4.0 (Sun Jul 12 2020)

#### 🐛 Bug Fix

- Updating min node version supported [#957](https://github.com/jdalrymple/gitbeaker/pull/957) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing encoding for requests of archive data [#954](https://github.com/jdalrymple/gitbeaker/pull/954) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.3.0 (Sat Jul 11 2020)

#### 🐛 Bug Fix

- Fixing type definitions for optional arguments [#956](https://github.com/jdalrymple/gitbeaker/pull/956) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.2.0 (Wed Jul 08 2020)

#### 🐛 Bug Fix

- Fixing closes_issues endpoint [#953](https://github.com/jdalrymple/gitbeaker/pull/953) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v23.0.0 (Tue Jul 07 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, s-kazuki ([@s-kazuki](https://github.com/s-kazuki)), for all your work!

#### 💥 Breaking Change

- :up: create todos for issues [#925](https://github.com/jdalrymple/gitbeaker/pull/925) ([@s-kazuki](https://github.com/s-kazuki))

#### Authors: 1

- s-kazuki ([@s-kazuki](https://github.com/s-kazuki))

---

## v22.0.1 (Thu Jun 25 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Flavien Bridault ([@fbridault](https://github.com/fbridault)), for all your work!

#### 🐛 Bug Fix

- Add `related merge requests` and `closed by` in Issues service [#903](https://github.com/jdalrymple/gitbeaker/pull/903) ([@fbridault](https://github.com/fbridault) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Flavien Bridault ([@fbridault](https://github.com/fbridault))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v22.0.0 (Sat Jun 20 2020)

#### 💥 Breaking Change

- Reach > 90% coverage and add Integration Testing [#709](https://github.com/jdalrymple/gitbeaker/pull/709) ([@jdalrymple](https://github.com/jdalrymple))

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

- Fixing missing CLI tests and modifyServices function [#886](https://github.com/jdalrymple/gitbeaker/pull/886) ([@jdalrymple](https://github.com/jdalrymple))
- Fixing package versions \[skip ci\] ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v21.0.1 (Fri Jun 12 2020)

:tada: This release contains work from new contributors! :tada:

Thanks for all your work!

:heart: Yevgeny Petukhov ([@yepninja](https://github.com/yepninja))

:heart: Andrea ([@andreasciamanna](https://github.com/andreasciamanna))

#### 💥 Breaking Change

- Adjust casing to be properly handled by the conversion to snake case in the CLI [#857](https://github.com/jdalrymple/gitbeaker/pull/857) ([@jdalrymple](https://github.com/jdalrymple))

#### 🐛 Bug Fix

- Additional linting ([@jdalrymple](https://github.com/jdalrymple))
- Issue links (get, delete) [#868](https://github.com/jdalrymple/gitbeaker/pull/868) ([@yepninja](https://github.com/yepninja) [@jdalrymple](https://github.com/jdalrymple))
- Add YouTrack to the supported services [#853](https://github.com/jdalrymple/gitbeaker/pull/853) ([@andreasciamanna](https://github.com/andreasciamanna))

#### 👷🏼‍♀️ Technical Debt

- Remove Gitlab Instance dependency for CLI tests [#883](https://github.com/jdalrymple/gitbeaker/pull/883) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 3

- Andrea ([@andreasciamanna](https://github.com/andreasciamanna))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))
- Yevgeny Petukhov ([@yepninja](https://github.com/yepninja))

---

## v19.7.0 (Sun May 17 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, null[@xatavian](https://github.com/xatavian), for all your work!

#### 🚀 Enhancement

- Feature: Arbitrary parameters for Projects.search [#801](https://github.com/jdalrymple/gitbeaker/pull/801) (avi.szychter@trialog.com [@xatavian](https://github.com/xatavian))

#### Authors: 2

- [@xatavian](https://github.com/xatavian)
- Avi SZYCHTER (avi.szychter@trialog.com)

---

## v19.6.0 (Sat May 16 2020)

#### 🐛 Bug Fix

- Project upload is not formatting form-data correctly [#797](https://github.com/jdalrymple/gitbeaker/pull/797) ([@jdalrymple](https://github.com/jdalrymple))

#### 🔩 Dependencies

- chore(deps-dev): bump @types/node from 13.13.5 to 14.0.1 [#790](https://github.com/jdalrymple/gitbeaker/pull/790) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### 📝 Documentation

- Update typing to specify that the path or name property must be passed [#796](https://github.com/jdalrymple/gitbeaker/pull/796) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v19.5.0 (Mon May 11 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Corentin Mors ([@Mikescops](https://github.com/Mikescops)), for all your work!

#### 🐛 Bug Fix

- Fix: Update DELETE method to POST in todos.done() [#780](https://github.com/jdalrymple/gitbeaker/pull/780) ([@Mikescops](https://github.com/Mikescops))

#### Authors: 1

- Corentin Mors ([@Mikescops](https://github.com/Mikescops))

---

## v19.4.0 (Wed May 06 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Dylan M. Taylor ([@dylanmtaylor](https://github.com/dylanmtaylor)), for all your work!

#### 💥 Feature

- Add Deploy tokens API [#762](https://github.com/jdalrymple/gitbeaker/pull/762) ([@jdalrymple](https://github.com/jdalrymple) [@dylanmtaylor](https://github.com/dylanmtaylor))

#### 🐛 Bug Fix

- Merge branch 'deploy-fix' ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Dylan M. Taylor ([@dylanmtaylor](https://github.com/dylanmtaylor))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v19.3.0 (Fri May 01 2020)

#### 🐛 Bug Fix

- Fixing types field to utils and browser package.json [#742](https://github.com/jdalrymple/gitbeaker/pull/742) ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 1

- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v19.2.0 (Wed Apr 29 2020)

:tada: This release contains work from a new contributor! :tada:

Thank you, Daniel Moore ([@danielmoore](https://github.com/danielmoore)), for all your work!

#### 🐛 Bug Fix

- Add types field to node and browser package.json [#737](https://github.com/jdalrymple/gitbeaker/pull/737) ([@danielmoore](https://github.com/danielmoore))

#### Authors: 1

- Daniel Moore ([@danielmoore](https://github.com/danielmoore))

---

## v19.1.0 (Mon Apr 27 2020)

#### 🚀 Enhancement

- feats: adds options interface for MergeRequest.all() [#606](https://github.com/jdalrymple/gitbeaker/pull/606) ([@AlvaroBernalG](https://github.com/AlvaroBernalG) [@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- Alvaro ([@AlvaroBernalG](https://github.com/AlvaroBernalG))
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v19.0.0 (Thu Apr 23 2020)

#### 💥 Breaking Change

- Adding CLI Integration Tests and Preferring named exports [#711](https://github.com/jdalrymple/gitbeaker/pull/711) ([@jdalrymple](https://github.com/jdalrymple))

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

#### 💥 Breaking Change

- feat: Updated an API parameter for GitLab 12.9 [#647](https://github.com/jdalrymple/gitbeaker/pull/647) ([@schindld](https://github.com/schindld))

#### 🐛 Bug Fix

- Testing with verbose logs ([@jdalrymple](https://github.com/jdalrymple))
- docs: Updating README badges ([@jdalrymple](https://github.com/jdalrymple))

#### Authors: 2

- [@schindld](https://github.com/schindld)
- Justin Dalrymple ([@jdalrymple](https://github.com/jdalrymple))

---

## v17.0.2 (Sun Apr 19 2020)

#### 🔩 Dependencies

- chore(deps-dev): bump rollup-plugin-typescript2 from 0.26.0 to 0.27.0 [#654](https://github.com/jdalrymple/gitbeaker/pull/654) ([@dependabot-preview[bot]](https://github.com/dependabot-preview[bot]))

#### Authors: 1

- [@dependabot-preview[bot]](https://github.com/dependabot-preview[bot])
