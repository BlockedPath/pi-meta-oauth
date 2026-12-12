---
description: Verify pi-meta-oauth release readiness with extension-release
argument-hint: "[instructions]"
subagent: extension-release
fresh: true
---

# Release Verification

Previous test-driver handoff:
{previous}

User instructions: $ARGUMENTS

Run the checklist in `.pi/agents/extension-release.md` against the current
working tree. Recheck any issues in the handoff. Report unresolved failures
as blockers even if the package packs successfully.

Stay within the release agent's edit permissions. Do not stage, commit, tag,
push, publish or modify credentials. Return the verdict, evidence and remaining
user actions, flagging any release, versioning or publication decisions.
