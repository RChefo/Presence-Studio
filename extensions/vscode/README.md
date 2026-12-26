# Presence Studio for editors

Tells the Presence Studio app on this computer what you are working on, so your profiles can use it.

## Setup

1. Start the Presence Studio app.
2. In the app, open **Integrations** and switch on **Editor**.
3. Choose there which details may be shown. File, project and workspace names are off until you allow them.

The status bar shows the connection. Point at it to see exactly what is sent.

## Privacy

- Only the details you allowed in the app leave the editor. File contents, paths and addresses never do.
- Everything goes to the app on this computer, over a connection only you can use. Nothing goes to the internet.
- **Presence Studio: Pause Reporting** stops everything until you resume.
- `presenceStudio.excludedWorkspaces` lists workspaces that are never reported.

## Works in

Visual Studio Code, Cursor, VSCodium and other editors that install VSIX packages. With a remote workspace (SSH, WSL, containers), it runs on your own computer.

Not affiliated with Microsoft or Discord.
