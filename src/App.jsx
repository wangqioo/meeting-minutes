import { useEffect, useCallback, useState, useRef } from 'react';
import './App.css';
import { useFunASR as useSpeechRecognition } from './hooks/useFunASR';
import { useOutlineExtraction } from './hooks/useOutlineExtraction';
import { useMeetingStorage, saveAudioBlob } from './hooks/useMeetingStorage';
import { useDiarization } from './hooks/useDiarization';
import { HomeView } from './components/HomeView';
import { TranscriptPanel } from './components/TranscriptPanel';
import { OutlinePanel } from './components/OutlinePanel';
import { SummaryPanel } from './components/SummaryPanel';
import { MeetingDetailModal } from './components/MeetingDetailModal';
import { RecordingControls } from './components/RecordingControls';
import { OperationToast } from './components/OperationToast';
import { AuthView } from './components/AuthView';

function getStoredUser() {
  try { return JSON.parse(localStorage.getItem('auth_user')); } catch { return null; }
}
function getAuthHeaders() {
  const token = localStorage.getItem('auth_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function App() {
  const [user, setUser] = useState(getStoredUser);
  const [view, setView] = useState('home');
  const [summary, setSummary] = useState('');
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [history, setHistory] = useState(null);
  const [selectedMeeting, setSelectedMeeting] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const meetingStartTimeRef = useRef(null);

  const showToast = useCallback((status, message) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ status, message });
    if (status === 'success') {
      toastTimerRef.current = setTimeout(() => setToast(null), 1500);
    }
  }, []);

  const handleLogin = useCallback((u) => setUser(u), []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('auth_user');
    setUser(null);
    setHistory(null);
  }, []);

  const {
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
  } = useSpeechRecognition();

  const { outline, isExtracting, scheduleExtraction, forceExtract, resetOutline } =
    useOutlineExtraction();

  const { isDiarizing, diarizedSegments, diarizeError, runDiarization, resetDiarization } =
    useDiarization();

  const { loadHistory, saveMeeting, deleteMeeting } = useMeetingStorage();

  const refreshHistory = useCallback(async () => {
    const data = await loadHistory();
    setHistory(data);
  }, [loadHistory]);

  useEffect(() => {
    if (user) refreshHistory();
  }, [user, refreshHistory]);

  useEffect(() => {
    if (segments.length > 0 && view === 'recording') {
      const transcript = getFullTranscript();
      scheduleExtraction(transcript);
    }
  }, [segments, getFullTranscript, scheduleExtraction, view]);

  const generateSummary = useCallback(async (transcript) => {
    if (!transcript || transcript.trim().length < 20) {
      setSummary('内容太短，无法生成纪要。');
      return;
    }
    setIsGeneratingSummary(true);
    setSummary('');
    try {
      const res = await fetch('/api/generate-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ transcript }),
      });
      if (res.status === 401) {
        setSummary('登录状态已过期，请重新登录后再生成纪要。');
        return;
      }
      const data = await res.json();
      setSummary(data.summary || '');
    } catch (err) {
      console.error('Summary failed:', err);
      setSummary('');
    } finally {
      setIsGeneratingSummary(false);
    }
  }, []);

  const handleNewMeeting = useCallback(() => {
    resetRecording();
    resetOutline();
    resetDiarization();
    setSummary('');
    meetingStartTimeRef.current = new Date().toISOString();
    setView('recording');
    setTimeout(() => startRecording(), 100);
  }, [resetRecording, resetOutline, resetDiarization, startRecording]);

  const handleStop = useCallback(() => {
    const transcript = getFullTranscript();
    const frozenSegments = [...segments];
    stopRecording();
    setView('summary');
    generateSummary(transcript);
    getAudioBlob().then((blob) => {
      if (blob) runDiarization(blob, frozenSegments);
    });
  }, [stopRecording, getFullTranscript, generateSummary, getAudioBlob, runDiarization, segments]);

  const handleSaveSummary = useCallback(async () => {
    if (isSaving) return;
    setIsSaving(true);
    showToast('loading', '保存中...');
    try {
      const finalSegments = diarizedSegments ?? segments;
      const transcript = finalSegments.map((s) => `${s.speaker}: ${s.text}`).join('\n');

      let title = `会议 ${new Date().toLocaleDateString()}`;
      try {
        const titleRes = await fetch('/api/generate-title', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({ summary }),
        });
        if (titleRes.status !== 401) {
          const titleData = await titleRes.json();
          if (titleData.title) title = titleData.title;
        }
      } catch {
        const firstSection = outline?.sections?.[0];
        title =
          firstSection?.title ||
          summary.split('\n').find((l) => l.startsWith('## '))?.slice(3) ||
          title;
      }

      const meetingId = Date.now().toString();
      await saveMeeting({
        id: meetingId,
        createdAt: meetingStartTimeRef.current || new Date().toISOString(),
        duration: elapsedTime,
        title,
        transcript,
        outline,
        summary,
        hasAudio: false,
      });

      showToast('success', '保存成功！');
      resetRecording();
      resetOutline();
      setSummary('');
      await refreshHistory();
      setView('home');

      getAudioBlob().then((audioBlob) => {
        if (audioBlob) saveAudioBlob(meetingId, audioBlob);
      });
    } finally {
      setIsSaving(false);
    }
  }, [
    diarizedSegments, segments, getAudioBlob, outline, summary, elapsedTime,
    saveMeeting, resetRecording, resetOutline, resetDiarization, refreshHistory, showToast,
  ]);

  const handleDiscardSummary = useCallback(async () => {
    resetRecording();
    resetOutline();
    resetDiarization();
    setSummary('');
    await refreshHistory();
    setView('home');
  }, [resetRecording, resetOutline, resetDiarization, refreshHistory]);

  const handleDeleteMeeting = useCallback(
    async (id) => {
      showToast('loading', '删除中...');
      await deleteMeeting(id);
      await refreshHistory();
      showToast('success', '删除成功');
    },
    [deleteMeeting, refreshHistory, showToast]
  );

  // Not logged in → show auth view
  if (!user) {
    return <AuthView onLogin={handleLogin} />;
  }

  // HOME VIEW
  if (view === 'home') {
    return (
      <>
        <HomeView
          history={history || []}
          onNewMeeting={handleNewMeeting}
          onOpenMeeting={setSelectedMeeting}
          onDeleteMeeting={handleDeleteMeeting}
          user={user}
          onLogout={handleLogout}
        />
        {selectedMeeting && (
          <MeetingDetailModal
            meeting={selectedMeeting}
            onClose={() => setSelectedMeeting(null)}
          />
        )}
        <OperationToast status={toast?.status} message={toast?.message} />
      </>
    );
  }

  // RECORDING VIEW
  if (view === 'recording') {
    return (
      <div className="app">
        <div className="transcript-panel">
          <div className="app-header-row">
            <button className="btn-back-home" onClick={handleDiscardSummary}>
              ← 主页
            </button>
          </div>

          {!isSupported && (
            <div className="browser-notice">
              您的浏览器不支持麦克风 API，请使用 Chrome 或 Edge 浏览器
            </div>
          )}

          {connectionError && (
            <div className="browser-notice">{connectionError}</div>
          )}

          <TranscriptPanel
            segments={segments}
            interimText={interimText}
            isRecording={isRecording}
          />

          <RecordingControls
            isRecording={isRecording}
            isPaused={isPaused}
            elapsedTime={elapsedTime}
            formatTime={formatTime}
            stream={mediaStream}
            onStart={startRecording}
            onPause={pauseRecording}
            onResume={resumeRecording}
            onStop={handleStop}
          />
        </div>

        <OutlinePanel outline={outline} isExtracting={isExtracting} />
      </div>
    );
  }

  // SUMMARY VIEW
  return (
    <div className="app">
      <div className="transcript-panel">
        <div className="app-header-row">
          <button className="btn-back-home" onClick={handleDiscardSummary}>
            ← 主页
          </button>
        </div>
        <TranscriptPanel
          segments={diarizedSegments ?? segments}
          interimText=""
          isRecording={false}
          isDiarizing={isDiarizing}
          diarizeError={diarizeError}
        />
      </div>

      <SummaryPanel
        summary={summary}
        isGenerating={isGeneratingSummary}
        isSaving={isSaving}
        onSave={handleSaveSummary}
        onDiscard={handleDiscardSummary}
      />
      <OperationToast status={toast?.status} message={toast?.message} />
    </div>
  );
}

export default App;
