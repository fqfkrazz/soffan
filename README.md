# Soffan

Jellyfin (watch) and Seerr (request) in one app, for Samsung TVs, Google TV, Android phones and tablets, Windows, Mac and Linux. *Soffan* is Swedish for *the sofa*.

[På svenska](README.sv.md) · [Help translate](TRANSLATING.md)

**Status:** a hobby project, made for and tried on a Samsung S95B (2022, Tizen 6.5). Other models have not been tried,
so please tell how it goes. Everything but the one for Samsung TVs is new. The program for the Mac has been tried by machines
only, as nobody here has a Mac. Soffan has no ties to Jellyfin, Seerr, TMDB, Samsung, Google or Apple.

![The home screen, with what has been started and the requests that have arrived](docs/home.png)

*The films in the picture, and their posters, are made up.*

## What it does

- Finds Jellyfin and Seerr on the home network, and signs in to both with your Jellyfin account
- A home screen with what you have started, the next episodes, your own list, what has arrived of your requests,
  recently added titles and trends
- The library with sorting and filters, and **Surprise me** for when you cannot decide
- **Discover**: search and browse trends, upcoming titles, top lists and genres, and request movies or single seasons
- Ratings, the cast and more titles like it, both for what you have and for what you have not. For the latter also where it
  can be streamed or bought in your country
- How much time is left on everything you have started, and when a movie ends if you start it now
- Skips intros and recaps, goes on to the next episode, and asks if you are still there after three in a row
- The other episodes of the season below the timeline, audio tracks, subtitles and technical information
- Trailers from YouTube
- What you have started next to the app's icon on the TV's home screen, with the episode and the time left, on TVs that
  allow it
- A background of your own choice: pictures from your library, colors that blend, a picture of your own, or none
- Your own order of the rows on the home page and of the buttons in the menu
- Several languages. It follows the TV, or you choose in the settings
- And something that hides in the sofa

Nothing has to be installed on your server.

## You need

- Jellyfin **10.9 or newer**
- **Seerr** or Jellyseerr connected to Jellyfin, for requests, Discover and trailers. The rest works without it
- One of these:
  - A Samsung TV from 2018 or later, a computer with [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) on the
    same network, and a Samsung account for the certificate that the TV wants
  - A TV or box with Google TV or Android TV 8 or later
  - A phone or tablet with Android 8 or later
  - A computer with Windows 10 or 11, or Linux, with a 64-bit processor from Intel or AMD
  - A Mac with macOS 13 or later

## Install on a Samsung TV

1. On the TV: open **Apps**, type `12345` on the remote, turn on **Developer mode** and enter the computer's IP
   address. Restart the TV.
2. In Apps2Samsung: choose your TV, find **Soffan** in the catalog and install it. You can also download `Soffan.wgt` from
   the latest release and install that file.
3. Keep a copy of the certificate that Apps2Samsung makes. Updates have to be signed with the same one, otherwise the
   app has to be uninstalled first.

## Install on Google TV, a phone or a tablet

It is the same file everywhere: `Soffan-…-Android.apk` from the latest release. It has been tried on Android 11 to 16. It is made
for Android 8 to 10 too, but nobody has tried it there yet, so please tell if something is wrong.

**On a phone or tablet** you open the file, and allow the app you opened it with to install others. Turn that off again
afterwards. From some time in 2027 Android asks for more before it installs apps from outside Google Play.

**On Google TV:**

1. Download the file.
2. Get it to the TV, for example on a USB stick or with an app that sends files, and open it there. The TV asks whether that
   app may install others. Turn that off again afterwards.
3. Soffan is then among your apps.

## Install on a computer

- **Windows:** download `Soffan-…-Windows.exe` from the latest release and open it. It is installed for you only, and needs no
  administrator. The file is not signed, so Windows warns about an unknown publisher: choose **More info** and **Run anyway**.
  Only do so with a file from the releases here.
- **Ubuntu and Debian:** download `Soffan-…-Linux.deb` and install it with `sudo apt install ./Soffan-…-Linux.deb`.
- **Other Linux:** download `Soffan-…-Linux.AppImage`, allow it to be run as a program, and open it. It does not start where
  the system refuses it a sandbox, as Ubuntu does.

