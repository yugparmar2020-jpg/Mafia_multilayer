# Mafia Multiplayer — starter MVP

A mobile-first, installable web app with real-time rooms powered by Socket.IO.

## Requirements
- Node.js 18+
- npm

## Run locally
```bash
npm install
npm start
```
Open http://localhost:3000. For testing on phones on the same Wi-Fi, open `http://YOUR_COMPUTER_LAN_IP:3000` on each phone.

## Game flow
- One host is GOD; GOD is not a playable role.
- Minimum 5 playable players (plus GOD).
- Random roles: configured Mafia count, one Doctor, one Detective, remaining Civilians.
- Mafia has 90 seconds, Doctor 30 seconds, Detective 30 seconds, discussion 4 minutes, voting 45 seconds.
- Doctor can protect one living player; Detective gets a private result.
- Ties cause no elimination.
- Mafia wins at parity; civilians win when all Mafia are eliminated.

## Deploy
Deploy this Node app to a host that supports persistent WebSocket connections (for example, a Node service on Render, Railway, or a VPS). Set `PORT` if required. Do not deploy the Socket.IO server as a static-only site.

## Important MVP limitations
- Rooms are held in server memory. Restarting the server clears active rooms.
- GOD is the host and does not receive secret roles.
- Mafia selections require all living Mafia to agree on the same target. If the timer expires without agreement, no one is eliminated.
- This is a functional starter, not a hardened production release. Before public launch, add persistent storage, rate limiting, room ownership/recovery, moderation, anti-cheat auditing, and HTTPS.
- Voice chat is not included. The discussion chat is text-based.
- Sound effects are not bundled; add licensed audio assets and wire them into the phase events before release.
- The role reveal paper animation is included as a CSS animation; role assignment is private and shown through the per-player private state channel.
