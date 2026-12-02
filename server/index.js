import mongoose from 'mongoose';
import { createApp } from './app.js';
import { mongoStore } from './store.js';
const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
if (process.env.TURN_URLS) iceServers.push({ urls: process.env.TURN_URLS.split(',').map(s => s.trim()), username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
try {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/accessmeet', { serverSelectionTimeoutMS: 10_000 });
  const { http, io } = createApp({ store: mongoStore, secret: process.env.TOKEN_SECRET, origins: (process.env.CLIENT_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim()), iceServers, trustProxy: process.env.TRUST_PROXY === 'true' });
  http.listen(Number(process.env.PORT) || 5000, () => console.log(`AccessMeet server ready on port ${process.env.PORT || 5000}`));
  const shutdown = async () => { await new Promise(resolve => io.close(resolve)); await mongoose.disconnect(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
} catch (error) { console.error('AccessMeet startup failed:', error.message); process.exit(1); }