- **Mac:** download `Soffan-…-Mac.dmg`, open it and pull Soffan to **Applications**. It works on Macs with Apple's own
  processors and with Intel. Apple has not checked the program, which costs money every year, so macOS refuses it the first
  time. Then open **System Settings**, **Privacy & Security**, and choose **Open Anyway** at the bottom. Only do so with a
  file from the releases here. Allow it to find devices on the network, or it cannot reach your servers.

The mouse does what you expect: click to choose, the right button goes back, and a double click gives full screen. The
arrows, Enter and Esc work as on a remote control, and the space bar pauses.

## The first start

1. Wait 10–15 seconds while the app looks for Jellyfin, and **check that the address is yours**. Then choose **Sign in
   with Quick Connect** and approve the code in Jellyfin on your phone or computer. No password is typed on the TV.
2. Then comes Seerr. **Check that address too**, and choose **Connect Seerr**.

If the servers are on another network or behind a domain name you enter the addresses yourself, such as
`192.168.1.10:8096` for Jellyfin and `192.168.1.10:5055` for Seerr. Outside the home network `https` is required.

## Playing

- **OK** pauses and plays. **◀ ▶** go 10 seconds back or 30 forward.
- **▼** shows the buttons below the timeline, and once more the episodes of the season.
- **Back** closes what is on top of the picture, and then the video.
- When a button such as **Skip the intro** shows, **OK** presses it and **Back** removes it.

On a phone or tablet a tap on the picture shows the buttons, and another one takes them away. Two quick taps at the right go
30 seconds forward, and at the left 10 back. Pull the timeline to go anywhere, and swipe up for the other episodes.

