# AccessMeet verification

Run from the project root:

```powershell
npm.cmd run check
```

This builds the React/Tailwind client and runs Node’s test runner against a real HTTP/Socket.IO server using an isolated in-memory database test double. The test double is used only by tests; it is not a production fallback and does not validate a MongoDB installation.

## Automated coverage

- Room creation, optional password policy, valid password admission, incorrect passwords, empty names, malformed codes, and expired rooms.
- Invalid socket tokens and rejected HTTP origins.
- Participant join/leave notifications, signaling delivery within a room and blocked cross-room signaling.
- Chat acknowledgement, server-assigned sender identity, persistence calls, spoken-reply flags, and no cross-room chat.
- Caption delivery with server-assigned names and media-state broadcast.
- Enforcement of a six-participant room capacity.

## Manual acceptance checklist

Use two devices on separate networks over HTTPS with a configured TURN relay for a realistic internet test. Automated API tests do not establish real browser media streams.

- [ ] MongoDB service is running, room/chat records persist across server restarts, and expired records are excluded.
- [ ] Create and password-protect a room; wrong password fails; invite URL joins the right room.
- [ ] Two participants exchange camera video and microphone audio.
- [ ] Camera and microphone off/on changes update remote media and indicators.
- [ ] Camera/microphone permissions denied leave a usable text-only meeting.
- [ ] Screen sharing appears separately; stopping via browser UI clears it remotely.
- [ ] Each speaker’s opt-in captions appear on the other device; mute stops that speaker’s transcription.
- [ ] Unsupported recognition has a visible fallback; a speech service error is shown.
- [ ] Spoken chat is audible when enabled and silent when disabled; ordinary chat is not automatically spoken.
- [ ] Chat reloads on rejoin and transcript downloads contain expected text.
- [ ] Temporary signaling disconnection reconnects and rebuilds peers; permanent failure is shown.
- [ ] Leaving stops all local media and updates other participants.
- [ ] High contrast, text size, motion, caption size, and speech speed respond and persist across reload.
- [ ] Keyboard-only operation reaches every control with visible focus; a screen reader announces chat/transcript.
- [ ] Mobile-width layouts, 200% browser zoom, and long names/messages remain usable.

## Delivery verification

See `VERIFICATION.txt` for the checks actually completed during packaging and any remaining environment limits. Do not interpret this checklist as a claim that every manual test has passed.
