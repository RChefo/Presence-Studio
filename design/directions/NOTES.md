# Presence Studio: three directions

Open `a.html`, `b.html` and `c.html` in a browser. Each is one self-contained file: the main window first, the component sheet below it. The half-circle button in the title bar switches theme. Profiles, Go live, Pause, Private and Ctrl+Enter work. Sources are in `src/`; rebuild with `node src/build.mjs`.

Same content in all three. Navigation is five places instead of eight: **Studio** (Home and Editor), **Profiles** (Templates live behind "New profile"), **Automations**, **Apps** (Integrations included), **Settings**.

## Ranking

1. **C, Lit window.** The only one where you can tell from across the room whether others see you: the whole room lights up or goes dark. It is also the one nobody would mistake for another app, and every user's copy looks different because the colour comes from their own picture.
2. **A, Control room.** The clearest model and the safest build. Draft and live sit side by side, every field is visible, and nothing needs learning. It is less personal and feels more like a tool for professionals.
3. **B, Name tag.** The most charming at first sight, but the least room to grow: editing on the tag gets crowded as soon as a profile needs more than the basic fields.

Pick A over C if the app is mainly for people who tune many profiles all day. Pick C if it is mainly for people who set something up and glance at it.

**Suggested mix:** C's window, light and colour system, with three things from A: the "Only you see this / Others see this now" wording, "Go live and stay for 1 hour", and the number keys on profiles. From B, take the caption-and-counter line under each field for narrow windows.

## A. Control room

**Idea.** Your draft is on the left, what others see is on the right, and one key moves it across. Orange appears only on things other people can see right now, so if nothing is orange, nothing is showing (the logo is the one exception).

| Token | Value |
|---|---|
| Colour, dark | room `#3a3b3d`, panel `#303133`, screen `#1d1e20`, key `#4b4c4f`, text `#f4f4f1` / `#cbccce` / `#b0b2b5` |
| Colour, light | room `#d3d4d1`, panel `#e0e1de`, screen `#f7f7f5`, key `#ecedea`, text `#1b1c1d` / `#3b3d3f` / `#505255` |
| Live | `#ffa31a` with `#1d1000` text, both themes |
| Type | Archivo (width axis used for Live, Draft, Go live), Noto Sans Arabic. 11.5 / 12.5 / 13.5 / 16 / 25 px |
| Space, radius | 4 8 12 16 24 40; radius 3 px; controls 28 px (26 px in a 600 px high window) |
| Motion | 100 ms colour, 180 ms state, `cubic-bezier(.2,.8,.2,1)`; keys travel 2 px |

**Strengths.** No doubt about what is public. All fields on one screen, even at 880 × 600. The colour rule is easy to keep. Best for keyboard use.

**Weaknesses.** Dense for a first-time user. Two full previews use half the window. Grey and orange is the least distinctive palette of the three. More than about eight profiles need a second row or scrolling.

## B. Name tag

**Idea.** A presence is something you wear, so the editor is a printed tag you fill in and the live one hangs beside it with a stamp on it. Each profile is a label with its own coloured band.

| Token | Value |
|---|---|
| Colour, light | liner `#b9d7e6` / `#a5c8da`, stock `#ffffff`, ink `#10181c` / `#3c4a51` / `#55646b`, dashed line `#7a8990` |
| Colour, dark | liner `#1c3440` / `#274654`, stock `#0c161b`, ink `#f3f8fa` / `#bccbd2` / `#9fb1ba` |
| Stamp | `#cf2410` light, `#ff6a4d` dark; plus one band colour per profile |
| Type | Kufam for Latin and Arabic. 11.5 / 13 / 14 / 18 / 21 / 42 px; the name shrinks to fit |
| Space, radius | 4 8 12 16 24 40; tag 20 px, label 12 px, buttons fully round |
| Motion | 120 ms colour, 200 ms state with a slight overshoot; labels lift and tilt |

