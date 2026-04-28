# Project Report: Leaderboard & MHTML Obfuscator

## Goal

Reproduce a pixel-faithful, maintainable leaderboard page from a heavily-obfuscated SharePoint MHTML export — replacing all real employee data with mock data while keeping the design identical.

---

## Source

The input (`Company Leader Board 2025 d-obfuscated (2).html`) was a ~79,000-line MHTML export with minified, obfuscated class names and inlined assets. There was no design spec — the obfuscated file itself was the only reference.

---

## Leaderboard Reconstruction

**CSS extraction.**
The source was searched for the leaderboard-specific CSS block. All class names, color tokens, spacing values, and layout rules were extracted and used verbatim in the output — e.g. `podiumRankBadge`, `podiumAvatarContainer`, `categoryDefault`, `row-2`, `rowMain`, `expandButton`. This was the core of the approach: rather than trying to recreate styles by eye, the exact source identifiers were reused, which guaranteed visual fidelity and made the output resilient to small rendering differences.

**HTML structure.**
The source HTML fragment for the leaderboard component was used as a structural reference. Redundant wrapper `<div>` nesting (common in SharePoint-generated markup) was removed, resulting in a flat, readable template. Dynamic parts (podium, participant list, filters) were reimplemented as JS render functions operating on a clean data model.

**Icon fonts.**
The original page loaded Microsoft's Fluent MDL2 icon font from a SharePoint CDN. To keep the page fully self-contained, the `@fluentui/font-icons-mdl2` npm package was inspected with `fonttools` to identify which subset `.woff` file contained each required glyph. Four subset files were copied locally with `unicode-range` declarations so the browser loads only what it needs.

**Data replacement.**
All real employee data was replaced with 210 generated participants using a seeded PRNG (`xorshift`) for deterministic, reproducible output. Category distribution is skewed to reflect realistic participation patterns (~60% one category, ~30% two, ~10% all three). Year/Quarter/Category filters fully recalculate rankings; the search filter only hides rows without re-ranking.

---

## MHTML Obfuscator

A companion browser-based tool (`obfuscator.html`) for processing MHTML exports before sharing. It parses MIME multipart boundaries, renders a DOM tree for targeted element selection, and applies obfuscation modes (Lorem Ipsum, random names/emails/phones, image stripping, link removal, keyword replacement). Runs entirely client-side — no data leaves the browser.

