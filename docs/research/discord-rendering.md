# How the preview is drawn

The preview in the studio is our own drawing of Discord's activity card. This page lists the values and rules it follows. The code is in `app/src/discord`, and `app/e2e/discord.spec.ts` checks the measurements. What can be sent at all is in [discord.md](discord.md).

**Where the values come from:** Discord's client, as it was in December 2026. They are not documented by Discord and can change at any time.

**What was not checked:** the preview was never compared with what a second, signed-in account sees. The tests prove that our card has the values on this page. They do not prove that Discord looks the same on your computer today. See [Not verified](#not-verified).

## Who sees what

| | Friends | You | Member list |
|---|---|---|---|
| Card | yes | yes | one line of text |
| Buttons | up to two | **none** | none |
| Height with everything, dark | 184 px | 100 px | 42 px |

That people cannot see their own buttons is also in [Discord's documentation](https://docs.discord.com/developers/discord-social-sdk/development-guides/setting-rich-presence#setting-buttons).

## The card

Playing, with both pictures, two lines, party, timer and two buttons, in the dark theme, as friends see it. In pixels, from the top left corner of the card:

| Part | x | y | Width | Height |
|---|---|---|---|---|
| Card | 0 | 0 | 268 | 184 |
| Top line | 8 | 8 | 252 | 16 |
| Large picture | 8 | 32 | 60 | 60 |
| Small picture | 48 | 72 | 24 | 24 |
| Text, centred beside the picture | 76 | 35 | 184 | 54 |
| Party and timer | 76 | 73 | 184 | 16 |
| First button | 8 | 104 | 252 | 32 |
| Second button | 8 | 144 | 252 | 32 |

- The popout around the card is 300 wide, with a radius of 8 and 16 of space at the sides. Its banner is 105 high.
- The card has a radius of 8, and 8 of space inside and between its parts. The buttons have 4 more above them.
- The light theme adds a line of 1 px around the card, which makes it 2 px higher.
- The small picture is round and stands 4 px past the corner. Around it is a **hole** in the large picture with a radius of 14, not a ring. The card shows through.
- Text is cut in one line with "…".

**The full profile** uses the same parts with other sizes: 12 of space, a radius of 12, pictures of 100 and 32, and a hole with a radius of 20. Text wraps there, and the buttons stand side by side in the text column.

**The member list** has rows of 248 × 42 with a picture of 32. The line of text is 12/16 px with a symbol of 12 px before it. It shows only the value, without "Playing" in front. `status_display_type` chooses the value, and an empty field falls back to the name.

## Text

| Part | Size and line height | Weight |
|---|---|---|
| Top line | 12 / 16 | 500 |
| Title | 14 / 18 | 600 |
| Other lines, party | 12 / 16 | 400 |
| Timer | 12 / 16, digits of equal width | 400 |
| Button | 14 / 18 | 500 |

Discord's own fonts are not free to use, so the preview does not contain them. It uses **Hanken Grotesk** with `letter-spacing: -0.02em`. Seven strings in Discord's official pictures were on average 1.001 times as wide in it (0.978 to 1.011). The digits of the timer are from **Source Code Pro**. Both are under the SIL Open Font License.

## Colours

| Use | Light | Ash | Dark | Onyx |
|---|---|---|---|---|
| Popout | `#ffffff` | `#393a41` | `#242429` | `#0a0a0c` |
| Card | `#ffffff` | `#3f4048` | `#2c2d32` | `#17181b` |
| Top line, button text, progress | `#28282d` | `#ffffff` | `#fbfbfb` | `#dcdcdf` |
| Title and lines | `#2e2e34` | `#f3f3f4` | `#efeff1` | `#d4d5d8` |
| Party | `#595a63` | `#c5c6ca` | `#abacb2` | `#96979e` |
| Timer | `#01713a` | `#7ecb94` | `#5eb479` | `#41a063` |
| Member list, background | `#fbfbfb` | `#323339` | `#1a1a1e` | `#000000` |
| Member list, text | `#666770` | `#999aa1` | `#81828a` | `#7a7b83` |
| Button, background | G .122 | G .122 | G .122 | G .122 |
| Button, mouse over it | G .161 | G .161 | G .161 | G .2 |
| Button, pressed | G .239 | G .2 | G .2 | G .239 |
| Button, border | G .2 | G .0392 | G .0392 | G .161 |
| Progress, track | G .161 | G .161 | G .161 | G .2 |

**G .x** means `rgba(151, 151, 159, .x)`. The studio offers all four themes. Colours that people with Nitro choose for their profile are not drawn.

## What goes where

| | Playing | Listening | Watching | Competing |
|---|---|---|---|---|
| Top line with `details` | Playing | Listening to {name} | Watching {name} | Competing in {name} |
| Top line without `details` | Playing | Listening to | Watching | Competing in |
| Title | name | details, or the name | details, or the name | details, or the name |
| Second line | details | state | state | state |
| Third line | state, only without a party | `large_text` | none | `large_text` |
| Below | party, timer | timer | timer, episode | timer |
| Progress bar | never | with start and end | with start and end | never |

- Empty lines take no space.
- **Party** is drawn only for Playing, together with the state: `In Queue (1 of 4)`. Without a state it is `1 of 4`.
- **Episode:** Watching shows `S1E2` if `large_text` contains something like "Season 1, Episode 2".
- **Pictures:** a small picture alone takes the place of the large one. Without any picture, the icon of the application is used, or a neutral symbol.

**Timer.** It is a bare time without words: `0:42`, `12:04`, `1:02:03`. It counts from `start`, or from the moment the activity appeared if there is no `start`. So a timer can appear even if none was sent. It counts down if `end` is still to come and the type is not Listening.

**Progress bar.** Elapsed time, bar and total in one row. The bar is 2 px high. The times always have two digits for the minutes: `01:05`.

**Arabic and other scripts written from right to left.** Discord's interface runs from left to right, so the lines stay on the left. The preview does the same, also when the app itself is mirrored.

## Not verified

1. The card, the full profile and the member list as another signed-in account sees them.
2. An exact match of the text. The width was compared only through seven strings in official pictures, and those show an older design.
3. The order of party and timer, the weight of the timer and the space above the buttons. The older official pictures show them differently, and the preview follows the client.
4. The look on macOS, Linux and phones, and at other zoom levels.
5. Right-to-left text in the real client.
6. Symbols. The preview uses its own, not Discord's.