**Strengths.** Friendly and immediately understood. You edit the thing itself. Latin and Arabic come from one type family and match well.

**Weaknesses.** Kufam's V, W and A are eccentric and tire in long text. Hover text, links and timers would need pop-ups. The live tag is small. The blue is a strong opinion to look at all day. Free space under the tag at 1080 × 720.

## C. Lit window

**Idea.** Your presence is a window seen from the street: lit when others can see it, dark when paused, blinds down when private. The colour of the light comes from the profile's own artwork.

| Token | Value |
|---|---|
| Colour | Two inputs per picture, hue `--h` and strength `--k`. Every other colour is a fixed OKLCH lightness step |
| Dark steps | wall .185, room .225, field .285, cast light .315, lit pane .915, text .965 / .845 / .755 |
| Light steps | wall .855, room .905, field .950, cast light .965, lit pane .990, text .235 / .370 / .440 |
| Type | Fustat for Latin and Arabic. 12 / 13.5 / 14.5 / 18 / 29 / 38 px; large titles in weight 300 |
| Space, radius | 4 8 12 16 24 40; windows square, controls 8 px; controls 32 px |
| Motion | 420 ms for light going on or off and for the blind, 120 ms for controls |

**Strengths.** State is felt before it is read. Quiet, personal, and unlike anything else in the category. The profile switcher is the same picture as the main view. An edit that is not live yet is an unlit line in the lit window. Contrast does not depend on the picture: over all hues, the weakest text pair measured 5.48:1.

**Weaknesses.** Draft and live share one window, so it relies on the unlit line and the note beside it. The tint covers the whole app, which some people will find heavy; it needs a "neutral" setting. Six windows fit the building; more need scrolling. Button links are cut short in the narrow column. Daytime (light theme) is weaker than night, because light on light is subtle.

**Rules to keep if C is built.** Limit colour strength when a picture's hue falls near 265 to 295, so the room never turns Discord-like blurple. Use strength 0 for greyscale pictures. Pause and Private stay reachable while another profile is being edited.

## What was reworked

- **A:** the live side was too similar to the draft, so it got the full orange frame; labels sat too high in buttons; the last field row was cut off at 600 px height.
- **B:** 160 px lost beside the title bar; long names were cut off; the sheet overflowed sideways; the live picture was letterboxed; labels grew to use the space below the tag.
- **C:** the first version lit the window while showing an edit nobody could see yet; Pause and Private vanished while editing another profile; the list preview was missing; the app icon disappeared on dark.

## Checked, in headless Chromium only

- Text contrast, both themes, live, paused and private: at least 4.5:1 (3:1 for large text). Disabled controls are excluded.
- Targets at least 24 × 24 px. Every control has a name. Tab order, visible focus, Space, Enter and Ctrl+Enter work.
- 880 × 600, 1080 × 720, 1440 × 900 and 1920 × 1080, plus a mirrored right-to-left window: nothing cut off, no sideways scrolling. Above 1080 × 720 the mock-up stays centred; a layout for large windows is not designed.
- Reduced motion removes all transitions. No script errors.

**Not checked:** screen readers, the real WebViews (WebView2, WKWebView, WebKitGTK), Windows high contrast, real system trays, macOS menu bar icon size, and the Arabic wording, which needs a native reader. Menus and drag to reorder are drawn, not working.

## Licences

| Item | Licence |
|---|---|
| Archivo, Noto Sans Arabic, Kufam, Fustat | SIL Open Font License 1.1, texts in `src/fonts/`. The files are subsets |
| Phosphor Icons 2.1.1 | MIT, `src/phosphor-LICENSE.txt` |
| Profile pictures, logos, tray icons | Original, drawn for this project |

App and product names in the mock content are examples only. The marks do not use the letter P or the word "Presence", because the name is already used by other projects (see `docs/research/landscape.md`) and may change.
