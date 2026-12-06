# Finding real same-presentation pairs for Lang Compare

## Method

1. Search YouTube (title, channel, duration) for the same talk in another language: AWS 全球中文 / Summit China/Taipei/HK, Amazon Web Services Japan 公式, and English-vs-English repeats (regional Summit keynotes, repeat session codes).
2. YouTube localises titles, so a title alone proves nothing. Example: `x0sXP4Lipqc` and `z8R2Bu9C7y8` show a Japanese title in a Japanese search but are the English upload.
3. Exact length from the watch page (`lengthSeconds`). Require duration ratio <= 1.25 (a dub, repeat or local re-delivery of one deck has near-equal length).
4. For survivors, one Gemini call (YouTube URL by reference, first 300 s of each, low media resolution): "same slide deck/structure?" -> `{same_deck, confidence, evidence}`.

## Candidates tried

| Candidate A | Candidate B | Ratio | Result |
|---|---|---|---|
| EN CEO keynote Q4zmoZfJdEs (2:28:09) | zh recap EppbuUW2aNY (10:28) | 14.2x | fail: recap |
| EN CEO keynote Q4zmoZfJdEs | ja recap 9gaNrMCXM7A (5:36) | 26.5x | fail: recap |
| EN Developer keynote 4AiKCcx825g (1:16:48) | ja recap duKQWmQvZlU (7:11) | 10.7x | fail: recap |
| AWS Summit London 2025 keynote IZtyUCwHxLM (1:01:31) | Summit Poland 2025 keynote Zl25GSri2v4 (1:01:07) | 1.01 | fail: Gemini same_deck=false (0.95); only the intro reel is shared, content is country-specific |
| Summit Zurich / Madrid / Stockholm 2025 keynotes (1:00-1:04) | London / Poland | ~1.0 | not verified; same format as London vs Poland, regional content, so presumed different decks |
| AWS 全球中文 Summit Shanghai/Taipei/HK 2026 | any EN session | n/a | only 1-2 minute highlight reels; no full sessions published |
| Amazon Web Services Japan 公式 Summit Japan 2025 keynote 4VmVjkJmwko (1:26:37) | EN | n/a | Japanese original, no English counterpart |
| AWS Japan re:Cap / Black Belt series | EN | n/a | Japanese-only content, no matching English session |
| Summit NYC 2026 keynote x0sXP4Lipqc | itself | 1.0 | not a pair: one video, two localised titles |

## Conclusion

No convincing same-presentation pair was found in the time-box (zh, ja or en-en). Everything that is in another language is a short recap (10x or more shorter) or a different talk. Regional Summit keynotes share branding but not slides. No pair was added as verified: the hand-checked pairs stay labelled RECAP (`seed: true`) and the duration gate marks them as recaps. A genuine dub needs a source that publishes the same session in two languages (e.g. a re:Invent session with an official Japanese or Chinese redelivery); none surfaced via search. Verification stayed within quota (1 Gemini call).

## Duration gate

`pairs/find` fetches the English video's `lengthSeconds` and marks any candidate with ratio >1.5x or <0.67x as `RECAP`, with the reason "N× shorter than the English talk" (or longer). `duration_ratio` is attached to each pair.

It no longer lowers the confidence: the length says what *kind* of video it is (a recap), not whether it covers the same event, and the old 0.3 cap showed "30% sure" next to pairs checked by hand.
