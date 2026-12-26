# Guide

## First start

Presence Studio needs an **application ID**. Discord shows every activity under an application, and you make your own once:

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and sign in.
2. Choose **New Application** and give it the name people should see after "Playing".
3. Copy the **Application ID** from General Information and paste it into Presence Studio.

You need the Discord desktop app. Discord in a browser cannot show an activity from another program.

## Studio

The left side is your **draft**. Only you see it. The right side is **live**, and others see it now. Press **Go live** or `Ctrl` `Enter` to move the draft across. While you edit a profile that is live, the button says **Update live**. In private mode it leaves private mode first, and says so.

The light and the word "live" appear only when Discord has confirmed the activity. Until then the right side says what is missing.

Next to the button you choose how long your pick stays: until an automation changes it, for some time, or until you change it.

| Field | Good to know |
|---|---|
| Activity | Playing, Listening, Watching or Competing. Streaming is not possible this way, Discord does not accept it from local programs |
| Name | Leave it empty to show the name of your application |
| Details, State | Two lines, up to 128 characters each |
| Images | Artwork that comes with the app, images you uploaded to your application, or the address of a public image. Your own files are never uploaded |
| Timer | Counts up, down, or until a time |
| Buttons | Up to two, with a link. **You cannot see your own buttons.** Others can |

The preview is ours, and Discord may lay things out differently.

### Variables

Type `{` in a text field, or press **Insert variable**. While the profile is live, `{time}` or `{project}` is replaced by its value.

Not every variable always has a value. Give it a text for that case: `{project|a secret project}`. Without one, the whole line stays away while there is no value, because half a sentence is worse than none.

Variables that can say more than you want, such as file names and page titles, stay empty until you allow them in **Settings, Privacy**.

## Profiles

One profile holds everything Discord shows. Put the ones you use often first, they are the keys in the studio. Under **Name and icon** you can give a profile a shortcut that works everywhere. It needs `Ctrl`, `Alt` or the Windows or Command key, so that it cannot take a letter you type. The keys `F13` to `F24` work alone.

**Export** makes a file you can share. When you import one, you choose:

- **Add** puts its profiles next to yours. Rules arrive switched off until you look at them, shortcuts and links to apps are left out, and names of new apps stay hidden until you allow them.
- **Replace** brings a backup back as it was. Your presence is paused until you resume it.

## Apps

Turn on **App detection**, add an app, and pick a profile for it. The profile is live while you use the app.

- **Wait before switching** stops flicker while you move between windows.
- **Ignore this app** is for things that should never change anything, such as a password manager.
- **Hide details from inside it** keeps files, pages and tracks of this app out of every profile.

## Automations

A rule reads like a sentence: *When it is weekdays, 09:00 to 17:00 and Visual Studio Code is in front, show Coding.* The first rule in the list that matches wins, so put special ones above general ones. The rule editor tells you whether each condition is true right now.

### Which one wins?

If several things want to decide, the first of these that applies does:

1. Private mode
2. Pause
3. Locked screen or away, if you hide then
4. A profile you picked while automations are on, for as long as you chose
5. Rules, from top to bottom
6. Linked apps
7. The profile you picked
8. The profile for "when nothing else applies"

Under the live side the app always tells you why it shows what it shows.

## In the background

Closing the window does not end your presence. A small program goes on, with an icon in the tray: switch profiles, pause, go private, or quit completely. If you want closing to end everything, switch off **Keep running when I close the window**.

It starts with the computer only if you ask for it, in Settings, General.

## Updates

Presence Studio looks for a new version when it starts and every few hours, without opening the window. If there is one, a line under the title says so, with **What's new**, **Update now** and **Remind me later**, which is silent for a day. **Check for updates** in the tray menu or in Settings, Updates looks at once.

**Update now** downloads the new version, checks its signature, installs it and opens the window again. Profiles, automations, settings and what is shown on Discord stay as they are. If something goes wrong, your old version comes back.

Settings, Updates also has the **Beta** channel, for versions that come earlier and are less tested. Going back to Stable keeps your version until a newer stable one is out.

A portable copy does not update itself. Download the new one and keep the folder `data`.

## Text size

Settings, Appearance, or `Ctrl` `+` and `Ctrl` `-` make everything larger or smaller, from 80 to 200 %. `Ctrl` `0` goes back.

## Something is wrong

| | |
|---|---|
| "Discord is not running" | Start the desktop app. The connection comes by itself, within 20 seconds at most |
| "Discord refused the application" | Compare the ID with the one in the Developer Portal. It is the Application ID, not the public key |
| Connected, but friends see nothing | Discord settings, Activity Privacy: share your activity. Invisible status hides it too |
| My buttons are missing | Discord hides them from you. Ask a friend |
| A change arrives late | Discord allows five changes in 20 seconds. The last one always arrives |
| The old application name is still there | Discord remembers it for a while. Restart Discord |

Still stuck? **Settings, Your data, Copy a problem report** gives you a text without names, files or apps for an [issue](https://github.com/RChefo/Presence-Studio/issues).
