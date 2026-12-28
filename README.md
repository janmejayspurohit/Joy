# Joy

A macOS terminal with split panes, on-device dictation, live system graphs, weather, visual previews and a stay-awake control.

Runs on Apple silicon with macOS 26 or later.

## Install

Open `Joy.dmg` and drag Joy to Applications. Joy is signed with a personal certificate, so the first time macOS blocks it, allow it in System Settings → Privacy & Security → Open Anyway.

## Updates

Joy looks for a newer release on GitHub at most twice a day and downloads it. It installs when the screen locks or you quit Joy, or at once from Joy → Check for Updates…. Terminals keep running. An update must carry the same signature as the Joy it replaces.

This repository is private, so each Mac needs a key once: Settings → Updates asks for a fine-grained GitHub token for this repository, with Contents set to read-only.

## Previews over SSH

In a Joy terminal, `ssh studio` also carries previews: what a chat there opens with `joy-preview` shows in the Joy you connected from, and your answer goes back to that chat. No other host gets this. Both Macs need Joy 0.2.0 or later.

## Files over SSH

Drop a file or a picture on a terminal that is connected with `ssh studio`, or paste a copied one with ⌘V, and Joy puts a copy in a private folder under `/tmp` on the Studio and types where it is there. Other terminals get the path on this Mac.

## Release

Set the new version in `package.json`, commit and push, then:

```sh
npm run release                         # test, package, sign, check, and publish it on GitHub
```

## Build

Needs Node.js 24.22 or later and the Xcode command line tools.

```sh
npm ci
npm test
npm run dev                             # run from source, with its data in ~/.joy-dev
JOY_SIGN_ID="Joy Signing" npm run package   # dist/Joy.app and dist/Joy.dmg
npm run update                          # test, package, then restart the open Joy into it. Terminals keep running.
```

With Joy open, use `npm run update`: after `package` alone, macOS refuses the running copy the microphone until it restarts.

Without `JOY_SIGN_ID` the app gets an ad hoc signature, and macOS asks for the microphone and location again after every build.

## Dictation and recordings

Double-tap space to dictate into the terminal, also from another app while Joy is on screen. When Joy is hidden, minimized, covered or on another desktop, or has no terminal open, the same double tap records instead: what you say is saved as a text file, and double-tapping again stops it. Files go to `~/Desktop/Joy Recordings` unless you choose another folder in Settings → Terminals. File → Show Recordings opens it. Outside Joy this needs the Input Monitoring permission.

## The `joy` command

Available in every Joy terminal.

| Command | Effect |
| --- | --- |
| `joy restart` | Restart Core. Terminals keep running. |
| `joy restart window` | Restart everything but the terminals, which keep running. |
| `joy stop` | Quit Joy and end every terminal. |

## How it fits together

| Part | Role |
| --- | --- |
| `shell/` | The app itself: window, permissions, dictation, weather. Starts the other two. |
| `core/` | Settings and previews, and the link between the window and the terminals |
| `ptyd/` | Owns the shells. A separate process, so they survive window and Core restarts. |
| `web/` | The interface |
| `ear/` | Swift helpers for speech and location |

Data lives in `~/.joy`: `joy.db` holds the settings and `logs/` the logs.

Weather data by [Open-Meteo](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
