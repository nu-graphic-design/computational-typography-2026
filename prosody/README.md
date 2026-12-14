# prosody · web type specimen

A static HTML/CSS/JS build of the Figma frame *Prosody-specimen-21-Whole-specimen-yellow-and-black 2*
(Type-Specimen file, node 16-61901), with the Cavalry animations placed through it.

## Open it
In VS Code, install **Live Server** (it is suggested when you open the folder), then right-click
`index.html` → *Open with Live Server*. Or, in Terminal from this folder: `python3 -m http.server`
and go to http://localhost:8000. (Opening the file straight from Finder also works in most browsers,
but the fonts and videos load more reliably from a local server.)

## Files
- `index.html` – page structure, credits, video slots
- `css/style.css` – colours (#FFF96A / #111), Teachers + Prosody, sizes in Figma px
  (`calc(var(--s) * n)`, exact at 1440 px wide, scales down below)
- `js/main.js` – sets every type section from the Figma coordinates with the live variable font
  (volume → `wght`, pitch → `BSLN`, sustain → `slnt`), draws the mockups, and runs the videos
- `fonts/` – Prosody.woff2/.ttf (from FONTS/Prosody.ttf), Teachers (Google Fonts, OFL)
- `media/` – web versions of the Cavalry renders
- `_build/encode.sh` – how `media/` was made from `../motion/*/renders`

## Where the animations sit
| clip | place | file |
|---|---|---|
| poster beats | hero, staff lines carried across the page | `poster-beats.webm` (VP9 + alpha), `poster-beats.mp4` (Safari) |
| nutcracker equaliser | after weight / baseline / slant, no frame (same yellow) | `nutcracker-equaliser.mp4` |
| wave phrase | full bleed, right above the waterfall of the same pangram | `wave-phrase.webm` (alpha), `.mp4` (Safari) |
| free jazz | after the stylistic alternates, bleeding off the right edge | `prosody-free-jazz.mp4` |
| frog and toad | before the picture-book mockup | `frog-and-toad-spring.mp4` |
| live demo | inside the demo box: her prosody.html from the sound.ui project, in `demo/` (mic needs Live Server / localhost) | `demo/prosody.html` |

Browsers only autoplay muted video, so every clip starts silent and plays when it scrolls into view;
each has a sound button, and turning one on mutes the others. Safari can't show WebM transparency,
so it gets an MP4 flattened onto the same yellow, which looks identical on this page.

## Music
- Laufey, “Lover Girl” (hero) – commercial recording.
- “Dance of the Sugar Plum Fairies”, Kevin MacLeod (incompetech.com), CC BY 3.0.
- “Free Jazz”, Steve Combs, CC BY 4.0.
- *Frog and Toad Are Friends* (Arnold Lobel), read by Sarah's Storytime
