# <img src="public/icon.png" alt="" width="40" align="top"> Zero Game Launcher

From hero to Zero: the launcher that aims to take nothing from your games.

A portable game launcher for Windows, Linux and macOS that gets out of the way when you play.

It started as a fork of
[Heroic Games Launcher](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher)
and is now a full refactor of its code.

Same interface, same stores, same cloud save, cover art and Galaxy code.

Less memory in use while you play, TRULY portable with nothing to install and extra fixes.

<img src="https://zerogamelauncher.github.io/screenshots/zero-red.jpg" alt="The library of Zero Game Launcher">

**[Download the latest release](https://github.com/ZeroGameLauncher/ZeroGameLauncher/releases/latest)** | **[Visit the website](https://zerogamelauncher.github.io/)**

Please test it and report any issue you find. The full code is maintained at least every two weeks.
A new version comes out only when there is something to fix or improve.

## Towards Zero!

<dl><dd>

| | Heroic, where we started | Zero, now | |
|---|---|---|---|
| Files | 1,652 | **639** | $`\color{mediumseagreen}\mathsf{61\%\ fewer}`$ |
| Lines of code | 163,634 | **119,418** | $`\color{mediumseagreen}\mathsf{27\%\ fewer}`$ |
| Source size | 26.6 MB | **8.1 MB** | $`\color{mediumseagreen}\mathsf{69\%\ smaller}`$ |
| Dependencies | 111 | **56** | $`\color{mediumseagreen}\mathsf{50\%\ fewer}`$ |
| Memory, library open | 1 GB | **630 MB** | $`\color{mediumseagreen}\mathsf{37\%\ less}`$ |
| Memory, minimized | 740 MB | **112 MB** | $`\color{mediumseagreen}\mathsf{85\%\ less}`$ |
| Memory, in the tray | 360 MB | **105 MB** | $`\color{mediumseagreen}\mathsf{71\%\ less}`$ |
| Video memory, minimized | 256 MB | **40 MB** | $`\color{mediumseagreen}\mathsf{84\%\ less}`$ |
| Video memory, in the tray | 221 MB | **9 MB** | $`\color{mediumseagreen}\mathsf{96\%\ less}`$ |

Lines of code include styles and tests. Dependencies include the ones only used to
build it. The website in `docs` is not counted. Memory was measured on a library
with 1500+ games.

</dd></dl>

## Get started

<dl><dd>

<details>
	<summary>How to run Zero Game Launcher</summary>

<dl><dd>

1. Download the file for your system from the
	[releases page](https://github.com/ZeroGameLauncher/ZeroGameLauncher/releases):

	| System | File |
	|---|---|
	| Windows | `Zero-Windows-x64-Portable` |
	| Windows on ARM, such as Snapdragon | `Zero-Windows-ARM64-Portable` |
	| Linux | `Zero-Linux-x64-Portable` |
	| Linux on ARM | `Zero-Linux-ARM64-Portable` |
	| macOS on Apple Silicon | `Zero-macOS-ARM64-Portable` |
	| macOS on Intel | `Zero-macOS-x64-Portable` |

2. Unpack it into a folder of its own, anywhere writable, a USB drive included. On Linux
	the drive needs a Linux file system such as ext4, for the games that run with Wine.
	Epic and GOG need Python 3 there, and Steam and GOG Galaxy need Ubuntu 24.04 or a
	system that is as new (glibc 2.39).
3. Start Zero from that folder, with `Zero.exe` on Windows, `Zero` on Linux and `Zero.app`
	on macOS. On macOS, first run `xattr -dr com.apple.quarantine` with the path of the
	folder, once.

The ARM and macOS builds are new. They pass the automatic tests, but nobody has played
real games with them yet.

</dd></dl>

</details>

<details id="update">
	<summary>How to update Zero Game Launcher</summary>

<dl><dd>

**From inside Zero, the easy way:**

1. Click **Update to v...** in the sidebar. It appears when there is a new version.
2. Click **Update Zero**.
3. Click **Restart to update** when the download is done.

Zero checks the signature of every update and only installs genuine ones. Your `data` and
`Games` stay as they are. The check for updates can be turned off in the settings.

**By hand:**

**Only replace the program, never the `data` folder.** It holds your logins, settings
and library. Delete it and they are gone.

| In your folder | What it is | When you update |
|---|---|---|
| `Zero.exe`, or `Zero` on Linux | Starts the launcher | Replace |
| `zero_files` | The launcher itself | Replace |
| `data` | Your logins, settings and library | **Keep** |
| `Games` | Your installed games | **Keep** |

1. Download the new version from the
	[releases page](https://github.com/ZeroGameLauncher/ZeroGameLauncher/releases).
2. Quit the launcher from the tray icon.
3. Delete the items marked "Replace" above.
4. Unpack the new version into the same folder. It only has those items in it.

Coming from a version without `zero_files`? Delete everything in the folder except
`data`, `Games` and your own files first.

</dd></dl>

</details>

</dd></dl>

## Zero Game Launcher Main Features

<dl><dd>

<details>
	<summary><b>Performance: memory and video memory are freed before your game starts</b></summary>

<dl><dd>

Some games pick their settings from the video memory that is free when they
start. Zero Game Launcher gives it back before they look and decide that your computer doesn't have enough GPU memory.

| When | What happens |
|---|---|
| You start a game | The interface and the graphics process end **before** the game runs |
| The game ends | Both come back on their own |
| You minimize or hide the window | Both are unloaded after about 10 seconds |
| You open the window again | The interface loads again |

Launches, downloads and cloud saves run in the backend, so they carry on without
the interface. Hardware acceleration stays on.

Memory, measured on a library with 1500+ games:

| | Heroic | Zero |
|---|---|---|
| Open, scrolling fast | 1 GB, 650 MB video | **630 MB**, 500 MB video |
| Minimized | 740 MB, 256 MB video | **112 MB, 40 MB video** |

**Minimized, Zero uses about 85% less memory and 84% less video memory than
Heroic.** Open, it uses about 37% less memory and 23% less video memory.

Browser games run inside the launcher, so nothing is unloaded when you start one.

</dd></dl>

</details>

<details>
	<summary><b>Truly portable: one folder, nothing to install</b></summary>

<dl><dd>

- Settings, logins and saved covers are in `data`, other caches and logs in
	`tools`, both next to `Zero.exe`.
- New games go to `Games`, next to `Zero.exe`, unless you pick another folder.
- Move the folder or change the drive letter, and saved paths are updated at the
	next start.
- Nothing to install, and no `heroic://` registration on the computer.

`data` holds your store logins, so do not share that folder. Games can still
write their own saves and settings to the Windows profile.

</dd></dl>

</details>

<details>
	<summary><b>Signed and secure updates: one click, and only genuine builds get in</b></summary>

<dl><dd>

- **Update to v...** appears in the sidebar when there is a new version, and shows what is
	new. One click downloads it, another one restarts into it.
- Every update carries a digital signature (Ed25519) and a fingerprint (SHA-256). Zero
	checks both and refuses anything that was changed or doesn't come from this project.
- It never goes back to an older build, and never replaces files while you play.
- If the new version can't be put in place, Zero keeps running the one you have.
- Your `data` and `Games` folders are never touched.
- It asks first, always. The check sends nothing about you and can be turned off.

</dd></dl>

</details>

<details>
	<summary><b>Launch Microsoft Store games, Ubisoft games, .bat files, literally any shortcut or link</b></summary>

<dl><dd>

- Microsoft Store and Xbox app games: pick them from a list of what is installed.
- Ubisoft, Steam and other launchers: paste the link of the game, such as
	`uplay://launch/16232/1`.
- Programs, scripts (`.bat`) and shortcuts (`.lnk`): pick the file.
- Playtime and the Stop button work for all of them. Zero finds the running game, even
	when a script or another launcher started it.
- For a link, or if Zero waits for the wrong program, enter the game's program in its settings,
	under **Advanced**.
- A launch delay in seconds, for all games or for a single one.
- You can also simply drag and drop the icon of your game in Zero interface and it will attempt to add it to your game library automatically.

</dd></dl>

</details>

<details>
	<summary><b>EA games: found automatically, with covers and no login in Zero</b></summary>

<dl><dd>

- On Windows, the installed games of the EA app show up in the library by themselves.
- Play starts them through the EA app, which can ask you to log in there.
- Playtime and the Stop button work, and Zero comes back after the game.
- Games you install or uninstall there appear or disappear in Zero at its next start, or right
	away with the refresh button of the library.
- Installing, updating and uninstalling stay in the EA app.

</dd></dl>

</details>

<details>
	<summary><b>Ubisoft games: found automatically, with every way to start them</b></summary>

<dl><dd>

- On Windows, the installed games of Ubisoft Connect show up in the library by themselves,
	with covers and no login in Zero.
- If a game has several ways to start, such as single player, multiplayer, a map editor or
	settings, Zero asks which one you want and remembers it. You can change it in the
	settings of the game.
- Playtime and the Stop button work, and Zero comes back after the game. If Ubisoft Connect was
	closed before, it comes back once you close Ubisoft Connect too.
- Games you install or uninstall there appear or disappear in Zero at its next start, or right
	away with the refresh button of the library.
- Installing, updating and uninstalling stay in Ubisoft Connect.

</dd></dl>

</details>

<details>
	<summary><b>Steam only when a game needs it, and no trouble with other launchers</b></summary>

<dl><dd>

- Turn on **Start Steam for games that need it** in the settings on Windows. Steam starts in the
	tray before these games, so they find their saves and online features. If Steam was closed
	before, it closes again after the game.
- Many games open a launcher or a settings window first. On Windows, Zero follows what they
	start and only comes back when the game is really over.

</dd></dl>

</details>

<details>
	<summary><b>Drag and drop: drop a game on Zero and it's added, no details to fill in</b></summary>

<dl><dd>

Drag the icon of a game from your desktop or a folder onto the Zero window and confirm.
Zero fills in the name and the path, and looks for the cover. No more pressing Add game
and entering everything by hand.

</dd></dl>

</details>

<details>
	<summary><b>Add games in batch: drop them all in one go</b></summary>

<dl><dd>

Select as many shortcuts, programs or scripts as you like and drop them on the Zero window.
They are all added at once, and Zero looks for their covers.

</dd></dl>

</details>

<details>
	<summary><b>Free games: see what Epic, GOG, Humble and Steam are giving away</b></summary>

<dl><dd>

The Free Games & Deals page lists the games you can keep for free right now. Zero can
also tell you when there is a new one: choose the stores in the general settings. The
list comes from [GamerPower](https://www.gamerpower.com). The number in the sidebar counts
the games that are new since you last looked and not in your library yet.

</dd></dl>

</details>

<details>
	<summary><b>Slick like a console: from Zero to your game and back, with the desktop hidden</b></summary>

<dl><dd>

Turn on **Black screen before and after games** in the settings on Windows. The screen turns
black while a game starts and when it ends, so you go from Zero to the game and back in one
seamless move. Press Esc to close the black screen.

</dd></dl>

</details>

<details>
	<summary>Controller: scroll the library page by page with LT and RT, see the battery level</summary>

<dl><dd>

- The battery of your controller is shown at the top left. Bluetooth controllers
	report the exact percentage, Xbox controllers on the wireless adapter an estimate (~).
- LT and RT move through the library page by page, in console mode as well. Hold them to
	keep going. In console mode, L3 shows only installed games and R3 changes the sorting.
- Turn on **Remember console mode** in the settings, and Zero starts in console mode
	if it was open when you quit.

</dd></dl>

</details>

<details>
	<summary>Customize it: logo, icon colour, theme and a sidebar that hides itself</summary>

<dl><dd>

- Three logos to choose from: worn, clean and cut.
- The program icon in any colour, on a dark or a light tile. The window, the taskbar and
	the tray follow at once, `Zero.exe` at the next start.
- The Zero Red theme, next to the ones from Heroic.
- The menu on the left only shows icons, so more covers fit on the screen. Move the mouse
	over it to see the names. Click the pin at its top to keep it open.

</dd></dl>

</details>

### Heroic fixed, leaner and trimmed down from the extra weight

<dl><dd>

**[Every change since Heroic, with links to the commits](https://zerogamelauncher.github.io/changelog.html)**

<details>
	<summary><b>Fixes: .bat games, the Stop button, moving games and more</b></summary>

<dl><dd>

- Sideloaded `.bat` files start again. They stopped working in Heroic 2.22.2
	([#5926](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/issues/5926)).
- Stop ends the game itself, not only the program that started it.
- A game can't be moved into its own folder anymore, and a move or repair that
	failed is reported as failed.
- A damaged settings file no longer keeps the app from starting.
- GOG and Epic playtime from offline sessions is no longer dropped after 6 hours.
- Search finds titles in any alphabet, with or without accents.
- Zoom, Humble and itch.io downloads and installs can be cancelled, and leave nothing
	half installed behind.
- Uninstalling with "remove settings" really removes the settings and logs of the game.
- The screen stays awake until the last running game ends, not the first one.
- Two controllers no longer repeat each other's buttons, and controllers are not read
	at all while a game has the focus.
- GOG games stay on the beta branch you chose, and can go back to the main one.
- Pausing a GOG or Epic update no longer reports it as finished, and cancelling an
	update doesn't offer to delete the installed game.
- When Steam refuses to start a game, the reason is shown instead of nothing.
- A Steam cloud save conflict you dismiss stays marked as open, and is no longer
	reported as solved.
- Removing a sideloaded game also removes its shortcuts.
- "Add to Steam" repairs a Steam shortcut that still starts Heroic, or Zero from the
	folder it was in before.
- Uninstalling a game no longer complains about Steam running when the game was
	never added to it, and a failed uninstall is no longer reported as done.
- Environment variables work for GOG, Amazon and Zoom games on Windows.
- Importing a backup keeps sideloaded games in the library.
- Humble and itch.io games stay in the library when the store can't be reached for a
	moment.
- You choose which of your itch.io collections are shown in the library.
- Quitting during a download only ends Zero's own download, no longer the one of a
	Heroic running next to it.
- The Modify window of a GOG game says when its info can't be loaded, instead of
	loading forever.
- PlayStation 5 controllers show their own button pictures.
- Going down through the library with a controller no longer jumps to the
	sidebar.
- The Epic, itch.io and Steam login windows can be used with a controller.
- Store pages open logged in.
- Folders in the arguments of a game keep their backslashes, and Amazon games get all
	of their arguments.
- A failed Epic or Amazon download, a failed GOG import and a Zoom or Humble installer
	that crashed are reported as failed. So is a cloud sync that ended too early.
- GOG playtime counts when a game ends without internet.
- Changing the branch of a GOG game no longer resets the DLCs you chose.
- After signing in with another Epic or Amazon account, the games of the earlier one are
	gone.
- Changes in the global settings reach every game right away, without a restart.
- Several settings described something else than what they do. All of their texts can be
	translated now.

</dd></dl>

</details>

<details>
	<summary><b>Leaner: the same features with much less code</b></summary>

<dl><dd>

- Every file was gone through: less code, fewer files and fewer dependencies.
- Texts live in one file per language instead of three, and nowhere else.
- One log viewer for games, installs and the app. It follows new lines, wraps and
	copies.
- Store commands, disk checks and launchers run directly on Windows, without starting
	PowerShell each time.
- Lists are drawn and refreshed only where something changed.
- The Steam and itch.io helpers only run while they are needed.
- Files that did not change are not written again.

</dd></dl>

</details>

<details>
	<summary><b>Removed: installer and usage statistics</b></summary>

<dl><dd>

- Installer
- `heroic://` links. New game shortcuts open Zero directly.
- The Community section of the sidebar: documentation, Discord and donations
- Usage statistics, and the GOG affiliate link. The Free Games & Deals page still uses Heroic's
	affiliate links to Humble and Green Man Gaming, and says so.

</dd></dl>

</details>

</dd></dl>

</dd></dl>

## Bring your data from Heroic - Fully Automated!

<dl><dd>

<details>
	<summary>One click when Zero starts</summary>

<dl><dd>

**It is fully automated: one click, and you are done.** Nothing to copy,
edit or set up by hand.

1. Quit Heroic from the tray icon.
2. Start Zero. It finds the data of Heroic and asks whether to import it. Click
	**Import and restart**.
3. Zero copies the data and restarts with it.

The same import is in the settings, under Import / Export. The question also has a
button that opens Heroic's folder, before and after the import.

It copies your Heroic logins, settings, library and playtime into Zero's `data` folder,
and corrects the saved paths.

- Your Heroic setup is only read. Heroic keeps working as before.
- If Zero already has data, it is kept in a `data.backup-<date>` folder next to
	`data`, so you can go back to it.
- Your games are not moved or downloaded again. Zero starts them from the folder
	they are already in.
- New games keep going to the folder you used in Heroic. To use Zero's `Games`
	folder instead, change the default install path in the settings.

</dd></dl>

</details>

</dd></dl>

## License

<dl><dd>

GPL-3.0, see [COPYING](COPYING).
Zero is an independent project that started from Heroic Games Launcher.
Credit for the original code goes to Heroic's contributors, changes since are
copyrighted to HattDroid.
Game covers belong to their owners.

</dd></dl>
