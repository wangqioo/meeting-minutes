import { useEffect, useRef } from 'react';

export function TranscriptPanel({ segments, interimText, isRecording, isDiarizing, diarizeError }) {
  const contentRef = useRef(null);

  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
    }
  }, [segments, interimText]);

  return (
    <>
      <div className="transcript-header">
        <h1>新录音</h1>
        <div className="language-settings">
          <span>
            说话语言: 自动识别 <span className="chevron">▾</span>
          </span>
          <span>
            翻译语言: 不翻译 <span className="chevron">▾</span>
          </span>
        </div>
      </div>

      {isDiarizing && (
        <div className="diarize-banner diarize-loading">
          正在用 pyannote 精确识别说话人...
        </div>
      )}
      {diarizeError && (
        <div className="diarize-banner diarize-error">
          说话人识别失败：{diarizeError}
        </div>
      )}

      <div className="transcript-content" ref={contentRef}>
        {segments.length === 0 && !interimText && !isRecording && (
          <div className="empty-state">
            <svg
              className="empty-state-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
            <p>点击录音按钮开始记录会议内容</p>
          </div>
        )}

        {segments.length === 0 && !interimText && isRecording && (
          <div className="empty-state">
            <div className="loading-dots">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <p>正在聆听...</p>
          </div>
        )}

        {segments.map((segment) => (
          <div key={segment.id} className="transcript-segment">
            <div className="speaker-info">
              <div className="speaker-avatar">
                <div className="speaker-avatar-inner"></div>
              </div>
              <span className="speaker-name">{segment.speaker}</span>
              <span className="speaker-dot">·</span>
              <span className="speaker-time">{segment.timestamp}</span>
            </div>
            <div className="segment-text">{segment.text}</div>
          </div>
        ))}

        {interimText && (
          <div className="transcript-segment">
            <div className="speaker-info">
              <div className="speaker-avatar">
                <div className="speaker-avatar-inner"></div>
              </div>
              <span className="speaker-name">说话人 1</span>
              <span className="speaker-dot">·</span>
              <span className="speaker-time">...</span>
            </div>
            <div className="segment-text interim">{interimText}</div>
          </div>
        )}
      </div>
    </>
  );
}
