# Product

## Platform

Web app, desktop only (1440-1600 px wide). No mobile layout.

## Stack

React + Vite + TypeScript + Tailwind; FastAPI on Cloud Run; Firestore; Gemini on Vertex AI (gemini-4-hydrogen, gemini-3.8-flash, gemini-3.8-flash-tts), gemini-embedding-2.

## Users

Conference attendees with little time (first audience: AWS re:Invent 2026), mostly engineers. They arrive between sessions, want to know which talks matter to them, and want long keynotes to point out the moments that matter to them, while the video plays.

## Product Purpose

Clipestry watches talk videos and weaves what matters around what you already know: it picks talks for you, marks topics you know or want to learn, speaks up at the moments that touch them, explains new ideas in your terms, shows where ideas came from and what they replace, and compares the same event across languages.

## Positioning

An Operate tool, not a landing page: the visitor completes tasks (choose talks, watch with a copilot, compare). Brand lives in precise details, not decoration.

## Operating Context

Watching a talk with the copilot speaking; often a quiet room; eyes mostly on the video. Sessions are short and repeated.

## Capabilities and Constraints

- Four trigger types, each with a fixed colour and sound: ✓ familiar ground (green), ★ you wanted this (orange), 📚 where it came from (purple), ⚠ legacy superseded (red). Keep them.
- Marks: green "I know this", orange "I want to learn this"; stored per browser, keyed by topic name.
- Behaviour that must stay: simultaneous seek in Lang Compare, M / Esc map mode, ⏭ Next trigger, spoken alert headlines, alerts spoken one at a time.
- Text no smaller than 11 px (maps included once phase 3 lands).

## Brand Commitments

Direction "threads": the talk timeline is the warp; your marks are coloured threads (green know, orange want); trigger moments are where they cross; lineage and supersedes are threads leaving the talk; Lang Compare is two warps with shared ideas crossing between them. Phased: 1) timeline and trigger lanes, 2) Lang Compare as two aligned columns with threads, 3) only then the overall look (drop the gradients and Inter, weave texture).

## Evidence on Hand

- docs/UX-BACKLOG.md: every finding from the fresh-user review, the detector and the critique, by phase.
- docs/screenshots/: current README screenshots.

## Product Principles

- Eyes stay on the video: nothing in the rail jumps; one fixed alert slot, a queue, a time-ordered history.
- The Now card shows only the current topic.
- One decision per talk: the AI pre-marks topics; you fix a mark only where it's wrong.
- Honest labels: say what is a recap, what is cached, how far a parse reaches.

## Accessibility & Inclusion

Contrast at least 4.5:1 for text; every icon-only control has a text label or tooltip; keyboard: M, Esc, and the main actions reachable.
