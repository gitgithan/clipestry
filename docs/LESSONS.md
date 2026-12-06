# Lessons & human-on-the-loop log (Medium raw material)

## Kickoff

- **Human loop:** Spec arrived truncated mid-sentence. Asked for the rest instead of guessing the P1–P3 features. Cost: one round trip. Saved: building the wrong diff engine.
- **Technical:** Spec names Gemini models past the agent's knowledge cutoff. Decision: every model ID is an env var + boot-time health check + fixture fallback, so an unverifiable name can't take the demo down.
- **Process:** No API key in env → fixture-first development. Contract (`docs/CONTRACT.md`) written before parallel agents were launched so backend/frontend can't drift.

## Session interruption

- **Technical:** Background subagents died when the parent session ended, leaving uncommitted partial work. Recovery was cheap only because files were on disk and the contract was fixed. Lesson: tell agents to commit after every milestone, not just per slice.
- **Human loop:** Key handling. The user created a Gemini key mid-build; it went in via a `!`-prefixed silent `read -s` command so the secret never entered the transcript, and `.env` was verified gitignored. Also: user questioned whether `YOUTUBE_API_KEY` was needed. It wasn't (RSS/oEmbed suffice), so we dropped a setup step. Questioning optional dependencies saved time.

## P0–P4 build (what actually happened)

**Technical**

- **Parallel agents + a written contract worked.** `docs/CONTRACT.md` was written before any agent started; frontend and backend agents never disagreed on a field. The cost was cleanup: a leftover mock server squatted on :8080 and made the real backend look empty.
- **"It exists" is not "it works."** `models.list()` in the SDK returned 28 of 67 models, so the health check reported three models "missing" that were present. REST returned all 67. Lesson: verify a negative against a second source before acting on it. Related: the two live-voice models only speak `bidiGenerateContent`, so plain `generateContent` calls silently fell back to fixtures, and the app *looked* fine (that is the danger of graceful fallbacks).
- **Graceful fallback hides failures.** Every Gemini failure degrades to a badged fixture. Great for demo safety; but a 429 on three calls meant the live compare returned empty takeaways. Surface degradation loudly (badge + notes), never silently.
- **Cache keys must be normalised.** The UI's request (prefilled URLs) and my curl `{}` hashed differently, so I "warmed" the wrong cache and the screenshot hung 60 s. Fix: hash the resolved request, and include the default video id.
- **Model context limits shape product design.** The keynote (81 min) exceeded the 1M-token window, so the first version silently covered only 0–3600 s. Fix: three parallel windows merged by label (51 s, 21 concepts).
- **YouTube localises titles.** "Japanese" and "Chinese" results were the same English video with auto-translated titles. Never infer language or pairing from a title.
- Tooling gotcha (twice): `pkill -f "<pattern>"` killed my own shell because the command line contained the pattern. Kill by pid.

**Human-on-the-loop**

- **The user's test video was mislabelled.** The link in the spec was a talk show, not the keynote. The backend agent caught it via oEmbed; I surfaced it with the implications and a recommendation; the user said "yes switch". Agents find facts, the human decides what the demo is.
- **The user challenged a weak premise and was right.** I paired English keynotes with foreign-language recaps by topic. The user pointed out that duration mismatch means it's not the same talk. We added a duration gate, mined for real pairs, and found none (docs/PAIRS.md). Honest negative result > a convincing-looking fake pair.
- **Delegation rules need updating mid-flight.** "Commit per slice, no Co-Authored-By" arrived after agents were running; it had to be sent to each agent, and earlier commits needed a history rewrite (verified: 0 trailers, identical trees).
- **Secrets:** the key went in via a silent `read -s` command, never the transcript. The user later highlighted the key line in the IDE; it was deliberately never echoed back.
- **Time-boxing:** with 30 minutes left, the user said "full steam ahead, tell me your choices later." Decisions made on that authority are listed in the final summary.

**Quotable**

- "The model names I couldn't verify all existed. The check that said they didn't was the bug."
- "Same keynote, different language is not the same presentation, and a 14x duration gap proves it."

## Switching Gemini route mid-flight

- **Technical:** Moving from an AI Studio key (free tier, 429s) to Vertex AI with ADC took one config flag, but exposed three provider differences the key path had hidden: Vertex requires a `role` on content, an explicit `mime_type` on YouTube `file_data`, and aggregates a multi-item embedding list into ONE vector. Same SDK, same model names, different contracts: test every call shape on both routes.
- **Resilience beats loyalty to a model:** when `gemini-4-neon` kept returning 429, the user said "don't use neon, stick to the next available model." A fallback chain (`MODEL_FALLBACKS`) means any rate-limited model drops to the next one, with a log line. Result: the full cross-language compare went from "quota-crippled" to live in 42 s.
- **A model that exists may not do the job:** `gemini-4-live` and `gemini-4-live-translate` only support the WebSocket Live API; `gemini-omni-1.2-flash` only the Interactions API. We got live translation and speech from `gemini-3.8-flash` and `gemini-3.8-flash-tts` instead (the TTS model appeared in the model list; nobody had asked for it).
- **Billing UI vs billing reality:** AI Studio showed "Free" and offered only the user's personal billing account while Google Cloud showed the project already linked to the event-credit account. The risk was clicking Continue on the default and silently moving the project off the credits. Read-only `gcloud billing projects describe` settled it.
- Visible bug caught by looking at the screenshot: the English panel header says "re:Invent 2024" because it uses Gemini's own summary title. Always eyeball generated labels.
