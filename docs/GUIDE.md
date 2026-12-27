# Guide

## First start

1. **Pick a starting point.** Choose one or more of the examples. You see at once how each looks on Discord.
2. **Make it yours.** Change the words, choose a picture from your computer, and press **Apply**. Friends see it on Discord.

There is no account to make and nothing to set up at Discord. You only need the Discord desktop app. Discord in a browser cannot show an activity from another program.

## Studio

The top shows the activity the way Discord draws it, the bottom is where you change it. Click a part of the preview to jump to its field. **Only you see it** until you press **Apply** (`Ctrl` `Enter`). In private mode it leaves private mode first, and says so.

The title bar always tells what others see right now. It names a profile only after Discord has confirmed it. Until then it says what is missing.

**How long?** beside the button decides how long your pick stays: until the next automatic switch, for some time, or until you switch yourself.

| Part | Good to know |
|---|---|
| Playing | Or Listening, Watching or Competing. Streaming is not possible this way, Discord does not accept it from local programs |
| Name | What people see after "Playing". Empty, it is "Presence Studio", or the name of your own Discord app if you use one |
| First and second line | Up to 128 characters each |
| Picture and badge | Artwork that comes with the app, a picture from your computer, or a public web address |
| Timer | Counts up, down, or until a time |
| Buttons | Up to two, with a link. **You cannot see your own buttons.** Others can |
| Party size | "2 of 4". Discord shows it only for Playing |
| More options | The text in the member list, words that appear on a picture, and links on the lines and pictures |

### The preview

**Friends**, **Me** and **Member list** show what each of them sees, which is not the same: Discord hides your own buttons from you. The sun or moon switches between Discord's themes. Sizes, colours and rules follow Discord's desktop app as it was in December 2026, see [how the preview is drawn](research/discord-rendering.md). It was not compared with what a second account sees, and Discord can change its app at any time, so small differences are possible.

### A picture from your computer

1. Click the picture in the preview, or drop or paste a file onto it. PNG, JPEG, WebP and GIF work.
2. Frame it. A GIF keeps moving.
3. Press **Use picture**. It is in your draft now, and still only on this computer.
4. Press **Apply**. The picture is uploaded and your activity appears. **Save** uploads it as well, but your activity on Discord stays as it is.