The skip buttons need to know where the parts are. That comes from chapters in the file with names such as Intro, Recap
or Credits, or from the plugin [Intro Skipper](https://github.com/intro-skipper/intro-skipper) in Jellyfin. It is made
by a third party, not by Jellyfin.

## Security and privacy

- Passwords are never stored. The TV keeps an access token for Jellyfin and a session for Seerr.
- The server at the address you give for Seerr gets access to your Jellyfin account when you connect it. That is why the
  app shows the address first, never connects by itself, and never chooses between several servers.
- Use an ordinary Jellyfin account on the TV, not an administrator.
- No administrator key for Seerr is used.
- Plain `http` is allowed in the home network (and Tailscale) only. It is not encrypted there.
- Soffan collects nothing. The statistics on the page **About Soffan** stay on the TV. Posters in Discover come from
  TMDB, and trailers from YouTube, so they see that somebody at your address is looking.
- When you send a picture from your phone, the TV opens a page on the home network for it. It takes one picture, only with
  the code that the TV shows, and closes when the picture is there, when you leave, and after ten minutes. The picture goes
  unencrypted over the home network, stays on the TV, and is removed when you sign out.
- What you have started can be seen on the TV's home screen by everyone who uses the TV.
- Sign out in the settings and remove the app before you give away the TV.
- **Developer mode** lets the computer with the address you entered install apps on the TV. Do not enter an address that
  somebody else can get.

Found a problem? See [SECURITY.md](SECURITY.md).

## The bridge to Seerr

The TV does not keep Seerr's session cookie. A small bridge moves it to a header that the app can store. It stores
nothing, has no API key and lets only the app's own calls through. It runs in one of two places:

- **In the app.** This is what happens when you enter Seerr's own address. The bridge runs in the TV's background
  service, can only be reached from the TV itself, and needs a key that is made anew every time.
- **On a server**, if the one in the app does not work on your TV. Enter the bridge's address in the app instead.

<details>
<summary>Running the bridge on a server</summary>

Run it on the same machine as Seerr. **Never open port 5056 to the internet.**

As a service on Linux with systemd and Node 18 or newer, as root in this folder:

```
install -d /opt/soffan-bridge
install -m 644 app/service/bridge.js /opt/soffan-bridge/
install -m 644 bridge/soffan-bridge.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now soffan-bridge
```

Or with Docker in the folder `app/service`, with your own address (this command has not been tried):

```
docker run -d --name soffan-bridge --restart unless-stopped \
  --read-only --cap-drop ALL --security-opt no-new-privileges --user node \
  -p 192.168.1.10:5056:5056 -e SEERR_URL=http://192.168.1.10:5055 \
  -v "$PWD/bridge.js:/bridge.js:ro" node:22-alpine node /bridge.js
```

The bridge answers the app only, and only at an address or name that exists at home. If you reach it by another name,
through a proxy with `https`, give it that name with `PUBLIC_HOST=bridge.example.com`.

For trying your own builds the bridge can offer them to Apps2Samsung: run `node bridge/share.js` after packaging, copy
the folder `bridge/share` to the bridge, and add `http://192.168.1.10:5056/soffan/apps.json` as a source. That goes
unencrypted, so use the releases on GitHub for everything else.
</details>

## Known limits

- Trends and search results cannot be sorted or filtered, because Seerr does not support it.
- The country for where to stream or buy is the one chosen in Seerr, in the user's own settings, and otherwise that of the
  TV's language. Seerr does not tell where a title can be rented.
- The texts in Discover's sortable lists follow the display language set in Seerr. Names in the library come from Jellyfin.
- DTS and TrueHD are converted by Jellyfin, since the TV does not play them. Picture subtitles (PGS, DVD) are burned in.
- Requests for 4K in Seerr are not supported.
- **CSRF Protection** in Seerr has to be off, which is the default.
- Languages written from right to left work, but the layout is not mirrored.
- What you have started shows on the home screen of a Samsung TV only, and a picture of your own cannot be the background on
  Google TV yet.
- On phones and tablets a film stops when you leave the app, and it cannot be sent to a TV from there.
- On a computer Jellyfin converts the sound when it is Dolby Digital or DTS, and the picture is then sent unchanged.

## Build and test

The app is plain HTML, CSS and JavaScript. It has to run in the browser of a TV from 2018 (Chromium 56, and Node 4 in
`app/service`), so there is no `?.`, `??`, object spread, flex `gap` or CSS grid. Data from servers is only ever
inserted as text.

```
npm install
npx playwright install chromium
npm test         # with simulated servers on the ports 8096, 5055 and 5056
npm run build    # makes Soffan.wgt
```

To run the app in a browser, run `npm run texts` first and open `app/index.html` in a Chromium started with
`--disable-web-security` and a separate profile.

| Folder | What is there |
|---|---|
| `app/` | The app, and its background service in `app/service/` |
| `lang/` | The texts, one file for each language |
| `tools/build.js` | Checks the texts and packages the app |
| `test/` | Simulated servers and the tests |
| `bridge/` | For running the bridge on a server |
| `desktop/` | The program for Windows, Mac and Linux, which shows `app/` with Electron |
| `android/` | The app for Google TV, phones and tablets, which shows `app/` with ExoPlayer behind it |

The program for computers is built with `npm install` and `npm run build` in `desktop/`. The app for Android needs
`node android/prepare.js`, and then Gradle 9.9 with JDK 17 and the Android SDK: `gradle assembleDebug` in `android/`.
What differs between them goes through `app/js/host.js`.

To release a version: change it in `app/config.xml`, `app/js/util.js` and `desktop/package.json`, and push a tag such as `v0.10.2`.
The app for Android is built unsigned there. Its key is never on GitHub: the owner signs the file with `apksigner` on a
computer of their own, and adds it to the release. Android only takes an update that has the same key as before.
The SHA-256 fingerprint of its certificate, as `apksigner verify --print-certs` shows it, is
`ab339e6d65a28495fe43dbfd838ab36ca06d55e5c80fc646c4ab255ed6bde787`.

## License

Copyright (C) 2027 the authors of Soffan. Soffan is free software under the [GNU General Public License, version 3](LICENSE). The music on
the page **About Soffan** was made for it, and is under the same license.
You may use, change and share it. If you share a changed version, you have to share its source code under the same
license. There is no warranty.

## Thanks

To [Jellyfin](https://jellyfin.org), [Seerr](https://github.com/seerr-team/seerr),
[Intro Skipper](https://github.com/intro-skipper/intro-skipper) and
[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung). [Litefin](https://github.com/MoazSalem/litefin) showed how
to reach the TV's home screen, and [TizenBrew](https://github.com/reisxd/TizenBrew) that a background service can listen
on a port. Movie data and pictures in Discover come from [TMDB](https://www.themoviedb.org), and where titles can be streamed or bought from
[JustWatch](https://www.justwatch.com). Ratings from IMDb and Rotten Tomatoes come through Seerr. Those names belong to their owners, who
have nothing to do with Soffan, and the icons are not their logos. This product uses the TMDB
API but is not endorsed or certified by TMDB.
