# AccessMeet — Windows + VS Code setup

## 1. Install the prerequisites

Use a supported 64-bit Windows installation.

1. Install [Visual Studio Code](https://code.visualstudio.com/). No extensions are required.
2. Install Node.js 22 or newer, preferably a supported LTS release, using the [official Windows installer](https://nodejs.org/en/download/). Keep the option to add Node to PATH. npm is included.
3. Use a desktop browser with WebRTC. Chrome is a useful starting point for testing speech recognition; API support and online speech availability vary. Edge can run video meetings and should be tested for recognition on the target machine. Firefox can participate in meetings and read received captions even when its own speech recognition is unavailable.
4. Set up MongoDB using **one** of the options in step 3 below.
5. Close and reopen VS Code after installing Node so its terminal picks up PATH changes.

In **Terminal → New Terminal**, select PowerShell and verify:

```powershell
node --version
npm.cmd --version
```

Using `npm.cmd` avoids the common Windows PowerShell `npm.ps1 cannot be loaded` execution-policy issue without changing your system policy.

## 2. Extract and open the project

Right-click `AccessMeet.zip` → **Extract All**. Choose a folder you own, for example `C:\Projects`. The ZIP contains an `AccessMeet` folder.

In VS Code choose **File → Open Folder**, then select the folder containing the root `package.json`, `client`, and `server`.

Open a new terminal. If needed, navigate to your actual extraction path:

```powershell
Set-Location 'C:\Projects\AccessMeet'
```

All following commands run from that root folder unless noted otherwise. Do not run them from `client` or `server`.

## 3. Start MongoDB

### Option A — Windows service

Follow [MongoDB’s Windows Community installation guide](https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-windows/). Choose the Community Server MSI, select **Complete**, and enable **Install MongoDB as a Service** during installation. Compass is optional; installing Compass alone does not install the database server.

Check the service from PowerShell:

```powershell
Get-Service MongoDB
```

It should show `Running`. If stopped, open the Windows **Services** application, locate **MongoDB**, and start it (administrator permission may be required). The project’s default connection string is:

```text
mongodb://127.0.0.1:27017/accessmeet
```

MongoDB creates the database and collections on the first write. No manual collection creation or database import is needed.

### Option B — Docker Desktop

If Docker Desktop is already installed and running, use the supplied Compose file:

```powershell
docker compose up -d
docker compose ps
```

This exposes MongoDB only on your computer’s loopback interface and retains data in a named volume. Do not run this alongside another MongoDB server on the same port.

To stop the container while retaining data:

```powershell
docker compose down
```

### Option C — MongoDB Atlas

Create an Atlas database, a database user, and a network access entry for the server’s IP. Copy the driver connection string into `server/.env` as `MONGODB_URI`, with the `accessmeet` database name. Replace the username/password placeholders, URL-encode special password characters, and keep credentials private. An Atlas account is separate from a database user.

## 4. Create the server configuration

Copy the template once:

```powershell
Copy-Item server/.env.example server/.env
```

Generate a random secret:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Copy the output and replace the `TOKEN_SECRET` placeholder in `server/.env`. Keep this secret local. The application deliberately refuses the example secret.

Your local file should look like this, with your generated secret:

```dotenv
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/accessmeet
TOKEN_SECRET=PASTE_YOUR_GENERATED_SECRET_HERE
CLIENT_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,http://localhost:5000,http://127.0.0.1:5000
TURN_URLS=
TURN_USERNAME=
TURN_CREDENTIAL=
TRUST_PROXY=false
```

The `.env` file belongs inside `server`, not at the project root. Save it before starting. Changes require restarting the server. No client `.env` is needed.

## 5. Install dependencies

```powershell
npm.cmd ci
```

This installs the client and server packages. Internet access to the npm registry is required. Keep `package-lock.json`; it records the validated dependency tree.

## 6. Run in development mode

```powershell
npm.cmd run dev
```

Keep the terminal open. Wait for both the Express readiness message and Vite’s local URL. Visit:

```text
http://localhost:5173
```

If Vite reports another port because 5173 is occupied, stop the process using that port or add the actual origin to `CLIENT_ORIGINS` and restart the app.

The backend health route is `http://localhost:5000/api/health`; it should return `{"status":"ok"}` after MongoDB has connected.

Press **Ctrl+C** in the terminal to stop development.

## 7. Try a complete meeting

1. Enter your name and meeting name. Optionally add an eight-character-or-longer room password.
2. Use **Try microphone** and **Try camera** to request browser permission and check your devices. Both begin off.
3. Select **Create meeting** and then **Copy invite**.
4. Open the invite in another browser profile or private window on the same computer. Enter a different name, provide the room password if needed, and join.
5. Use headphones or mute one participant to avoid feedback. Some cameras cannot be shared between two browser processes; use separate devices for a real media test.
6. Enable microphones and cameras. Check each remote tile and audio. Toggle them off and on again.
7. Enable **My captions** for each speaker who wants transcription, with that person’s mic on. Speak a sentence, then pause. Final recognized phrases appear in the video caption strip and **Captions** panel. Other participants receive them without enabling their own transcription.
8. Open **Chat**, type a message, select **Speak**, and send. Recipients who allow spoken replies hear it. Ordinary messages are not spoken. Use **Settings → Test voice** to check synthesis and prime audio playback where required by the browser.
9. Select **Share screen**, choose a screen/window/tab in the browser’s picker, and confirm. The app shares video only. Use **Stop sharing** or the browser’s built-in stop control to end it.
10. Try settings: contrast, larger text, reduced motion, caption size/language, and speech rate. Preferences are saved only in this browser.
11. From **Captions**, choose **Download transcript + chat** before leaving. The file contains the locally retained transcript and chat, not a complete recording.
12. Select **Leave meeting**. Local camera/screen/microphone tracks stop, and other participants see you leave.

Keyboard: Tab/Shift+Tab navigate controls; Enter/Space activate buttons. Alt+M toggles mic, Alt+V toggles camera, Alt+C toggles your transcription when focus is outside a form field. In chat, Enter sends and Shift+Enter adds a line. Browser/OS shortcuts may override these bindings.

## 8. Build and run the production version locally

Stop `npm.cmd run dev` first, then:

```powershell
npm.cmd run check
npm.cmd start
```

Open `http://localhost:5000`. Express now serves the built React app and the real-time API together. MongoDB must still be running. `npm.cmd start` does not build automatically; rebuild after client changes.

## 9. Connect from different computers or deploy

An invite containing `localhost` works only on the computer where it is opened. It is not an internet-accessible meeting link.

For remote participants, deploy the built client and Express server behind a trusted HTTPS endpoint that supports WebSocket upgrades. Point `CLIENT_ORIGINS` at that exact HTTPS origin and set the host’s `PORT` as needed. Keep the server on one instance for this implementation. Do not upload only `client/dist` to a static host and expect chat or signaling to work.

Camera, microphone, and screen sharing require a secure browser context: `localhost` is allowed for development, but an ordinary `http://192.168...` LAN URL is generally insufficient. Use trusted HTTPS for other devices. Configure your reverse proxy to forward HTTP and Socket.IO WebSocket connections. Set `TRUST_PROXY=true` only if exactly one trusted proxy sits in front of Express; otherwise adapt the trust policy to your deployment.

For reliable WebRTC across firewalls/NAT, obtain a TURN service and set:

```dotenv
TURN_URLS=turn:YOUR_RELAY_HOST:3478,turns:YOUR_RELAY_HOST:5349
TURN_USERNAME=YOUR_RELAY_USERNAME
TURN_CREDENTIAL=YOUR_RELAY_PASSWORD
```

These are placeholders; no relay service or credentials are bundled. Restart Express after changes. This app returns the configured ICE credentials to admitted participants, which is necessary for their browser to use the relay. Use short-lived TURN credentials for public deployments; add a credential-issuing integration for your TURN provider rather than leaving a long-lived relay password exposed indefinitely.

Use an authenticated MongoDB deployment with TLS, restrict its network access, and keep `.env` out of Git. An operational public service also needs monitoring, abuse controls, credential rotation, and deployment-specific security review. This package supplies the application, not hosted infrastructure.

## 10. Troubleshooting

| Symptom | What to check |
|---|---|
| `node` or `npm.cmd` not found | Install Node, restart VS Code, check PATH. |
| `npm.ps1 cannot be loaded` | Use `npm.cmd`, as shown throughout this guide. |
| `.env` missing | Copy `server/.env.example` to `server/.env`. |
| Token secret error | Replace the template value with at least 32 random characters. |
| MongoDB connection refused | Start the MongoDB service/container; verify URI and port. |
| Atlas timeout | Check database user, password encoding, IP access list, and internet connectivity. |
| `EADDRINUSE` | Stop the previous AccessMeet process, or change the port and update Vite’s proxy and allowed origins consistently. |
| Create/join request fails | Confirm Express is running and MongoDB connected; check `/api/health`. |
| Origin not allowed | Match scheme, hostname, and port exactly in `CLIENT_ORIGINS`; restart. |
| Room not found | Codes expire after 24 hours. Check the code or create a new room. |
| Room is full | Six connected participants maximum; close unused tabs or leave a room. |
| Camera/mic permission denied | Open the browser’s site permissions, allow access, check Windows privacy settings and other apps using the device, then retry. |
| No video/audio between networks | Configure TURN, check firewall rules, and rejoin. |
| Video present but no remote sound | Unmute the sender, check output volume, click any Play audio/video prompt, and use headphones. |
| My captions disabled | Speech recognition is unavailable in that browser; try a compatible browser. You can still receive others’ captions. |
| Captions stop or show network error | Check network/speech service access; toggle My captions off/on. Select the correct speech language and ensure mic is enabled. |
| Spoken replies silent | Enable Hear spoken replies, test a voice, check system volume and browser playback restrictions. |
| Reconnecting does not recover | Leave and rejoin. Existing media can fail independently of the signaling socket; failed peers are labeled. |
| Database unavailable during meeting | Messages show a send error instead of silently losing data. Restore the database, then retry. |

## Reference documentation

- [Node.js downloads](https://nodejs.org/en/download/)
- [MongoDB Community on Windows](https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-windows/)
- [Speech recognition and its browser limitations](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition)
- [WebRTC overview](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API)

Read `TESTING.md` for automated coverage and the manual acceptance checklist.

