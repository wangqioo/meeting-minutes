import { useState, useRef, useCallback, useEffect } from 'react';

const FUNASR_WS_PATH = '/ws/asr';

const WS_INIT_MSG = {
  mode: '2pass',
  chunk_size: [5, 10, 5],
  chunk_interval: 10,
  encoder_chunk_look_back: 4,
  decoder_chunk_look_back: 1,
  wav_name: 'meeting',
  is_speaking: true,
  wav_format: 'pcm',
  itn: true,
};

export function useFunASR() {
  const [isSupported] = useState(
    () => !!(navigator.mediaDevices && (window.AudioContext || window.webkitAudioContext))
  );
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [segments, setSegments] = useState([]);
  const [interimText, setInterimText] = useState('');
  const [elapsedTime, setElapsedTime] = useState(0);
  const [connectionError, setConnectionError] = useState('');
  const [mediaStream, setMediaStream] = useState(null);

  const wsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const workletRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const startTimeRef = useRef(null);
  const pausedTimeRef = useRef(0);
  const segCountRef = useRef(0);
  const interimBufRef = useRef('');
  const isRecordingRef = useRef(false);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioBlobRef = useRef(null);
  const pcmChunksRef = useRef([]);
  const reconnectTimerRef = useRef(null);

  const formatTime = useCallback((seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }, []);


  // Build a valid WAV blob from an array of Int16 PCM ArrayBuffers (16kHz mono)
  function buildWAV(chunks) {
    if (!chunks || chunks.length === 0) return null;
    let totalBytes = 0;
    for (const c of chunks) totalBytes += c.byteLength;
    const wav = new ArrayBuffer(44 + totalBytes);
    const view = new DataView(wav);
    const setStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    setStr(0, 'RIFF');
    view.setUint32(4, 36 + totalBytes, true);
    setStr(8, 'WAVE');
    setStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    setStr(36, 'data');
    view.setUint32(40, totalBytes, true);
    let offset = 44;
    for (const c of chunks) {
      new Uint8Array(wav).set(new Uint8Array(c), offset);
      offset += c.byteLength;
    }
    return new Blob([wav], { type: 'audio/wav' });
  }

  const cleanup = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        try { wsRef.current.send(JSON.stringify({ is_speaking: false })); } catch {}
      }
      wsRef.current.onclose = null; // prevent reconnect on intentional close
      wsRef.current.close();
      wsRef.current = null;
    }
    if (workletRef.current) {
      workletRef.current.disconnect();
      workletRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Create (or re-create) just the WebSocket. Called on first connect and on reconnect.
  const connectWebSocket = useCallback(() => {
    if (!isRecordingRef.current) return;

    // Nullify old WS without triggering reconnect
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${proto}://${location.host}${FUNASR_WS_PATH}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.binaryType = 'arraybuffer';

    const connectTimeout = setTimeout(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        setConnectionError('语音服务连接超时，请检查证书是否已在浏览器中信任');
        cleanup();
        setIsRecording(false);
        isRecordingRef.current = false;
      }
    }, 5000);

    ws.onopen = () => {
      clearTimeout(connectTimeout);
      setConnectionError('');
      ws.send(JSON.stringify(WS_INIT_MSG));
    };

    ws.onmessage = (event) => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }

      const text = (data.text || '').trim();
      if (!text) return;

      const isFinal = data.is_final || data.mode === 'offline' || data.mode === '2pass-offline';
      if (isFinal) {
        interimBufRef.current = '';
        setInterimText('');
        const speaker = data.spk !== undefined ? `说话人 ${data.spk + 1}` : '说话人 1';
        const currentTime = startTimeRef.current
          ? Math.floor((Date.now() - startTimeRef.current) / 1000)
          : 0;
        segCountRef.current += 1;
        setSegments((prev) => {
          const last = prev[prev.length - 1];
          if (last && currentTime - last.rawTime < 30 && last.speaker === speaker) {
            const updated = [...prev];
            updated[updated.length - 1] = { ...last, text: last.text + text };
            return updated;
          }
          return [
            ...prev,
            {
              id: segCountRef.current,
              speaker,
              timestamp: formatTime(currentTime),
              rawTime: currentTime,
              text,
            },
          ];
        });
      } else {
        // Accumulate partial results so text doesn't vanish between chunks
        interimBufRef.current += text;
        setInterimText(interimBufRef.current);
      }
    };

    ws.onerror = () => {
      clearTimeout(connectTimeout);
      // onerror is always followed by onclose, handle reconnect there
    };

    ws.onclose = (e) => {
      clearTimeout(connectTimeout);
      interimBufRef.current = '';
      setInterimText('');
      if (!isRecordingRef.current) return; // intentional stop, ignore

      if (e.code === 1000) return; // normal close, no action

      // Abnormal close while recording — silently reconnect
      console.warn(`FunASR WS closed (code: ${e.code}), reconnecting...`);
      reconnectTimerRef.current = setTimeout(() => {
        if (isRecordingRef.current) {
          connectWebSocket();
        }
      }, 1500);
    };
  }, [cleanup, formatTime]);

  const startRecording = useCallback(async () => {
    if (isRecordingRef.current) return;
    setConnectionError('');

    // Step 1: microphone
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
    } catch (err) {
      setConnectionError(`麦克风权限被拒绝：${err.message}`);
      return;
    }
    streamRef.current = stream;
    setMediaStream(stream);

    // Start MediaRecorder for audio saving
    audioChunksRef.current = [];
    audioBlobRef.current = null;
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
    try {
      const mr = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      mediaRecorderRef.current = mr;
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        // Prefer PCM-based WAV (built in stopRecording); fall back to MediaRecorder blob
        if (!audioBlobRef.current) {
          audioBlobRef.current = new Blob(audioChunksRef.current, { type: mimeType || 'audio/webm' });
        }
      };
      mr.start(1000);
    } catch (e) {
      console.warn('MediaRecorder not available:', e);
    }

    // Step 2: AudioContext
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    let audioCtx;
    try {
      audioCtx = new AudioCtx({ sampleRate: 16000 });
    } catch {
      audioCtx = new AudioCtx();
    }
    audioCtxRef.current = audioCtx;

    // Step 3: AudioWorklet
    try {
      await audioCtx.audioWorklet.addModule('/audioProcessor.js');
    } catch (err) {
      setConnectionError(`AudioWorklet 加载失败：${err.message}`);
      cleanup();
      return;
    }

    const source = audioCtx.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(audioCtx, 'audio-processor');
    workletRef.current = worklet;

    worklet.port.onmessage = (e) => {
      // Collect PCM for WAV-based diarization
      if (isRecordingRef.current && e.data && e.data.byteLength > 0) {
        pcmChunksRef.current.push(e.data.slice(0));
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(e.data);
      }
    };

    source.connect(worklet);

    isRecordingRef.current = true;
    setIsRecording(true);
    setIsPaused(false);
    startTimeRef.current = Date.now() - pausedTimeRef.current * 1000;
    timerRef.current = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - startTimeRef.current) / 1000));
    }, 1000);

    // Step 4: WebSocket (initial connect)
    connectWebSocket();
  }, [connectWebSocket, cleanup]);

  const stopRecording = useCallback(() => {
    isRecordingRef.current = false;
    // Build WAV from PCM chunks before anything is cleaned up
    if (pcmChunksRef.current.length > 0) {
      audioBlobRef.current = buildWAV(pcmChunksRef.current);
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }
    cleanup();
    setIsRecording(false);
    setIsPaused(false);
    interimBufRef.current = '';
    setInterimText('');
    setMediaStream(null);
    pausedTimeRef.current = 0;
  }, [cleanup]);

  const pauseRecording = useCallback(() => {
    interimBufRef.current = '';
    setInterimText('');
    isRecordingRef.current = false;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (workletRef.current) workletRef.current.disconnect();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try { wsRef.current.send(JSON.stringify({ is_speaking: false })); } catch {}
    }
    setIsPaused(true);
    pausedTimeRef.current = elapsedTime;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, [elapsedTime]);

  const resumeRecording = useCallback(() => {
    cleanup();
    setIsPaused(false);
    isRecordingRef.current = false;
    startRecording();
  }, [cleanup, startRecording]);

  const resetRecording = useCallback(() => {
    stopRecording();
    setSegments([]);
    setElapsedTime(0);
    setConnectionError('');
    pausedTimeRef.current = 0;
    segCountRef.current = 0;
    audioChunksRef.current = [];
    audioBlobRef.current = null;
    pcmChunksRef.current = [];
  }, [stopRecording]);

  const getFullTranscript = useCallback(() => {
    return segments.map((s) => s.text).join('\n');
  }, [segments]);

  const getAudioBlob = useCallback(() => {
    return new Promise((resolve) => {
      if (audioBlobRef.current) { resolve(audioBlobRef.current); return; }
      let waited = 0;
      const interval = setInterval(() => {
        waited += 100;
        if (audioBlobRef.current || waited >= 2000) {
          clearInterval(interval);
          resolve(audioBlobRef.current || null);
        }
      }, 100);
    });
  }, []);

  useEffect(() => {
    return () => {
      isRecordingRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  return {
    isSupported,
    isRecording,
    isPaused,
    segments,
    interimText,
    elapsedTime,
    formatTime,
    connectionError,
    mediaStream,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    resetRecording,
    getFullTranscript,
    getAudioBlob,
  };
}
