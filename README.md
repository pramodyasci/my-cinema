# Lumi PWA (formerly My Cinema)
A non-commercial movie and TV recommendation tool using each user's own TMDB Read Access Token, and Google Drive authorization. The code contains no private account details, movie history, token, Google OAuth secret or private Apps Script address. Recommendations are evaluated in the browser. No server or paid AI is required.

## Host
Publish the files on an HTTPS static host, such as GitHub Pages. The Web App Manifest, icon PNGs and service worker enable standalone installation in compatible mobile browsers. No user data or API responses are cached by the service worker. A network connection is required for TMDB and Drive.

## Google OAuth setup
1. Create a Google Cloud project, enable Drive API, configure consent for an external application, create a Web application OAuth client. Use the exact HTTPS Pages origin as the authorized JavaScript origin. Use only the non-sensitive Drive app-data scope.
2. Paste the **public client ID**, not the client secret, into config.js. For testing, Google requires appropriately configured test users; before public release, satisfy Google's current publication/verification requirements. The app optionally accepts a client ID at runtime for developer test purposes.
3. Each user signs in on Google's official screen. The short-lived Google OAuth access token is retained in tab session storage until expiry or disconnect. With explicit **Remember Google connection** opt-in on a personal device, it is also retained in browser local storage until expiry or disconnect so reopening the app can restore it; no refresh token is stored; the user's watchlist and ratings are stored in their own private appDataFolder. TMDB token is optionally saved separately in the same app's private data folder, never shared between accounts. No Google user passwords are collected.
4. To import an older version's history, export a JSON from the old private My Cinema application and import it after connecting the new app's Drive. Import merges by type and TMDB ID, leaving existing records unchanged. It never imports credentials.

## Compliance
This product uses the TMDB API but is not endorsed or certified by TMDB. Users must comply with TMDB's terms, and the app is intended for non-commercial use. Trailer playback uses YouTube's embedded player when provided. The application does not supply movie streams, download files, or offer paid services.

## Getting started as a visitor
Open the deployed GitHub Pages address, then select **Install Lumi** (or Chrome's menu → Install app). Connect Google Drive, enter your personal TMDB API Read Access Token, and use Home, Discover, Match, Actors, and Library. The app saves your watch status and ratings to your own Drive after permission. Poster taps open full title details and available trailers; actor portraits open a separate biography and filmography page. Questions 2–4 default to no preference, so you can answer only the things you care about.

**Deployment status:** the app shell and local/mock checks are ready; the public OAuth client ID is configured and Drive saving was confirmed by the owner in test mode. Public audience publication and fresh-user authorization remain to be verified. No API secret or movie history is included in this repository. The site does not stream full-length films.

The installed app is named Lumi; the Google consent screen may retain the original My Cinema name until the Google Cloud branding is updated. App ID, OAuth client, storage files and website URL remain unchanged.
