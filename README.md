# AccessMeet

An accessible small-group video meeting application built with React, Tailwind CSS, Node.js, Express, Socket.IO, MongoDB, and browser WebRTC.

**Start here: [WINDOWS-SETUP.md](WINDOWS-SETUP.md).** The guide covers VS Code, Node, MongoDB, configuration, development, production builds, testing, and troubleshooting.

## Included

- Create or join a named room, with an optional password. Guest display names; no account registration.
- Up to six participants per room, with camera and microphone off by default.
- WebRTC audio/video mesh and a separate screen-sharing video track. Multiple people can share; shared computer audio is not captured.
- Socket.IO membership, signaling, chat, media indicators, and caption delivery.
- MongoDB room records and chat history. Rooms expire after 24 hours; sessions expire after 12 hours or at room expiry, whichever is earlier.
- Browser speech-to-text: each participant opts in to captioning their own microphone. Others receive those captions. No recording or server-side transcription.
- Text-to-speech replies: enable “Speak” when sending chat. Every connected participant with spoken replies enabled hears the message using their device’s speech synthesis; ordinary chat remains silent.
- Caption language and size, speech speed, high contrast, larger text, reduced motion, keyboard shortcuts, semantic controls, and screen-reader live regions.
- Plain-text transcript/chat download; invitation copying; pre-meeting device checks; responsive layout.
- Password hashing, signed room admission tokens, origin checks, room-isolated signaling, request/event limits, and six-person capacity enforcement.
- Automated API/Socket.IO tests and a production client build.

## Architecture

```text
React + Tailwind (Vite)
  ├─ HTTP /api → Express → MongoDB (room metadata and chat)
  ├─ Socket.IO → membership, signaling, captions, chat
  ├─ RTCPeerConnection ↔ other browsers (audio/video/screens)
  └─ Web Speech APIs → recognition and speech synthesis
```

Express serves the built React files in production. During development Vite forwards `/api` and `/socket.io` to Express. The client uses same-origin requests; a separate public API URL is not required.

```text
AccessMeet/
  client/
    src/main.jsx            Lobby, meeting, settings, chat, transcript
    src/useMeeting.js       Media lifecycle, Socket.IO, WebRTC peers
    src/useCaptions.js      Browser speech recognition lifecycle
    src/styles.css          Responsive design and accessibility styles
    vite.config.js          Development proxy
    tailwind.config.js
  server/
    app.js                  HTTP API, admission, Socket.IO room events
    store.js                MongoDB schemas and persistence
    index.js                Startup, ICE configuration, shutdown
    test/app.test.js         API and Socket.IO integration tests
    .env.example            Configuration template, no credentials
  docker-compose.yml        Optional local MongoDB
  WINDOWS-SETUP.md
  TESTING.md
  package.json
  package-lock.json         Reproducible dependencies after installation
```

## API and events

| Method | Route | Behavior |
|---|---|---|
| GET | `/api/health` | Process health |
| POST | `/api/rooms` | `{title, password}` → room code |
| POST | `/api/rooms/:code/join` | `{name, password}` → signed token, title, ICE servers |

Socket.IO connects with `auth: {token}`. Clients emit `signal`, `media-state`, `chat`, and `caption`. Server events include `room-ready`, `peer-joined`, `peer-left`, `peer-state`, `signal`, `history`, `chat`, `caption`, `room-warning`, and `room-error`. Signaling targets must belong to the same room. Names are taken from signed admission tokens, not message payloads.

## Data and practical limits

Anyone with a room code and its password (when configured) can join. Display names are self-chosen, not verified identities. There are no host moderation tools, waiting rooms, account system, or recording features.

Room/chat records use MongoDB TTL indexes. Expired records are excluded from access queries immediately, while physical deletion occurs asynchronously. Chat is stored as plaintext in the configured database; use an authenticated, encrypted database deployment for hosted use. The last 100 messages are loaded at join; the client retains up to 200 messages and 100 received caption segments. Captions are transient server events and are not stored in MongoDB. Rejoining loses the local caption transcript. Downloads contain only what that device has loaded, and are not full archival exports.

WebRTC encrypts media in transit. This project does not implement an independently audited identity or end-to-end encryption system. STUN is configured; TURN must be configured for reliable connections across restrictive networks. Mesh media scales poorly beyond small groups, so room capacity is six. Run one Express instance: multiple instances need shared Socket.IO coordination, distributed membership/capacity handling, and appropriate load balancing before deployment.

Speech recognition support varies by browser and may send microphone audio to the browser vendor’s online service. Recognition is not guaranteed offline or in every language. See [MDN: SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition). The app detects API availability, displays recognition errors, and allows people to read others’ captions when local recognition is unavailable. TTS voices depend on the OS/browser. Spoken messages remain visible in chat even if synthesis is unavailable or disabled.

## Development commands

Run from the AccessMeet folder after following configuration steps:

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd test
npm.cmd run build
npm.cmd start
```

Development uses port 5173 for the client and 5000 for Express. Production uses Express on port 5000. Stop development before running production on that port.
