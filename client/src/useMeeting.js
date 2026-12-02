import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
export async function api(path, body) {
  const response = await fetch(`/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({ error: 'Server unavailable. Check that the Express server is running.' }));
  if (!response.ok) throw new Error(result.error || 'Request failed. Please try again.');
  return result;
}
export function useMeeting({ settings, notify }) {
  const [session, setSession] = useState(null), [status, setStatus] = useState('offline');
  const [local, setLocal] = useState(null), [screen, setScreen] = useState(null);
  const [media, setMedia] = useState({ mic: false, camera: false, screen: false });
  const [peers, setPeers] = useState([]), [messages, setMessages] = useState([]), [captions, setCaptions] = useState([]);
  const socketRef = useRef(null), pcs = useRef(new Map()), localRef = useRef(null), screenRef = useRef(null);
  const mediaRef = useRef(media), settingsRef = useRef(settings), notifyRef = useRef(notify);
  const pendingDevices = useRef(new Set()), mediaGeneration = useRef(0);
  settingsRef.current = settings; notifyRef.current = notify;
  const announceMedia = useCallback(patch => {
    mediaRef.current = { ...mediaRef.current, ...patch }; setMedia(mediaRef.current);
    socketRef.current?.emit('media-state', mediaRef.current);
  }, []);
  const updatePeer = (id, patch) => setPeers(previous => previous.map(p => p.id === id ? { ...p, ...patch } : p));
  const closePeers = () => { pcs.current.forEach(({ pc }) => pc.close()); pcs.current.clear(); setPeers([]); };
  const replace = async (index, track) => {
    await Promise.all([...pcs.current.values()].map(({ senders }) => senders[index].replaceTrack(track)));
  };
  const toggleDevice = async kind => {
    if (pendingDevices.current.has(kind)) return;
    pendingDevices.current.add(kind);
    const generation = mediaGeneration.current;
    const key = kind === 'audio' ? 'mic' : 'camera';
    try {
      let stream = localRef.current || new MediaStream();
      let track = kind === 'audio' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      if (track && track.readyState === 'live') {
        track.enabled = !mediaRef.current[key]; announceMedia({ [key]: track.enabled });
      } else {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera and microphone require localhost or an HTTPS connection.');
        const acquired = await navigator.mediaDevices.getUserMedia({ [kind]: kind === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 } } : { echoCancellation: true, noiseSuppression: true } });
        if (generation !== mediaGeneration.current) { acquired.getTracks().forEach(t => t.stop()); return; }
        stream = localRef.current || stream;
        track = acquired.getTracks()[0];
        stream.getTracks().filter(t => t.kind === kind).forEach(t => stream.removeTrack(t));
        stream.addTrack(track); localRef.current = stream; setLocal(new MediaStream(stream.getTracks()));
        await replace(kind === 'audio' ? 0 : 1, track); announceMedia({ [key]: true });
        track.onended = () => { announceMedia({ [key]: false }); };
      }
    } catch (error) { notifyRef.current(error.name === 'NotAllowedError' ? 'Permission was denied. Allow access in your browser, then try again.' : error.message); }
    finally { pendingDevices.current.delete(kind); }
  };
  const stopShare = async () => {
    const stream = screenRef.current; screenRef.current = null; setScreen(null);
    stream?.getTracks().forEach(t => { t.onended = null; t.stop(); });
    await replace(2, null).catch(() => {}); announceMedia({ screen: false });
  };
  const toggleShare = async () => {
    if (pendingDevices.current.has('screen')) return;
    if (screenRef.current) return stopShare();
    pendingDevices.current.add('screen');
    const generation = mediaGeneration.current;
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen sharing is unavailable in this browser. Try desktop Chrome or Edge.');
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (generation !== mediaGeneration.current) { stream.getTracks().forEach(t => t.stop()); return; }
      screenRef.current = stream; setScreen(stream);
      await replace(2, stream.getVideoTracks()[0]); announceMedia({ screen: true });
      stream.getVideoTracks()[0].onended = stopShare;
    } catch (error) { await stopShare(); if (error.name !== 'NotAllowedError') notifyRef.current(error.message); }
    finally { pendingDevices.current.delete('screen'); }
  };
  const leave = useCallback(() => {
    mediaGeneration.current++;
    socketRef.current?.disconnect(); socketRef.current = null; closePeers();
    localRef.current?.getTracks().forEach(t => t.stop()); screenRef.current?.getTracks().forEach(t => { t.onended = null; t.stop(); });
    localRef.current = null; screenRef.current = null; setLocal(null); setScreen(null);
    mediaRef.current = { mic: false, camera: false, screen: false }; setMedia(mediaRef.current);
    setSession(null); setMessages([]); setCaptions([]); setStatus('offline');
    window.speechSynthesis?.cancel();
  }, []);
  const join = async (code, name, password) => {
    const data = await api(`/rooms/${encodeURIComponent(code)}/join`, { name, password });
    setSession({ ...data, name }); setStatus('connecting');
    const socket = io({ auth: { token: data.token }, reconnectionAttempts: 5 }); socketRef.current = socket;
    const makePeer = peer => {
      if (pcs.current.has(peer.id)) return pcs.current.get(peer.id);
      const pc = new RTCPeerConnection({ iceServers: data.iceServers });
      const senders = ['audio', 'video', 'video'].map(kind => pc.addTransceiver(kind, { direction: 'sendrecv' }).sender);
      const state = { pc, senders, pending: [], chain: Promise.resolve() }; pcs.current.set(peer.id, state);
      const tracks = [localRef.current?.getAudioTracks()[0], localRef.current?.getVideoTracks()[0], screenRef.current?.getVideoTracks()[0]];
      state.ready = Promise.all(senders.map((sender, i) => sender.replaceTrack(tracks[i] || null)));
      pc.onicecandidate = ({ candidate }) => candidate && socket.emit('signal', { to: peer.id, candidate });
      pc.ontrack = event => {
        const index = pc.getTransceivers().indexOf(event.transceiver);
        const key = index === 2 ? 'screenStream' : 'stream';
        if (!state[key]) state[key] = new MediaStream();
        state[key].addTrack(event.track); updatePeer(peer.id, { [key]: state[key] });
      };
      pc.onconnectionstatechange = () => updatePeer(peer.id, { connection: pc.connectionState });
      setPeers(previous => previous.some(p => p.id === peer.id) ? previous : [...previous, { ...peer, connection: 'connecting' }]);
      return state;
    };
    socket.on('room-ready', async ({ peers: existing }) => {
      closePeers(); setStatus('connected'); socket.emit('media-state', mediaRef.current);
      for (const peer of existing) {
        const state = makePeer(peer);
        try { await state.ready; await state.pc.setLocalDescription(await state.pc.createOffer()); socket.emit('signal', { to: peer.id, description: state.pc.localDescription }); }
        catch { notifyRef.current('A video connection could not be established. Leave and rejoin to retry.'); }
      }
    });
    socket.on('peer-joined', peer => { makePeer(peer); });
    socket.on('peer-state', peer => updatePeer(peer.id, { name: peer.name, media: peer.media }));
    socket.on('signal', ({ from, description, candidate }) => {
      const state = pcs.current.get(from); if (!state) return;
      state.chain = state.chain.then(async () => {
        await state.ready;
        if (description) {
          await state.pc.setRemoteDescription(description);
          for (const item of state.pending.splice(0)) await state.pc.addIceCandidate(item);
          if (description.type === 'offer') { await state.pc.setLocalDescription(await state.pc.createAnswer()); socket.emit('signal', { to: from, description: state.pc.localDescription }); }
        } else if (candidate) {
          if (state.pc.remoteDescription) await state.pc.addIceCandidate(candidate); else state.pending.push(candidate);
        }
      }).catch(() => notifyRef.current('A peer connection failed. Check your network or TURN configuration, then rejoin.'));
    });
    socket.on('peer-left', id => { pcs.current.get(id)?.pc.close(); pcs.current.delete(id); setPeers(p => p.filter(peer => peer.id !== id)); });
    socket.on('history', history => setMessages(current => [...new Map([...history, ...current].map(m => [m.id, m])).values()].sort((a, b) => a.at - b.at).slice(-200)));
    socket.on('chat', message => {
      setMessages(previous => [...previous, message].slice(-200));
      if (message.spoken && settingsRef.current.spokenReplies && window.speechSynthesis) {
        const utterance = new SpeechSynthesisUtterance(`${message.name} says: ${message.text}`);
        utterance.lang = settingsRef.current.language; utterance.rate = settingsRef.current.speechRate;
        window.speechSynthesis.speak(utterance);
      }
    });
    socket.on('caption', caption => setCaptions(previous => [...previous, caption].slice(-100)));
    socket.on('disconnect', reason => { setStatus(reason === 'io server disconnect' ? 'disconnected' : 'reconnecting'); closePeers(); });
    socket.on('connect_error', error => { setStatus('disconnected'); notifyRef.current(error.message); });
    socket.on('room-error', message => { notifyRef.current(message); setStatus('disconnected'); });
    socket.on('room-warning', message => notifyRef.current(message));
    socket.io.on('reconnect_failed', () => { setStatus('disconnected'); notifyRef.current('Connection lost. Leave and rejoin when your connection returns.'); });
  };
  const sendMessage = (text, spoken) => new Promise((resolve, reject) => {
    if (!socketRef.current?.connected) return reject(new Error('You are offline. Reconnect before sending.'));
    socketRef.current.timeout(8000).emit('chat', { text, spoken }, (error, result) => error || result?.error ? reject(new Error(result?.error || 'No response from server. Check chat before retrying.')) : resolve());
  });
  const sendCaption = useCallback(text => { if (socketRef.current?.connected) socketRef.current.emit('caption', { text }); }, []);
  useEffect(() => () => { socketRef.current?.disconnect(); pcs.current.forEach(({ pc }) => pc.close()); localRef.current?.getTracks().forEach(t => t.stop()); screenRef.current?.getTracks().forEach(t => t.stop()); }, []);
  return { session, status, local, screen, media, peers, messages, captions, join, leave, toggleDevice, toggleShare, sendMessage, sendCaption };
}
