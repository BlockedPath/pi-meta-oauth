---
description: Run the local pi-meta-oauth release checks and fix test failures
argument-hint: "[instructions]"
subagent: test-driver
fresh: true
---

# Release Test

Run `bun run check` from the repository root. Follow the test-driver procedure
in `.pi/agents/test-driver.md` for failures and final validation.

User instructions: $ARGUMENTS

- Limit fixes to minimal source or test edits in this repository.
- Do not stage, commit, tag, push, publish or change credentials.
- Stop and report any product, architecture, scope or test-expectation decision that needs approval.

Include anything the release verifier must recheck in your test report.
