# Daymark

**A calm glass calendar for your desktop.** Your day runs across a living sky, from
morning on the left to night on the right, with your events hanging over a temple by
the river.

![The Today page of Daymark at sunset](docs/pictures/today.jpg)

Free, open source, and your data stays on your computer.

[Install](#install) · [Connect Google Calendar](#connect-google-calendar) ·
[Keep a copy in Google Drive](#keep-a-copy-in-google-drive) · [Your data](#your-data) ·
[Help](#something-doesnt-work)

> **Early version.** It is built and used on Linux. On Windows, automatic tests install it, start
> it and remove it again, but it has only been tried on one real computer so far. On a Mac, only
> automatic tests have run it.

## Install

**[Download Daymark](https://github.com/V16nesh/DayMark/releases/latest)**, then choose the file for
your computer under **Assets**:

| Your computer | File | How to install |
|---|---|---|
| **Windows** | ends in `setup.exe` | Double-click it. The icon is then on your desktop and in the start menu. |
| **Mac** (macOS 13 or newer) | ends in `.dmg` | Open it and drag Daymark onto the Applications folder. Then see the note on the first start below. |
| **Ubuntu, Debian** | ends in `.deb` | Open a terminal in the download folder and enter `sudo apt install ./Daymark-*.deb`. The icon is then in your app menu. |
| **Other Linux** | ends in `.AppImage` | Allow it to run (file properties, or `chmod +x`), then double-click it. |

- **"Windows protected your PC":** Windows shows this because the installer isn't signed. If you
  downloaded it from the page above, click **More info**, then **Run anyway**.
- **The first start on a Mac:** macOS stops Daymark, because Apple hasn't checked it. If you downloaded
  it from the page above, close the message and open **System Settings > Privacy & Security**. Scroll
  down, click **Open Anyway** and confirm. You only need this once for each version.
- **A Mac may ask for your password after an update,** to let the new version use "Daymark Safe
  Storage". That is the key that encrypts your calendar address and your Google sign-in. Enter the
  password of your Mac and click **Always Allow**.
- **The AppImage doesn't start?** It needs FUSE 2. On Arch, for example, that is
  `sudo pacman -S fuse2`.
- **The `.deb` is new.** It builds, but nobody has installed it on a real Ubuntu yet.

**To update**, close Daymark, then download and install the new version the same way.

**To remove it:** on Windows use Settings > Apps > Installed apps. On a Mac, quit Daymark and
move it from the Applications folder to the Bin. On Ubuntu and Debian enter
`sudo apt remove daymark`. An AppImage you just delete. What you entered in Daymark stays on your
computer; see [Your data](#your-data).

### Or build it yourself

You only need this if you want to change Daymark. Install these two free programs first:

- [Git](https://git-scm.com/downloads)
- [Node.js](https://nodejs.org/) 22.12 or newer (npm comes with it)

Then open a terminal (on Windows: **Command Prompt**, on a Mac: **Terminal**) and enter these four
lines, one after the other:

```sh
git clone https://github.com/V16nesh/daymark.git
cd daymark
npm ci
npm run install-app
```

`npm ci` downloads what Daymark needs, about 500 MB. The last line builds the app and installs it,
without administrator rights. From then on you open Daymark by clicking its icon: on Linux in your
app menu, on Windows on the desktop or in the start menu, on a Mac in the **Applications** folder of
your home folder.

- **To update**, close Daymark and enter `git pull`, `npm ci` and `npm run install-app` in the
  `daymark` folder.
- **To remove it** on Linux or a Mac, enter `npm run remove-app` there. On Windows use Settings > Apps >
  Installed apps.
- **Recent Ubuntu versions** block a feature that Daymark's protection needs, so the app may close at
  once. Enter `npm run package` and then `sudo apt install ./dist/*.deb` instead of the last line.
- **Only try it**, without installing: `npm run dev`.

## Connect Google Calendar

This shows your Google events next to your own. Daymark can only read them, never change them.

**1. Copy the address of your calendar**

1. Open [Google Calendar](https://calendar.google.com/calendar/r/settings) in a browser on your
   computer. The link goes straight to its settings.
2. On the left, under **Settings for my calendars**, click your calendar.
3. Scroll to **Integrate calendar**.
4. Copy the **Secret address in iCal format**. It ends in `.ics`.

**2. Paste it into Daymark**

1. Open the settings: the button with the three sliders, at the end of the navigation bar.
2. Scroll down to **Google Calendar**.
3. Paste the address and click **Connect**.

Your events appear at once. While Daymark is open, it looks for changes every ten minutes.
You can connect up to six calendars.

> **Treat this address like a password.** Anyone who has it can read your calendar, so never
> share it or show it in a video. If it gets out, use **Reset** next to it in Google Calendar.

## Keep a copy in Google Drive

This is optional. It keeps a copy of your Daymark data in your own Google Drive and brings it
to your other computers.

1. Open the settings: the button with the three sliders, at the end of the navigation bar.
2. Under **Google account**, click **Sign in with Google**.
3. Your browser opens. Choose your Google account and allow the access. Daymark can only see the
   copy it made itself, not your other files.
4. Go back to Daymark. Do the same on your other computers.

> **This part is new.** If something goes wrong, please
> [open an issue](https://github.com/V16nesh/DayMark/issues) and say what Google or Daymark showed.

- **Add a password if you want privacy.** Without one, Google could technically read the copy,
  including the Health and Money pages. With one, it is encrypted before it leaves your computer.
- **A forgotten password can't be reset.** What is on your computer is not lost, though: you can
  delete the copy and start a new one.

**Did you build Daymark yourself?** Then the sign-in is missing at first, because the registration
with Google isn't part of the source code. [docs/google-sign-in.md](docs/google-sign-in.md) shows how
to get your own `google-client.json`. Never publish that file; Git already leaves it out.

## Add your town and birthday

In the settings, enter your town under **Weather**. The sky then follows your sunrise, sunset and
weather. With your birthday filled in, Daymark greets you on the day.

## What you can do with it

| | |
|---|---|
| ![Calendar](docs/pictures/calendar.jpg) | **Calendar.** Drag over empty hours to make an event, drag it to move it, pull its lower edge to make it longer. |
| ![Lamps on the river in the evening](docs/pictures/evening.jpg) | **Today.** Drag the time on the river to look ahead. Every finished habit lights an oil lamp on the water. |
| ![Habits](docs/pictures/habits.jpg) | **Habits.** Streaks, weeks and months at a glance. |
| ![Money](docs/pictures/money.jpg) | **Money.** Balance, spending, budget, regular payments and savings goals. You enter it yourself; there is no connection to a bank. |

There are also pages for **Fitness** and **Health**, a to-do list and a focus timer.

| Key | What it does |
|---|---|
| `1` to `6` | Today, Calendar, Habits, Fitness, Health, Money |
| `N` | New event |
| `M` | Sound off and on |
| `Esc` | Closes what is open, then goes back to Today |

On a Mac, the red button only hides the window: Daymark stays in the Dock and reminders still come.
To end it, press `⌘Q`.

Reminders only come while Daymark is open. Please don't rely on it for medicines you must not
miss. The Health page is a personal log, not medical advice.

## Your data

Everything you enter stays on your computer, unless you sign in with Google. Daymark has no server
of its own and no tracking.

- **Where it is:** `~/.config/Daymark` on Linux, `%APPDATA%\Daymark` on Windows,
  `~/Library/Application Support/Daymark` on a Mac. Copy that folder to make a backup.
- **It is not encrypted there.** That includes Health and Money. The calendar address and the
  Google sign-in are encrypted if your system offers a key storage that Daymark can use; if not,
  the settings say so.

Daymark contacts others only for what you set up:

| Service | When | What it gets |
|---|---|---|
| Google Calendar | After you connect a calendar | A request for that calendar |
| Google Drive | After you sign in with Google | A copy of your data, in a hidden folder that belongs to Daymark. Daymark can't see your other files |
| [Open-Meteo](https://open-meteo.com/) | When you search for a town, then for its weather | The name you searched for, then a position rounded to about 1 km |

Connected calendars, sound and "Start with the computer" are not part of the copy in Google Drive.
Set them up on each computer.

## Something doesn't work?

- **"Electron uninstall":** Electron's download is missing. Enter `npx install-electron`, then the
  last command again.
- **`npm ci` stops with an error:** check your Node.js version with `node --version`. It has to be
  22.12 or newer.
- **Ubuntu: it closes at once and mentions a sandbox.** Use the `.deb` file, as described under
  [Install](#install).
- **"This version has no Google sign-in":** you have version 0.1.1 or older, so
  [download the new one](https://github.com/V16nesh/DayMark/releases/latest) and install it over the
  old one. If you built Daymark yourself, put your `google-client.json` next to `package.json` and
  enter `npm run install-app` again.
- **Google no longer accepts the calendar address:** copy the secret address again and connect
  it once more.

Anything else? [Open an issue](https://github.com/V16nesh/DayMark/issues) and say which system you
use. Please don't paste your calendar address or your `google-client.json` there.

## Work on it

```sh
npm run dev
npm run typecheck
npm test
```

Many tests use the real widgets in Google Chrome and are skipped without it. Set `CHROME_PATH` if
yours is in an unusual place.

| Folder | What is in it |
|---|---|
| `src/core` | Dates, saved data, habits, to-dos and calendar reading, with no user interface |
| `src/sky` | The background and the maths of sun, moon and light |
| `src/widgets` | The dashboard and the window for events |
| `src/pages` | Calendar, Habits, Fitness, Health and Money |
| `src/sound` | All sounds, made in code |
| `electron` | The desktop side: window, tray, storage and network |

## Licence

MIT, see [LICENSE](LICENSE). Fonts, libraries and weather data come from others: see
[THIRD_PARTY.md](THIRD_PARTY.md). Weather data by [Open-Meteo.com](https://open-meteo.com/),
CC BY 4.0.
