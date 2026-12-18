# Contributing to Pinty

## Branches

Two long-lived branches, plus short-lived branches named by purpose.

```
main            ← production. Only release/* and hotfix/* merge here. Deploys to the live site.
develop         ← integration. Every feature lands here first. Gets its own preview URL.
 ├─ feature/*   ← new functionality          feature/nearby-search
 ├─ fix/*       ← bug fixes                  fix/map-slow-load
 ├─ ui/*        ← styling and layout         ui/glass-theme
 ├─ docs/*      ← documentation              docs/readme
 ├─ chore/*     ← config, deps, deploy, CI   chore/vercel-deploy
 └─ release/*   ← freeze before a release    release/v1.1.0
hotfix/*        ← urgent production fix, branched from main
```

| Branch | From | Merges into | Deploys to | Lifetime |
| --- | --- | --- | --- | --- |
| `main` | — | — | production | permanent |
| `develop` | `main` | `release/*` → `main` | preview | permanent |
| `feature/*` `fix/*` `ui/*` `docs/*` `chore/*` | `develop` | `develop` (PR) | preview per PR | deleted after merge |
| `release/*` | `develop` | `main`, then back into `develop` | preview | deleted after release |
| `hotfix/*` | `main` | `main` and `develop` | preview | deleted after merge |

### Naming

- Lowercase words joined by hyphens, optionally starting with the issue number: `feature/12-nearby-search`.
- One topic per branch. If the title of your PR needs "and", it is probably two branches.

### Day to day

```bash
git switch develop && git pull
git switch -c feature/nearby-search
# … commit …
git push -u origin feature/nearby-search
# open a PR into develop
```

### Releasing

```bash
git switch develop && git pull
git switch -c release/v1.1.0       # only bug fixes from here on
# PR release/v1.1.0 → main, merge with a merge commit
git switch main && git pull
git tag -a v1.1.0 -m "Pinty 1.1.0" && git push origin v1.1.0
# then merge main back into develop
```

Versions follow [Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`. A `hotfix/*` bumps PATCH.

## Pull requests

- Fill in the [PR template](.github/pull_request_template.md).
- **Squash merge** `feature/*`, `fix/*`, `ui/*`, `docs/*` and `chore/*` so each change is one commit on `develop`.
- **Merge commit** for `release/*` and `hotfix/*`, so their history is kept.
- All four CI checks must pass: *Lint*, *API tests + coverage*, *End-to-end (Playwright)* and *Production image + smoke test*.
- Delete the branch after merging.

## Commits

Imperative, present tense, under ~70 characters for the subject: `Add nearby search to the places API`. Explain *why* in the body when it is not obvious.

## Code

- Schema changes go in a **new** file in `source/database/migrations/` — never edit an applied one.
- New endpoints need tests, and a row in `source/server/tests/permissionMatrix.test.js`.
- User content is rendered with `textContent` only — never `innerHTML`.
- Before pushing: `npm run lint && npm run test:coverage && npm run test:e2e` (in `source/`).
