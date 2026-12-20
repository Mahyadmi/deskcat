# DeskCat 🐾

![macOS 13+](https://img.shields.io/badge/macOS-13%2B-black?logo=apple) ![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows) ![Swift](https://img.shields.io/badge/Swift-5-orange?logo=swift) ![three.js](https://img.shields.io/badge/three.js-3D-blue) ![License: MIT](https://img.shields.io/badge/License-MIT-green)

A real-time **3D cat** that lives on your desktop, on **macOS and Windows**. It watches your cursor, follows you around, purrs when you pet it, pounces, naps, and eats the treats you give it.

![DeskCat](Resources/showcase.png)

## Download

| Platform | Download |
|---|---|
| 🍎 **macOS 13+** (Apple Silicon & Intel) | [**DeskCat-mac.dmg**](https://github.com/Mahyadmi/deskcat/releases/latest/download/DeskCat-mac.dmg) |
| 🪟 **Windows 10 / 11**, installer | [**DeskCat-Windows-Setup-x64.exe**](https://github.com/Mahyadmi/deskcat/releases/latest/download/DeskCat-Windows-Setup-x64.exe) |
| 🪟 Windows, portable (no install) | [DeskCat-Windows-Portable-x64.exe](https://github.com/Mahyadmi/deskcat/releases/latest/download/DeskCat-Windows-Portable-x64.exe) |
| Windows on ARM | [Setup](https://github.com/Mahyadmi/deskcat/releases/latest/download/DeskCat-Windows-Setup-arm64.exe) · [Portable](https://github.com/Mahyadmi/deskcat/releases/latest/download/DeskCat-Windows-Portable-arm64.exe) |

**Mac:** open the .dmg and drag **DeskCat** into **Applications**. The app isn't notarised by Apple yet, so the first time you open it macOS says *"DeskCat" Not Opened*. Click **Done**, then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to *"DeskCat" was blocked*. You only need to do this once. Or run this in Terminal:
`xattr -dr com.apple.quarantine /Applications/DeskCat.app`
**Windows:** run the installer. If you see *"Windows protected your PC"*, click **More info → Run anyway**.

All releases: [Releases page](https://github.com/Mahyadmi/deskcat/releases)

## Features

**The cat**
- Real-time 3D with soft lighting, shadows and smooth blending between animations
- Its head and eyes turn to follow your cursor; ears twitch, eyes blink, tail sways
- 6 fur colours (ginger, grey, silver, cream, chocolate, black) and any size you like
- Give it a name. The menu bar shows what it's doing ("Mochi is napping")

**What it does**
- **Follows you:** walks after the cursor and runs if you're far away. Or switch on wandering mode and it roams by itself
- **Pet it:** move the cursor back and forth over it. Eyes close, cheeks blush, hearts float up, and it purrs out loud
- **Click it:** it meows (with sound)
- **Drag it:** pick it up by the scruff and carry it; it swings as you move
- **Play:** wiggle the cursor near it and it pounces. Tease it right in front of its face and it swipes a paw
- **Treats:** menu bar → *Give a Treat*. A fish drops and bounces, the cat runs over and eats it
- **Idle life:** looks around, sits down, and falls asleep with floating Zzz. Move the mouse to wake it

**The app**
- Lives in the menu bar (no Dock icon). Right-click the cat for the menu
- Settings window: name, fur, size, personality (lazy ↔ playful), follow or wander, on top of windows or on the desktop behind them, hearts, purr/meow sounds and volume, open at login
- Welcome screen on first launch
- Clicks pass straight through everywhere except on the cat. It never steals focus
- Works on every Space, over full-screen apps, and across monitors. Remembers where you left it
- Sounds are synthesised live, so there are no audio files
- **Bring your own cat:** *Settings → Cat → Use Your Own Cat (.glb)* loads any rigged 3D cat. Animations named idle, walk, run, jump, sit, sleep, eat, call and attack are used automatically

## Build

### macOS

Needs macOS 13 or later and Xcode or the Command Line Tools (`xcode-select --install`).

```bash
git clone https://github.com/Mahyadmi/deskcat.git
cd deskcat
./build.sh --install    # builds, copies to /Applications and opens it
./build.sh --dmg        # or: make a drag-to-install DeskCat-mac.dmg
```

### Windows

Needs Windows 10 or 11 and [Node.js](https://nodejs.org).

```bash
cd deskcat/windows
npm install
npm start                                     # run it
npx electron-builder --win portable --x64     # build a single DeskCat .exe
```

The Windows app lives in the system tray (next to the clock). Right-click the cat or the tray icon for the menu.

## Releases

Publishing a release on GitHub (**Releases → Draft a new release**, with a new tag such as `v2.0.1`) makes GitHub Actions build the Mac .dmg on macOS and the Windows installers on Windows, then publish them on the Releases page. See [.github/workflows/release.yml](.github/workflows/release.yml).

## How it works

| Part | Where | What it does |
|---|---|---|
| App shell | `Sources/` (Swift, AppKit + SwiftUI) | Transparent window that follows the cat, menu bar, settings and welcome windows, treat, sounds, login item |
| 3D engine | `engine/src/engine.js` (three.js) | Renders the cat, blends animations, aims the head at the cursor, runs the cat's brain (state machine), hit-testing, hearts and Zzz |
| Windows shell | `windows/` (Electron) | Same features as the Mac app: transparent click-through window, tray menu, settings and welcome windows, treat, purr and meow (Web Audio) |
| Bridge | `CatWindow.swift` / `windows/preload-cat.js` ↔ `window.DC` | The app sends the mouse position 60 times a second; the engine replies with where the cat is and whether the cursor is on it |

The engine is bundled into a single file (`Resources/web/index.html`). To rebuild it after changing `engine.js`:

```bash
cd engine && npm install && npm run build && cp dist/index.html ../windows/renderer/cat.html
```

## Credits

- 3D cat model and animations: **Vuena**, [free-low-poly-animals-cc0](https://github.com/Vuena/free-low-poly-animals-cc0), CC0 (public domain)
- 3D engine: [three.js](https://threejs.org), MIT licence
- Windows app shell: [Electron](https://www.electronjs.org), MIT licence
- App: Mahyad Mirzabagheri, [mahyad.uk](https://mahyad.uk)

Code is MIT licensed. See [LICENSE](LICENSE).
