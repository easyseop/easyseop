# Brief: one screen from a blank page — Thread "project" screen

You are a design director designing ONE screen. You are given the product's purpose and its data only. Do NOT look at any existing Thread UI or any other designer's work: do not open anything under /home/user/easyseop/thread/public or /home/user/easyseop/thread/drafts, any other folder of this scratchpad except `ref/` and your own folder, or HANDOFF.md.

## Read first
- `ref/PRODUCT.md` (same folder as this brief) — purpose, users, what each screen must convey, fixed terms, the owner's words. Sections 6–9 describe reactions to earlier looks: the looks themselves ("이어진 공간", purple, floating panels, beads) are history you are free to leave; the reactions about text amount, size and progress visibility are binding.
- /home/user/easyseop/.claude/skills/impeccable/SKILL.md, reference/operate.md, and reference/craft-floor.md (read craft-floor right before writing UI). This is an "Operate" surface. The skill's `impeccable` launcher binary is NOT installed: skip every script command.

## Who, and the question the screen answers
Primary user: a planner in a system development/operations department — not a developer, not a designer — who directs several AIs and people and opens this screen many times a day. With AI doing the building, their real question is: **"Were the things I wanted (the requirements) actually built properly?"**
In 3 seconds the screen must tell: how much is left until the project's goal and where the project is now; what needs MY judgment here; and — without judgment being needed — how much and WHAT has been finished.

The owner's words (binding):
- "It doesn't come in at a glance; too much is expressed; there are too many marks/logos/indicators." → exception-based: a requirement that is fine carries almost no marks; only what needs judgment (decision waiting, verification failed, blocked, "implementer says done but nobody else confirmed", a required verification type with zero checks) gets a mark. One notation per concept.
- "I only want to judge the important parts; minor things should be easy to look up when needed." → few important items first; everything else compact but findable.
- "But I still need to see how much is done and what has been completed, so the normal ones need a place too. Prose list? Road map? Another visual form? I don't have a feel for it yet."
- Small round bead marks whose state is told by a tiny inner shape are NOT clear to them: "make the shape unmistakable or express it another way". Do not represent a requirement's state by a small dot/icon that must be decoded; no legend should be needed.
- "Nothing may be ambiguous." Every number shows its unit and what it is out of; every mark has words; one name per concept.
- Too much text and oversized hero numbers were both rejected earlier. Trendy, forward-looking, meaningful motion only.
Three tests the owner judges by: Is the one thing this screen says readable in 3 seconds? Is anything said twice? Is the heaviest thing on screen the most important thing?

## Data
- `ref/core.js` is a UMD module (browser global `ThreadCore`). Read-only: `const st = ThreadCore.seed(); ThreadCore.handle(st, {method:'GET', path:'projects/p1', query:{}, userId:'u_me'}).body` → project (goal, start, finish, progress, pace, milestones → requirements → tasks, four verification stages per requirement: 구현 · 제3자 기능 검증 · 실사용자 검증 · 운영 배포, `later` = deferred requirements, hidden_tasks). `path:'home'` → the viewer's `decisions` and `handoffs` (each with project.id and requirement.id) and `since`. `ThreadCore.STATUS` = the five status names. Projects p0..p3 (p1 has every state; p0 has 12 requirements, 0 done). Viewers u_me (planner), u_dev, ai_claude. Inspect the real shapes with node first.
- `ref/sample.js` (global `ThreadSample`) holds MADE-UP sample values for information the product does not store yet, so the owner can see how it would look: per requirement, verification by type with counts (`checks`: type, need, pass, fail — only checks by someone other than the implementer count; a type not needed is absent; a needed type with 0 checks is the most important signal), deliverables (산출물), before → after (이전 → 이후), one completed requirement with a post-completion follow-up (완료 후 후속 조치), one requirement whose content changed midway (요구사항 변경: earlier verification no longer counts), a cancelled requirement (취소, reason, excluded from progress). Read the whole file. Use it as is (copy it unmodified into your site); say once on the screen, quietly but unmistakably, that these particular items are "예시 데이터".
- Everything else on screen must be computed from core.js data — never invented. Use the fixed Korean terms from PRODUCT.md §5; all UI text Korean, written style.

## Deliverable
In your own `site/` folder: `index.html`, `project.css`, `project.js`, plus unmodified copies of `core.js` and `sample.js`. No build step, no dependencies, no network requests (system font stack suited to Korean). Renders the project screen for `#p0..#p3` (default p1) and a viewer (small unobtrusive switch u_me / u_dev / ai_claude, default u_me) inside a minimal app frame (product name, list of projects to switch). Working interactions: open a requirement to its detail (tasks, who acts next, verification, deliverables, before→after); find/filter; jump from "my to-dos here" to the exact item; visible keyboard focus; hover states; reduced motion respected. Task links may point to `#`. Holds at 1440, 1000 and 860 wide with no horizontal scroll; survives a 100+ character Korean title; text contrast ≥ 4.5:1; one type scale of 5–6 sizes with clear steps; spacing on a 4px grid; one button vocabulary; all colours as CSS custom properties in :root.

## Verify by looking
Serve your site folder with `python3 -m http.server <your port>` started and stopped inside the same shell command with a timeout; capture with Playwright (`require('playwright')`, `chromium.launch()` no options) at 1440x900, 1000 and 860 for p1 and p0 (u_me), p1 as u_dev, and one opened-detail state, into your `shots/` folder; open them with Read; critique against the three tests and the craft floor; fix in batches; re-capture. Name the final first-viewport capture `shots/final-p1-1440.png` (1440x900, not full page) and a full-page one `shots/final-p1-1440-full.png`. Leave no server running. Do not commit to git or touch /home/user/easyseop.

## Report (Korean, plain)
The one-sentence idea; what the first viewport shows and in what order, and why; which form you used for "everything including what is fine" and why; what you deliberately left out of the first viewport; honest weaknesses of this approach (when it would fail, e.g. 80 requirements); full paths of final screenshots.
