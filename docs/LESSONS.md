# Lessons & human-on-the-loop log (Medium raw material)
## Kickoff
- **Human loop:** Spec arrived truncated mid-sentence. Asked for the rest instead of guessing the P1–P3 features. Cost: one round trip. Saved: building the wrong diff engine.
- **Technical:** Spec names Gemini models past the agent's knowledge cutoff. Decision: every model ID is an env var + boot-time health check + fixture fallback, so an unverifiable name can't take the demo down.
- **Process:** No API key in env → fixture-first development. Contract (`docs/CONTRACT.md`) written before parallel agents were launched so backend/frontend can't drift.
