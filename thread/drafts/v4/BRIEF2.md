# Second round — read after BRIEF.md (same folder). Where they differ, this file wins.

None of the eight first-round drafts was adopted; no reasons were given. Their first-viewport captures are in `../rejected/*.png` (a–h). Open every one with Read before designing. They are anti-references: your screen must not resemble any of them in structure or look.

What the eight have in common (the likely reason they failed — treat as binding):
- They are all pale, document-like pages made of text rows: a headline sentence, a box of "my to-dos", then a list or table of requirement titles with small red/blue words. They read like reports, not like a product one wants to open.
- Nothing is seen before it is read. The standing complaints are that the screens cannot be taken in at a glance, express too much, and carry too much text. The request is for something trendy and forward-looking, and the project screen may work like a dashboard: it should show the state of a project the way a good status visual does.
- They look alike: system-font grey/white, thin borders, timid colour.

So this round:
- The first viewport is a PICTURE first. One dominant visual form carries "how much is proven, where we are, where the trouble is" before any sentence is read. Text supports the picture, not the reverse. Budget for the first viewport at 1440x900: at most about 60 Korean words outside requirement names, and requirement names themselves may be shortened/hidden until hover, focus or open when the picture stays unambiguous without them (full names must be one interaction away and always available to keyboard and screen readers).
- Commit to a distinct visual identity: a deliberate palette (dark is allowed), confident type scale, real hierarchy, purposeful motion on load and on state change. It should look like a product made this year, not a wireframe. Still no decoration without meaning, no gradients-for-their-own-sake, no glassmorphism, no emoji.
- The rule against ambiguity still binds: every number has a unit and denominator, every colour/shape meaning is stated in words somewhere visible at the point of use (direct labels, not a detached legend), and state is never carried by colour alone. Large clear shapes are fine; tiny dots that must be decoded are not.
- Still required: what needs MY judgment is unmissable; done/normal items have a place; a requirement opens to its detail (tasks, who acts next, verification by type with counts, deliverables, before → after, change/cancel/follow-up from sample.js); find/filter; 1440/1000/860 without horizontal scroll; long titles survive; contrast ≥ 4.5:1 for text; keyboard focus; reduced motion.
- Partial proof must be visible: a requirement that passed three of four verification stages must not look the same as one not started (a first-round weakness).
- Note `ref/core.js` is newer than in round one: p0 now has 13 requirements, the project view has `cancelled` and `progress.state`. Inspect shapes with node first. Use `ref/sample.js` unchanged.

Deliverable, verification and report are as in BRIEF.md (site/ with index.html, project.css, project.js, core.js, sample.js; shots/final-p1-1440.png and final-p1-1440-full.png, plus p0, 1000, 860 and an opened detail). In the report add: one sentence on how your screen differs from all eight rejected ones.
