# Privacy

Presence Studio has no account, no server and no telemetry. What you create stays in files on your computer. The only thing it shows others by itself is the activity you chose, to the Discord app on the same computer, which shows it on your profile.

## What it can see, and what is off at the start

Everything below is off until you switch it on.

| Source | Sees | Never sees |
|---|---|---|
| App detection | Which app is in front, when linked apps open and close | Window contents, keys you press, screenshots, messages |
| Editor extension | Language and editing state. Project, workspace, file name and line only if you allow each one | File contents |
| Browser extension | Host name, page title and playing media, only on sites you switch on one by one | Addresses of pages, history, cookies, forms, messages, private windows |
| Media controls | Title, artist and album of what your system says is playing. Browsers are left out unless you switch them on separately | Your library or account |
| Away and lock | How long ago the last input was, whether the screen is locked | What the input was |

Sites for mail, chat and passwords cannot be switched on in the browser extension.

Private mode in the tray hides your presence at once, and stops app detection, media and extensions until you leave it. For each app you can also hide its name or its details. Hiding the details of an editor or browser also stops its extension from reporting, even while another window is in front.

## When it uses the network

| When | Who is asked | What is sent |
|---|---|---|
| When it starts and every six hours, if automatic updates are on, and when you press "Check for updates" or "Update now" | The project's releases on GitHub | A normal web request. No identifier |
| You use a Discord application of your own and press "Ask Discord for its name" or "Load from Discord" | discord.com | The application ID you typed. You are not signed in |
| An image in the editor has a web address | The site that hosts it | A normal image request, without the page it came from |
| You press "Apply" or "Save" on a profile with a new picture from your computer | The free picture service you agreed to: img402.dev, or Pixhost if you chose it | The square you framed. See below |
| You apply one of your uploaded pictures again, or remove it from Pixhost | The same service | A normal request for that picture, or to delete it |

Images you use by web address, and the artwork that comes with the app, are also loaded by Discord to show them to others.

### Pictures from your computer

Discord can only show pictures that are on the internet. When you apply or save a profile with a new picture from your computer, the app uploads the picture to a free picture service and gives Discord its link. Choosing and framing a picture and using it in a draft sends nothing. Before the first upload to a service, the app asks you.

- **Anyone who has the link can open the picture.** Don't upload anything private.
- Only the square you framed is sent, drawn anew. The file's name, the place it was taken, the camera and other hidden details stay on your computer. Your profiles, your name and your Discord account are not sent. Like every website, the service sees your internet address.
- **img402.dev** ([privacy](https://img402.dev/privacy)) keeps pictures of this size without an end date, but does not promise it. You can't delete a picture there from the app, only ask the service by e-mail.
- **Pixhost** ([terms](https://pixhost.to/tos)) lets the app delete a picture. It is only for people of 18 or older.
- Discord may keep its own copy for a while after a picture is deleted.
- A copy of each uploaded picture and its link stay in your data folder, so the same picture isn't sent twice. A picture you chose but never applied is forgotten the next time the window starts, unless a draft still uses it. Neither is part of an export.
- These services are not run by Presence Studio.

Builds made from source have no address for updates and never look for any.

## Your data

- Windows: `%LOCALAPPDATA%\io.github.rchefo.presence-studio`
- macOS: `~/Library/Application Support/Presence Studio`
- Linux: `~/.local/share/presence-studio`
- Portable copy: the folder `data` beside the programs

**Settings → Your data** exports everything as one file, and deletes everything on this computer. Pictures you uploaded stay online, so remove those from Pixhost first. The Windows uninstaller asks whether to delete it too.

There are no log files. The problem report in **Settings → Your data** contains states and counts, no names or texts. You see it before you copy it, and nothing is sent by itself.

## Discord

What you show on Discord is handled by Discord under [its own privacy policy](https://discord.com/privacy). Presence Studio is not affiliated with Discord.

Questions: open an issue in the [repository](https://github.com/RChefo/Presence-Studio/issues), without personal details.
