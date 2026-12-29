# Third-party software and fonts

Daymark itself is under the MIT License, see `LICENSE`. The installed app also
contains the work of others, listed here. In the installed app the full licence
texts are in `resources/licences`, next to this file. On a Mac that is
`Daymark.app/Contents/Resources/licences`.

| Part | Used for | Licence |
|---|---|---|
| [Electron](https://github.com/electron/electron) | Runs the app | MIT |
| Chromium, Node.js and the libraries inside Electron | Part of Electron | Various, see `LICENSES.chromium.html` next to the app, on a Mac in `Contents/Resources` |
| [ical.js](https://github.com/kewisch/ical.js) | Reads calendar files | MPL-2.0 |
| [Instrument Sans](https://github.com/Instrument/instrument-sans) | Font | SIL Open Font License 1.1 |

Weather comes from [Open-Meteo.com](https://open-meteo.com/) and is licensed
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The app rounds
the values and can show them in Fahrenheit. It asks for weather only after you
choose a town.

The tools that build and test the app are not part of what is installed, so
they are not listed.

## ical.js

ical.js is included unchanged, bundled with the app's own code. Its source is
available under the Mozilla Public License 2.0 from
<https://github.com/kewisch/ical.js> and from <https://www.npmjs.com/package/ical.js>;
the version used is in `package-lock.json`. The licence text is in
`node_modules/ical.js/LICENSE` after `npm ci`, and at <https://www.mozilla.org/MPL/2.0/>.

## Fonts

Copyright 2022 The Instrument Sans Project Authors. Licence text:
`src/fonts/InstrumentSans-OFL.txt`.

## Electron

```
Copyright (c) Electron contributors
Copyright (c) 2013-2020 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

```