Discord can only show pictures that are on the internet, so the app uploads your picture to a free picture service and passes on the link. The first time, it asks if that is all right: anyone who has the link can open the picture. If you say no, nothing is sent and your draft stays. At **img402.dev**, the usual service, a picture can only be deleted by writing to the service. **Pixhost** lets you delete from the app, but it is for adults and GIFs stand still. [What is sent and where](../PRIVACY.md#pictures-from-your-computer)

Pictures you uploaded stay in the picture window, for the picture and the badge of every profile. The same picture is not uploaded twice. If the service ever loses one, choose **Upload again**.

### Live values

Type `{` in a text field, or press **Insert live value**. While the profile is shown, `{time}` or `{project}` is replaced by its value.

The field shows a live value as a word, such as **Project**. Click into the field to see and change the text behind it, and to read where the value comes from.

Not every live value always exists. Give it a text for that case: `{project|a secret project}`. Without one, the whole line stays away while there is no value, because half a sentence is worse than none.

Values that can say more than you want, such as file names and page titles, stay empty until you allow them in **Settings, Privacy**.

## Profiles

One profile holds everything Discord shows. `Ctrl` `1` to `9` opens the first nine. Under **Profile details** you can give a profile a shortcut that works everywhere. It needs `Ctrl`, `Alt` or the Windows or Command key, so that it cannot take a letter you type. The keys `F13` to `F24` work alone.

**Export** makes a file you can share. When you import one, you choose:

- **Add** puts its profiles next to yours. Automatic switches arrive switched off until you look at them, shortcuts and links to apps are left out, and names of new apps stay hidden until you allow them.
- **Replace** brings a backup back as it was. Your presence is paused until you resume it.

## Automatic

### Linked apps

Turn on **App detection**, link an app, and pick a profile for it. The profile is shown while you use the app.

- **Wait before switching** stops flicker while you move between windows.
- **Ignore this app** is for things that should never change anything, such as a password manager.
- **Hide details from inside it** keeps files, pages and tracks of this app out of every profile.

### Schedules and more

An automatic switch reads like a sentence: *When it is weekdays, 09:00 to 17:00 and Visual Studio Code is in front, show Coding.* The first one in the list that matches wins, so put special ones above general ones. While you edit one, it tells you whether each part is true right now.

### Which one wins?

If several things want to decide, the first of these that applies does:

1. Private mode
2. Pause
3. Locked screen or away, if you hide then
4. A profile you picked, for as long as you chose
5. Automatic switches, from top to bottom
6. Linked apps
7. The profile you picked
8. The profile for "when nothing else applies"

The title bar tells you why it shows what it shows: click the name of the profile.

## In the background

Closing the window does not end your presence. A small program goes on, with an icon in the tray: switch profiles, pause, go private, or quit completely. If you want closing to end everything, switch off **Keep running when I close the window**.

It starts with the computer only if you ask for it, in Settings, General.

## Updates

Presence Studio looks for a new version when it starts and every few hours, without opening the window. If there is one, a line under the title says so, with **What's new**, **Update now** and **Remind me later**, which is silent for a day. **Check for updates** in the tray menu or in Settings, Updates looks at once.

**Update now** downloads the new version, checks its signature, installs it and opens the window again. Profiles, automatic switches, settings and what is shown on Discord stay as they are. If something goes wrong, your old version comes back.

Settings, Updates also has the **Beta** channel, for versions that come earlier and are less tested. Going back to Stable keeps your version until a newer stable one is out.

A portable copy does not update itself. Download the new one and keep the folder `data`.

## Keys

| | |
|---|---|
| `Ctrl` `Enter` | Apply |
| `Ctrl` `S` | Save without showing |
| `Ctrl` `Z`, `Ctrl` `Y` | Undo, redo |
| `Ctrl` `1` to `Ctrl` `9` | Open one of the first nine profiles |
| `Esc` | Close what is open |
| `Ctrl` `+`, `Ctrl` `-`, `Ctrl` `0` | Larger, smaller, normal text |
| `Alt` `↑`, `Alt` `↓` | Move a profile, app or automatic switch in its list |

On macOS it is Command instead of `Ctrl`.

## Text size

Settings, Appearance, or `Ctrl` `+` and `Ctrl` `-` make everything larger or smaller, from 80 to 200 %. `Ctrl` `0` goes back.

## Your own Discord app

Nobody needs one. It is for people who want pictures they manage on Discord's developer page, or another name for profiles without a name.

1. Open the [Discord Developer Portal](https://discord.com/developers/applications), choose **New Application** and give it a name.
2. Copy its **Application ID** into **Settings, Discord, Advanced**. One profile can also have its own, under **More options**.

**Use the Presence Studio app** in the same place goes back.

## Something is wrong

| | |
|---|---|
| "Discord is not running" | Start the desktop app. The connection comes by itself, within 20 seconds at most |
| "Discord isn’t answering" | Discord is offline or still starting. The app keeps trying. If it stays, restart Discord |
| "Discord doesn’t know this app" | Only with a Discord app of your own. Compare the ID with the one in the Developer Portal. It is the Application ID, not the public key |
| Connected, but friends see nothing | Discord settings, Activity Privacy: share your activity. Invisible status hides it too |
| My buttons are missing | Discord hides them from you. Ask a friend |
| A change arrives late | Discord allows five changes in 20 seconds. The last one always arrives |
| The old name of the Discord app is still there | Discord remembers it for a while. Restart Discord |

Still stuck? **Settings, Your data, Copy a problem report** gives you a text without names, files or apps for an [issue](https://github.com/RChefo/Presence-Studio/issues).
