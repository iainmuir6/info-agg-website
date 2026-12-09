# Next Session

## /scroll and Almanac (2026-12-09, /close-session; branch main, pushed through 7a8f435)
- [ ] My Location weather: built and seen only with a stubbed location (Chrome blocks location for 127.0.0.1 here). On the iPhone, open /scroll or /misc, allow location once, and check the "My Location" card leads Almanac. Signed-out visitors to /misc get the prompt too.
- [ ] A live game's 15s polling and Live pill haven't been seen yet: open /scroll Games during a live game.
- [ ] Swipe feel and glass blur checked only in Chrome's split view; check on the iPhone.
- [ ] Podcast latest episodes call Spotify once per show per hour; watch for rate limits in the Vercel logs.

## Home-Screen Icon (2026-11-20, /close-session)
- [x] Pushed `main` with the new home-screen icon (commit d531e56), 2026-11-20.
- [ ] After it deploys, remove the app from the iPhone home screen and add it again; iOS keeps the old icon otherwise.
