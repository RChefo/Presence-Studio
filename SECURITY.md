# Security

## Reporting a problem

Please do not open a public issue. Use **Security → Report a vulnerability** in the [repository](https://github.com/RChefo/Presence-Studio), which only the maintainers can read. Say what an attacker could do and how to reproduce it.

Fixes go into the newest version. Older versions get none.

## What counts

- Another user of the computer, a website or a template reaching data or functions it should not.
- An integration reporting more than the user allowed.
- An update being installed without a valid signature.
- Personal data in the problem report.

A program that already runs as the same user can read the same files and use the same pipe. That is the border the operating system draws, and it is not a problem in this app. For example, such a program can take all 32 connections and so keep the window from opening. Your presence and private mode go on as they are.

## How it is built

See "Security boundaries" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#security-boundaries).
