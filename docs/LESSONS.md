# Lessons & human-on-the-loop log (Medium raw material)
## Kickoff
- **Human loop:** Spec arrived truncated mid-sentence. Asked for the rest instead of guessing the P1–P3 features. Cost: one round trip. Saved: building the wrong diff engine.
- **Technical:** Spec names Gemini models past the agent's knowledge cutoff. Decision: every model ID is an env var + boot-time health check + fixture fallback, so an unverifiable name can't take the demo down.
- **Process:** No API key in env → fixture-first development. Contract (`docs/CONTRACT.md`) written before parallel agents were launched so backend/frontend can't drift.

## Session interruption
- **Technical:** Background subagents died when the parent session ended, leaving uncommitted partial work. Recovery was cheap only because files were on disk and the contract was fixed. Lesson: tell agents to commit after every milestone, not just per slice.
- **Human loop:** Key handling. The user created a Gemini key mid-build; it went in via a `!`-prefixed silent `read -s` command so the secret never entered the transcript, and `.env` was verified gitignored. Also: user questioned whether `YOUTUBE_API_KEY` was needed. It wasn't (RSS/oEmbed suffice), so we dropped a setup step. Questioning optional dependencies saved time.
