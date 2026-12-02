import { useEffect, useState } from 'react';
export function useCaptions({ enabled, mic, language, onCaption, notify }) {
  const supported = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!enabled || !mic || !supported) { setListening(false); return; }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new Recognition(); let stopped = false, timer;
    recognition.lang = language; recognition.continuous = true; recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onresult = event => { for (let i = event.resultIndex; i < event.results.length; i++) if (event.results[i].isFinal) onCaption(event.results[i][0].transcript); };
    recognition.onerror = event => {
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported'].includes(event.error)) {
        stopped = true; setListening(false); notify(`Captions stopped (${event.error}). Check browser speech permissions and connectivity, then turn captions off and on.`);
      }
    };
    recognition.onend = () => { setListening(false); if (!stopped) timer = setTimeout(() => { try { recognition.start(); } catch { /* Already starting. */ } }, 500); };
    try { recognition.start(); } catch { notify('Could not start speech recognition.'); }
    return () => { stopped = true; clearTimeout(timer); recognition.abort(); setListening(false); };
  }, [enabled, mic, language, supported, onCaption, notify]);
  return { supported, listening };
}
