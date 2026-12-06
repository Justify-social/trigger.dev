---
"trigger.dev": minor
"@trigger.dev/core": patch
---

`trigger deploy --build-only --output <dir>` bundles a project without logging in or calling the API. `trigger deploy --from <dir>` later deploys that exact bundle, with an access token or GitHub OIDC, after checking its manifest. CI can then bundle unmerged code in a job that holds no deploy credentials.
