# Pictures from the computer: where they go

Looked up and tried on 27 December 2026. The question: how does a picture from the user's computer reach Discord without an account, a key or a visit to the Developer Portal? What the app sends is in [PRIVACY.md](../../PRIVACY.md#pictures-from-your-computer).

## What Discord accepts

- `large_image` and `small_image` take the name of an uploaded picture or an address ([documented](https://docs.discord.com/developers/events/gateway-events#activity-object-activity-asset-image)). Discord fetches the address and shows its own copy to everyone.
- We found no official way for a local program to hand Discord the picture itself without the owner of the application signing in. So a picture from the computer needs a public address.
- An address may have 300 characters in an activity, but Discord's service behind it seems to take only 256. This is not documented. The app refuses longer ones.
- GIF, animated WebP and AVIF can move. Discord seems to decide that by the ending of the address, so it has to end in the real type of the picture.
- Discord may keep a copy for up to a year, judging by the cache header it sends. Deleting a picture at the service does not promise that it disappears at Discord at once. A changed picture needs a new address.
- An address that Discord cannot load is dropped without an error.

## What a service must have

It is free, takes uploads without an account or a key inside the app, gives direct `https` addresses with the right ending, does not delete after hours or days, and allows uploads by a program in its terms.

About 40 services were looked at. Two were chosen:

| | img402.dev | Pixhost |
|---|---|---|
| In the app | the default | a choice |
| How long | up to 1 MB: no end date, not promised. 1 to 10 MB: 30 days | pictures that nobody opens may be removed |
| Deletion | by e-mail to the service | from the app, with a private key |
| Movement (GIF) | kept | the address meant for embedding shows one still frame |
| Size | as sent | at most 500 px at the address meant for embedding |
| Age | | users must be 18 or older |
| Limits | 1,000 pictures a day for one internet address, 100,000 for everybody together | |

The others need an account or a key, keep pictures for a few days or weeks only, do not allow uploads by programs, send something else than the picture to Discord, or did not answer on the day of the test. No service had both, deletion from the app and storage without an end date. So the app offers two, and says before the first upload what each cannot do.

Terms and limits can change. If you know a service that has both, please open an issue.

## What was measured

Made-up pictures of 512 × 512 (PNG with transparency, JPEG, WebP, GIF with 12 frames) were uploaded and fetched again.

| | img402.dev | Pixhost |
|---|---|---|
| Time for one upload | 0.8 to 1.6 s | 0.4 to 0.5 s |
| Comes back | the same bytes | full picture: the same bytes. Embed address: drawn anew at 500 px |
| Transparency | kept | kept |
| Movement (GIF) | kept, 12 frames | embed address: one frame |
| Hidden data in the file | kept, so the app must remove it | not looked at for the embed address |
| Deletion | none | worked. The address led away within 5 s |

Pixhost's address of the full picture would keep movement, but its API description says that this address is not part of what it promises. The app does not build on it.

## How the app uses them

- The app never switches between the two by itself, because the user agreed to one of them.
- The picture is cut and drawn anew on the computer: at most 1024 px, below 1 MB, without the place, camera, comments or file name.
- After each upload the app fetches the address once and checks that a picture is really there.
- The same picture is not sent twice. Its address is found by its contents.
- A copy stays on the computer, so a picture that a service lost can be sent again.
- Only the window uploads. The engine has no network code.

## Tried with the real services

On 27 December 2026 the upload code of the app sent three made-up pictures (`cargo test -p presence-studio real_hosts -- --ignored --nocapture`, which publishes them):

- **img402.dev:** a PNG with transparency and a GIF of 12 frames came back byte for byte, with the right type and an address that ends in `.png` or `.gif`.
- **Pixhost:** a PNG was shown, then deleted with the key the app had kept. Its address led to a "removed" picture right after.

On the same day `app/dev/real-test.mjs` drove the packaged Windows app as a new user would, with img402.dev and the released Discord app: first start, two made-up pictures from the computer (a photo with camera notes in it, and a GIF), own words, Apply, the question, the upload.

- Nothing was sent before Apply, and nothing before the answer to the question.
- Both pictures were public afterwards, without the file's name and the camera notes, the GIF still a GIF.
- Discord confirmed the activity and kept both pictures. Then it was cleared.

## Not verified

How these pictures look to other people. That needs a second account to look from.
