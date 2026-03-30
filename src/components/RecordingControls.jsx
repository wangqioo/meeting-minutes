import { useAudioVisualizer } from '../hooks/useAudioVisualizer';

export function RecordingControls({
  isRecording,
  isPaused,
  elapsedTime,
  formatTime,
  stream,
  onStart,
  onPause,
  onResume,
  onStop,
}) {
  const { canvasRef } = useAudioVisualizer(isRecording, isPaused, stream);

  const handleMainButton = () => {
    if (!isRecording) {
      onStart();
    } else if (isPaused) {
      onResume();
    } else {
      onPause();
    }
  };

  const getButtonClass = () => {
    if (!isRecording) return 'btn-record idle';
    if (isPaused) return 'btn-record paused';
    return 'btn-record recording';
  };

  return (
    <div className="recording-controls">
      <div className="waveform-container">
        <canvas ref={canvasRef} className="waveform-canvas" />
      </div>

      <div className="controls-bar">
        <span className="timer">{formatTime(elapsedTime)}</span>

        <button className={getButtonClass()} onClick={handleMainButton}>
          {!isRecording && (
            <svg viewBox="0 0 24 24" fill="white">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line
                x1="12"
                y1="19"
                x2="12"
                y2="23"
                stroke="white"
                strokeWidth="2"
              />
            </svg>
          )}
          {isRecording && !isPaused && (
            <div className="pause-icon">
              <span></span>
              <span></span>
            </div>
          )}
          {isRecording && isPaused && (
            <svg viewBox="0 0 24 24" fill="white">
              <polygon points="5,3 19,12 5,21" />
            </svg>
          )}
        </button>

        {isRecording && (
          <button className="btn-end" onClick={onStop}>
            结束录音
          </button>
        )}

        {!isRecording && elapsedTime === 0 && (
          <span
            style={{
              fontSize: '14px',
              color: 'var(--text-muted)',
              minWidth: '70px',
            }}
          >
            开始录音
          </span>
        )}
      </div>
    </div>
  );
}
