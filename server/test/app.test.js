import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { createApp } from '../app.js';
const records = new Map(), messages = new Map();
// Deliberate isolated test double: production always uses MongoDB.
const store = {
  async create(room) { records.set(room.code, room); },
  async get(code) { const room = records.get(code); return room && room.expiresAt > new Date() ? room : null; },
  async history(code) { return messages.get(code) || []; },
  async message(code, message) { messages.set(code, [...(messages.get(code) || []), message]); }
};
let http, io, base; const clients = [];
before(async () => { ({ http, io } = createApp({ store, secret: 'test-secret-only-012345678901234567890123456789', origins: ['http://localhost:5173'] })); await new Promise(resolve => http.listen(0, '127.0.0.1', resolve)); base = `http://127.0.0.1:${http.address().port}`; });
after(async () => { clients.forEach(c => c.disconnect()); await new Promise(resolve => io.close(resolve)); });
async function post(path, body) { const response = await fetch(`${base}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, body: await response.json() }; }
const event = (socket, name) => new Promise((resolve, reject) => { const timer = setTimeout(() => { socket.off(name, handler); reject(new Error(`Timed out: ${name}`)); }, 3000); const handler = value => { clearTimeout(timer); resolve(value); }; socket.once(name, handler); });
async function client(token) { const socket = connect(base, { auth: { token }, transports: ['websocket'], forceNew: true, autoConnect: false }); clients.push(socket); const ready = event(socket, 'room-ready'); socket.connect(); await ready; return socket; }
test('password-protected rooms validate password, name, code and expiry', async () => {
  assert.equal((await post('/rooms', { password: 'short' })).status, 400);
  const room = await post('/rooms', { title: 'Inclusive design', password: 'correct horse battery' });
  assert.equal(room.status, 201); assert.match(room.body.code, /^[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}$/);
  const route = `/rooms/${room.body.code}/join`;
  assert.equal((await post(route, { name: 'Alice', password: 'wrong' })).status, 403);
  assert.equal((await post(route, { name: '', password: 'correct horse battery' })).status, 400);
  const joined = await post(route, { name: 'Alice', password: 'correct horse battery' });
  assert.equal(joined.status, 200); assert.ok(joined.body.token); assert.equal(joined.body.title, 'Inclusive design');
  records.get(room.body.code).expiresAt = new Date(0);
  assert.equal((await post(route, { name: 'Alice' })).status, 404);
  assert.equal((await post('/rooms/bad/join', { name: 'Alice' })).status, 400);
});
test('rejects forged tokens and disallowed origins', async () => {
  const socket = connect(base, { auth: { token: 'forged.token' }, transports: ['websocket'], autoConnect: false }); clients.push(socket);
  const rejected = event(socket, 'connect_error'); socket.connect(); assert.match((await rejected).message, /invalid|expired/);
  const response = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } }); assert.equal(response.status, 403);
});
test('room membership, signaling isolation, chat persistence, captions and departure', async () => {
  const first = (await post('/rooms', { title: 'Team' })).body;
  const second = (await post('/rooms', {})).body;
  const token = async (code, name) => (await post(`/rooms/${code}/join`, { name })).body.token;
  const alice = await client(await token(first.code, 'Alice'));
  const joined = event(alice, 'peer-joined');
  const bob = await client(await token(first.code, 'Bob')); assert.equal((await joined).name, 'Bob');
  const outsider = await client(await token(second.code, 'Outside'));
  alice.emit('signal', null); alice.emit('media-state', null); alice.emit('caption', null);
  const invalid = await alice.timeout(2000).emitWithAck('chat', null); assert.equal(invalid.error, 'Invalid message.');
  const signaled = event(bob, 'signal'); alice.emit('signal', { to: bob.id, description: { type: 'offer', sdp: 'test-sdp' } }); assert.equal((await signaled).from, alice.id);
  let leaked = false; outsider.on('signal', () => { leaked = true; }); outsider.on('chat', () => { leaked = true; });
  alice.emit('signal', { to: outsider.id, description: { type: 'offer', sdp: 'must-not-leak' } });
  const received = event(bob, 'chat'); const ack = await alice.timeout(2000).emitWithAck('chat', { text: 'Hello everyone', spoken: true, name: 'Impersonation' });
  assert.equal(ack.ok, true); const message = await received; assert.equal(message.name, 'Alice'); assert.equal(message.spoken, true); assert.equal((await store.history(first.code))[0].text, 'Hello everyone');
  const caption = event(bob, 'caption'); alice.emit('caption', { text: 'Live words', name: 'Fake' }); assert.equal((await caption).name, 'Alice');
  const state = event(bob, 'peer-state'); alice.emit('media-state', { mic: true, screen: true }); assert.equal((await state).media.screen, true);
  await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(leaked, false);
  const left = event(alice, 'peer-left'); const id = bob.id; bob.disconnect(); assert.equal(await left, id);
  alice.disconnect(); outsider.disconnect();
});
test('enforces six participant limit', async () => {
  const room = (await post('/rooms', {})).body;
  const token = (await post(`/rooms/${room.code}/join`, { name: 'Participant' })).body.token;
  const members = []; for (let i = 0; i < 6; i++) members.push(await client(token));
  const extra = connect(base, { auth: { token }, autoConnect: false, transports: ['websocket'] }); clients.push(extra);
  const rejected = event(extra, 'room-error'); extra.connect(); assert.match(await rejected, /full/); members.forEach(c => c.disconnect());
});
