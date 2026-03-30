import { useState, useRef, useCallback, useEffect } from 'react';

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

export function useSpeechRecognition() {
  const [isSupported] = useState(() => !!SpeechRecognition);
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [segments, setSegments] = useState([]);
  const [interimText, setInterimText] = useState('');
  const [elapsedTime, setElapsedTime] = useState(0);

  const recognitionRef = useRef(null);
  const timerRef = useRef(null);
  const startTimeRef = useRef(null);
  const pausedTimeRef = useRef(0);
  const segmentCounterRef = useRef(0);
  const accumulatedTextRef = useRef('');

  // Use refs to avoid stale closure bugs in onend/onresult handlers
  const isRecordingRef = useRef(false);
  const isPausedRef = useRef(false);

  const formatTime = useCallback((seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }, []);

  const startTimer = useCallback(() => {
    startTimeRef.current = Date.now() - pausedTimeRef.current * 1000;
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor(
        (Date.now() - startTimeRef.current) / 1000
      );
      setElapsedTime(elapsed);
    }, 1000);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const createRecognition = useCallback(() => {
    if (!SpeechRecognition) return null;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'zh-CN';
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = '';
      let finalText = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalText += transcript;
        } else {
          interim += transcript;
        }
      }

      if (finalText) {
        accumulatedTextRef.current += finalText;

        const currentTime = startTimeRef.current
          ? Math.floor((Date.now() - startTimeRef.current) / 1000)
          : 0;

        setSegments((prev) => {
          const lastSegment = prev[prev.length - 1];
          if (lastSegment && currentTime - lastSegment.rawTime < 30) {
            const updated = [...prev];
            updated[updated.length - 1] = {
              ...lastSegment,
              text: lastSegment.text + finalText,
            };
            return updated;
          }

          segmentCounterRef.current += 1;
          return [
            ...prev,
            {
              id: segmentCounterRef.current,
              speaker: `说话人 ${1}`,
              timestamp: formatTime(currentTime),
              rawTime: currentTime,
              text: finalText,
            },
          ];
        });
        setInterimText('');
      }

      if (interim) {
        setInterimText(interim);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') {
        return;
      }
      console.error('Speech recognition error:', event.error);
    };

    // Use refs here to avoid stale closure - isRecordingRef/isPausedRef
    // are always up-to-date even after state changes
    recognition.onend = () => {
      if (recognitionRef.current && isRecordingRef.current && !isPausedRef.current) {
        try {
          recognition.start();
        } catch (e) {
          // already started or ended cleanly
        }
      }
    };

    return recognition;
  }, [formatTime]);  // No isRecording/isPaused deps - use refs instead

  const startRecording = useCallback(() => {
    if (!isSupported) return;

    const recognition = createRecognition();
    if (!recognition) return;

    recognitionRef.current = recognition;
    accumulatedTextRef.current = '';

    try {
      recognition.start();
      isRecordingRef.current = true;
      isPausedRef.current = false;
      setIsRecording(true);
      setIsPaused(false);
      pausedTimeRef.current = 0;
      startTimer();
    } catch (e) {
      console.error('Failed to start recognition:', e);
    }
  }, [isSupported, createRecognition, startTimer]);

  const pauseRecording = useCallback(() => {
    isPausedRef.current = true;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
    }
    setIsPaused(true);
    pausedTimeRef.current = elapsedTime;
    stopTimer();
  }, [elapsedTime, stopTimer]);

  const resumeRecording = useCallback(() => {
    const recognition = createRecognition();
    if (!recognition) return;

    recognitionRef.current = recognition;

    try {
      recognition.start();
      isRecordingRef.current = true;
      isPausedRef.current = false;
      setIsPaused(false);
      startTimer();
    } catch (e) {
      console.error('Failed to resume:', e);
    }
  }, [createRecognition, startTimer]);

  const stopRecording = useCallback(() => {
    isRecordingRef.current = false;
    isPausedRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsRecording(false);
    setIsPaused(false);
    setInterimText('');
    stopTimer();
  }, [stopTimer]);

  const resetRecording = useCallback(() => {
    stopRecording();
    setSegments([]);
    setElapsedTime(0);
    pausedTimeRef.current = 0;
    segmentCounterRef.current = 0;
    accumulatedTextRef.current = '';
  }, [stopRecording]);

  const getFullTranscript = useCallback(() => {
    return segments.map((s) => s.text).join('\n');
  }, [segments]);

  useEffect(() => {
    return () => {
      stopTimer();
      isRecordingRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch (e) {
          // ignore
        }
      }
    };
  }, [stopTimer]);

  return {
    isSupported,
    isRecording,
    isPaused,
    segments,
    interimText,
    elapsedTime,
    formatTime,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    resetRecording,
    getFullTranscript,
  };
}
