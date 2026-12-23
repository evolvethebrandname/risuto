# Risuto

Pick a mood, a year, a film, a composer, a hero, a heroine or a singer, and Risuto builds a playlist of popular Tamil film songs from 2003 to 2013. The songs play right on the page.

- **YouTube** plays every song for free. You don't need to sign in.
- **Spotify Premium** listeners can sign in, and the songs then play through Spotify inside Risuto.
- **Apple Music** is coming soon.

Don't like a song? Press the × on its row, or the thumbs-down in the player, and it disappears from your playlists. Removed songs are remembered in your browser, and you can bring them back from the "Removed" link under the playlist title.

The home page has three rows, with the song list right below them:

- **Playlists:** all songs, your liked songs, your saved albums and your own playlists.
  - **Liked songs:** press the heart on any song or in the player.
  - **Albums:** an album is one composer plus one mood. Pick both, then press **Save album**.
  - **Your playlists:** press the plus on any song to add it to a playlist or make a new one. Playlists need an account, so you'll be asked to sign in first.
- **Composers:** photos are black and white, and the one you pick turns to colour. **Show all** lists every composer.
- **Moods:** Romantic, Dance, Feel-good, Melody, Motivational and Sad, each with its own icon and colour. The picked mood also colours the rings and the player.

Likes and albums work without an account and stay in your browser. Once you sign in, they're saved to your account too.

**Filters and settings.** The menu button at the top left opens a panel with year, film, hero, heroine and singer. It also has the player choice (YouTube or Spotify) and the look (Grey glass, Cream glass, Night glass or High contrast).

**Accounts are optional.** Sign in with Google or with an emailed link to make playlists, and your likes, albums, removed songs, theme and player choice sync across your devices.

Risuto never hosts any audio itself.

## What counts as "popular"

Risuto starts from films: only released Tamil films, and only the songs from each film's soundtrack. A song is included when its video song from the film has at least 1 million views on YouTube. Views are added up across video uploads of the same song, because older songs are often uploaded by more than one label.

Only video songs from the film count. Audio-only tracks (YouTube "Topic" uploads), lyric videos, jukeboxes, albums, remixes, covers and "not in film" bonus tracks are ignored. A film with no song over the line is left out.

## Where the data comes from

- **Films, songs, singers and composers:** Wikipedia.
- **Hero and heroine:** Wikidata, which records each actor's gender.
- **Videos and view counts:** YouTube search.

Anything that couldn't be found shows as "Unknown".

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The page |
| `assets/style.css` | Look and themes (Grey glass, Cream glass, Night glass, High contrast) |
| `assets/app.js` | Filters, playlist and YouTube player |
| `assets/icons.js` | Mood icons and their colours |
| `assets/composers/` | Composer photos (240 x 240) |
| `assets/spotify.js` | Spotify Premium sign-in and playback |
| `assets/account.js` | Risuto sign-in, saved data and playlists (Firebase) |
| `firestore.rules` | Who can read and change saved data |
| `privacy.html` | Privacy policy |
| `config.js` | Settings, including the Spotify Client ID |
| `data/songs-YYYY.json` | The songs for each year |
| `data/composers.json` | Which photo belongs to which composer, with its credit |

Each song in the data files looks like this:

```json
{"id":"2004-a012","title":"Appadi Podu","movie":"Ghilli","year":2004,"month":4,
 "hero":"Vijay","heroine":"Trisha","composer":"Vidyasagar","singers":["KK","Anuradha Sriram"],
 "mood":"Dance","label":"","yt":"<YouTube video id>","views":192000000}
```

To fix a song, edit its entry in the file for its year. For example, change `"mood"` to fix the mood, or `"yt"` to fix the video.

## Composer photos

The photos come from Wikimedia Commons under Creative Commons BY-SA licences. They are free to reuse if the photographer is credited, so the app lists them under **Photo credits** at the bottom of the page. A composer without a photo shows initials.

To add one, put a square picture in `assets/composers/` and add the composer to `data/composers.json` with the photographer, licence and source page. Only use photos whose licence allows it.

## Run it on your computer

Open a terminal in this folder and run:

```
python -m http.server 8000
```

Then go to http://localhost:8000 in your browser.

YouTube videos won't play if you open `index.html` straight from your files. They need to be served by a web server like the one above.

## Turn on Spotify

1. Sign in at https://developer.spotify.com/dashboard and click **Create app**.
2. Give the app a name and a description. Under **Redirect URIs**, add this site's address, for example `https://evolvethebrandname.github.io/risuto/`.
3. Tick **Web API** and **Web Playback SDK**, then save.
4. Copy the **Client ID** into `config.js`.

Spotify starts every new app in development mode. In that mode, only accounts you add under **User Management** in the dashboard can sign in.

## Accounts and saved data

Sign-in and saved data use Google Firebase (free Spark plan):

- **Firebase Authentication:** Google and email-link sign-in. No passwords.
- **Cloud Firestore:** one record per person at `users/{their id}`, holding `name`, `theme`, `src`, `hidden` (removed song ids), `liked` (liked song ids) and `albums` (saved composer + mood pairs). Each playlist is its own record at `users/{their id}/playlists/{playlist id}`, holding `name`, `songs` (song ids in order) and `created`.
- **`firestore.rules`:** the security rules. Each person can read and change only their own records. Whenever this file changes, paste it into Firebase console → Firestore Database → Rules and click **Publish**.
- **`assets/account.js`:** the sign-in and sync code. It loads the Firebase SDK from Google's CDN, so there is still no build step.
- **`privacy.html`:** the privacy policy, which Google sign-in requires.

The Firebase settings in `config.js` are safe to publish; they only identify the project.

To test sign-in without touching real accounts, run the Firebase emulators (`npx firebase emulators:start --only auth,firestore`) and open `http://localhost:8000/?emulator`.
