# Templates

A template is a small JSON file that describes one activity. It holds plain values only. The app checks every value, refuses keys it does not know, and never runs anything from a file.

Templates that ship with the app are in [`templates/`](../templates). To share your own, open a pull request that adds one file there. It reaches everyone with the next release, so there is no server that could change or track what people use. You can also send a file to a friend, who opens it with **Templates → Import template**.

To start from something you already made, choose **Export as template** in the menu of a profile.

## Example

```json
{
  "format": 1,
  "id": "book-club",
  "name": "Book club",
  "description": "What the club is reading this month.",
  "author": "mara",
  "category": "entertainment",
  "tags": ["reading", "books"],
  "icon": "reading",
  "activity": {
    "kind": "playing",
    "name": "Book club",
    "details": "{activity|Choosing the next book}",
    "state": "Chapter 4",
    "large": { "src": "art:reading", "text": "Open book" },
    "timer": { "type": "elapsed" },
    "buttons": [{ "label": "Join us", "url": "https://example.com/club" }]
  }
}
```

## Fields

| Key | Needed | Value |
| --- | --- | --- |
| `format` | yes | `1` |
| `id` | yes | `a` to `z`, `0` to `9` and `-`, up to 48 characters |
| `name` | yes | Up to 48 characters |
| `description` | no | Up to 160 characters |
| `author` | no | Up to 48 characters |
| `category` | yes | `programming`, `gaming`, `studying`, `productivity`, `music`, `entertainment`, `design`, `streaming` or `personal` |
| `tags` | no | Up to 12 words for the search |
| `icon` | no | A drawing or symbol name from [`app/src/art`](../app/src/art/index.tsx) |
| `needs` | no | What the variables depend on: `detection`, `editor`, `browser`, `media` |
| `subject` | no | First value of `{activity}` |
| `activity` | yes | See below |

### `activity`

| Key | Value |
| --- | --- |
| `kind` | `playing`, `listening`, `watching` or `competing` |
| `name`, `details`, `state` | Up to 128 characters. Give every template a `name`: it is what people see after "Playing". Variables such as `{project}` are allowed, also with a text for when there is no value: `{project\|my project}` |
| `detailsUrl`, `stateUrl` | An `https` address |
| `display` | Which text friends see next to your name: `name`, `details` or `state` |
| `large`, `small` | `src`, `text`, `url`. `src` is `art:` and the name of a drawing, or an `https` address |
| `buttons` | Up to two, each with a `label` (32 characters) and an `https` `url` |
| `timer` | `{"type": "none"}`, `elapsed`, `clock`, `playback`, `countdown` with `minutes`, or `until` with `minute` (minutes after midnight) |
| `party` | `size` and `max` |

A template cannot choose a Discord application, a shortcut, or anything outside these tables.

## What a contribution should be

- Useful to people who do not know you. Personal links and names belong in your own profile.
- Your own words and pictures, or ones you may share. No logos or artwork of games, apps or companies.
- Honest. No text that pretends to be another person, a member of Discord staff or a verified account.

`pnpm test` in `app/` checks every file in `templates/`.
