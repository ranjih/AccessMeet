import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Server } from 'socket.io';
import { createServer } from 'node:http';
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const scrypt = promisify(scryptCallback);
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const codePattern = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/;
const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
async function passwordMatches(password, stored) {
  const actual = await passwordHash(password, stored.split(':')[0]);
  return timingSafeEqual(Buffer.from(actual), Buffer.from(stored));
}
export function createApp({ store, secret, origins = [], iceServers = [{ urls: 'stun:stun.l.google.com:19302' }], trustProxy = false }) {
  if (!secret || secret.length < 32 || secret.startsWith('replace-this')) throw new Error('Set TOKEN_SECRET to a random value of at least 32 characters.');
  const app = express();
  const http = createServer(app);
  if (trustProxy) app.set('trust proxy', 1);
  const allowed = origin => !origin || origins.includes(origin);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'connect-src': ["'self'", 'ws:', 'wss:'], 'img-src': ["'self'", 'data:'], 'media-src': ["'self'", 'blob:'], 'script-src': ["'self'"], 'upgrade-insecure-requests': null } } }));
  app.use((req, res, next) => {
    if (!allowed(req.headers.origin)) return res.status(403).json({ error: 'Origin not allowed.' });
    next();
  });
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 80, standardHeaders: 'draft-7', legacyHeaders: false }));
  const authLimit = rateLimit({ windowMs: 60_000, limit: 20, message: { error: 'Too many attempts. Try again in a minute.' } });
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.post('/api/rooms', authLimit, asyncRoute(async (req, res) => {
    const title = clean(req.body.title, 80) || 'An accessible conversation';
    const password = clean(req.body.password, 128);
    if (password && password.length < 8) return res.status(400).json({ error: 'Use at least 8 characters for the room password.' });
    const code = randomBytes(6).toString('hex').match(/.{4}/g).join('-');
    await store.create({ code, title, passwordHash: password ? await passwordHash(password) : '', expiresAt: new Date(Date.now() + 86400_000) });
    res.status(201).json({ code, title });
  }));
  const sign = payload => {
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${data}.${createHmac('sha256', secret).update(data).digest('base64url')}`;
  };
  function verify(token) {
    if (typeof token !== 'string' || token.length > 2048) throw new Error('Invalid session.');
    const [data, signature] = token.split('.');
    const expected = createHmac('sha256', secret).update(data || '').digest('base64url');
    if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new Error('Invalid session.');
    const value = JSON.parse(Buffer.from(data, 'base64url').toString());
    if (value.exp < Date.now()) throw new Error('Session expired. Please rejoin.');
    return value;
  }
  app.post('/api/rooms/:code/join', authLimit, asyncRoute(async (req, res) => {
    const code = req.params.code.toLowerCase();
    if (!codePattern.test(code)) return res.status(400).json({ error: 'Enter a valid meeting code.' });
    const name = clean(req.body.name, 40);
    if (!name) return res.status(400).json({ error: 'Enter your display name.' });
    const room = await store.get(code);
    if (!room) return res.status(404).json({ error: 'Meeting not found or expired.' });
    if (room.passwordHash && !await passwordMatches(clean(req.body.password, 128), room.passwordHash)) return res.status(403).json({ error: 'Incorrect room password.' });
    const exp = Math.min(Date.now() + 12 * 3600_000, new Date(room.expiresAt).getTime());
    res.json({ token: sign({ code, name, exp }), title: room.title, code, iceServers });
  }));
  const io = new Server(http, { cors: { origin: origins, methods: ['GET', 'POST'] }, allowRequest: (req, cb) => cb(null, allowed(req.headers.origin)), maxHttpBufferSize: 64_000 });
  const rooms = new Map();
  const publicPeer = socket => ({ id: socket.id, name: socket.data.name, media: socket.data.media });
  io.use(async (socket, next) => {
    try {
      const session = verify(socket.handshake.auth.token);
      const room = await store.get(session.code);
      if (!room) throw new Error('Meeting expired.');
      Object.assign(socket.data, session, { expiresAt: room.expiresAt, media: { mic: false, camera: false, screen: false } });
      next();
    } catch (error) { next(new Error(error.message === 'Meeting expired.' ? error.message : 'Session invalid or expired. Please rejoin.')); }
  });
  io.on('connection', socket => {
    const code = socket.data.code;
    const members = rooms.get(code) || new Set();
    if (members.size >= 6) { socket.emit('room-error', 'This meeting is full (6 people maximum).'); socket.disconnect(true); return; }
    rooms.set(code, members);
    const peers = [...members].map(id => io.sockets.sockets.get(id)).filter(Boolean).map(publicPeer);
    members.add(socket.id);
    socket.join(code);
    socket.emit('room-ready', { selfId: socket.id, peers });
    store.history(code).then(history => socket.emit('history', history)).catch(() => socket.emit('room-warning', 'Chat history could not be loaded.'));
    socket.to(code).emit('peer-joined', publicPeer(socket));
    const expiry = setTimeout(() => { socket.emit('room-error', 'Your meeting session has expired.'); socket.disconnect(true); }, Math.max(0, socket.data.exp - Date.now()));
    let windowStart = Date.now(), count = 0;
    const withinRate = () => { if (Date.now() - windowStart > 10_000) { windowStart = Date.now(); count = 0; } return ++count <= 180; };
    socket.on('signal', (payload = {}) => {
      if (!payload || typeof payload !== 'object') return;
      if (!withinRate() || !members.has(payload.to) || payload.to === socket.id) return;
      const { description, candidate } = payload;
      if (description && !['offer', 'answer'].includes(description.type)) return;
      if (!description && !candidate) return;
      io.to(payload.to).emit('signal', { from: socket.id, description, candidate });
    });
    socket.on('media-state', (media = {}) => {
      if (!media || typeof media !== 'object') return;
      if (!withinRate()) return;
      socket.data.media = { mic: media.mic === true, camera: media.camera === true, screen: media.screen === true };
      socket.to(code).emit('peer-state', publicPeer(socket));
    });
    socket.on('chat', async (payload = {}, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!payload || typeof payload !== 'object') return reply({ error: 'Invalid message.' });
      const text = clean(payload.text, 2000);
      if (!withinRate() || !text) return reply({ error: 'Message empty or rate limit reached.' });
      const message = { id: randomUUID(), name: socket.data.name, text, spoken: payload.spoken === true, at: Date.now() };
      try { await store.message(code, message, socket.data.expiresAt); io.to(code).emit('chat', message); reply({ ok: true }); }
      catch { reply({ error: 'Message could not be saved. Please try again.' }); }
    });
    socket.on('caption', (payload = {}) => {
      if (!payload || typeof payload !== 'object') return;
      if (!withinRate()) return;
      const text = clean(payload.text, 500);
      if (text) io.to(code).emit('caption', { id: socket.id, name: socket.data.name, text, at: Date.now() });
    });
    socket.on('disconnect', () => {
      clearTimeout(expiry); members.delete(socket.id);
      socket.to(code).emit('peer-left', socket.id);
      if (!members.size) rooms.delete(code);
    });
  });
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
  app.use(express.static(dist));
  app.get('*', (req, res, next) => req.path.startsWith('/api/') ? res.status(404).json({ error: 'Not found.' }) : res.sendFile(path.join(dist, 'index.html'), error => error && next(error)));
  app.use((error, _req, res, _next) => {
    console.error('Request failed:', error.message);
    res.status(error.status || 500).json({ error: error.status === 413 ? 'Request too large.' : 'The server could not complete the request.' });
  });
  return { app, http, io };
}
