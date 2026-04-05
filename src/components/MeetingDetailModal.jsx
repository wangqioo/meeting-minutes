import { useState, useEffect } from 'react';

function getAuthHeaders() {
  const token = localStorage.getItem('auth_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}
import { getAudioUrl } from '../hooks/useMeetingStorage';

function formatDate(isoStr) {
  const d = new Date(isoStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

function renderMarkdown(text) {
  return text.split('\n').map((line, i) => {
    if (line.startsWith('## ')) return <h3 key={i} className="summary-h2">{line.slice(3)}</h3>;
    if (line.startsWith('### ')) return <h4 key={i} className="summary-h3">{line.slice(4)}</h4>;
    if (line.startsWith('- ') || line.startsWith('* ')) {
      const html = line.slice(2).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      return <li key={i} className="summary-li" dangerouslySetInnerHTML={{ __html: html }} />;
    }
    if (line.match(/^\d+\.\s/)) {
      const html = line.replace(/^\d+\.\s/, '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      return <li key={i} className="summary-li" dangerouslySetInnerHTML={{ __html: html }} />;
    }
    if (line.trim() === '') return <div key={i} className="summary-spacer" />;
    const html = line.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    return <p key={i} className="summary-p" dangerouslySetInnerHTML={{ __html: html }} />;
  });
}

function renderOutline(outline) {
  if (!outline?.sections?.length) {
    return <p className="summary-p">暂无实时大纲</p>;
  }
  return outline.sections.map((section, si) => (
    <div key={si} className="outline-saved-section">
      <h3 className="outline-saved-title">{section.title}</h3>
      {section.items?.length > 0 && (
        <ul className="outline-saved-list">
          {section.items.map((item, ii) => (
            <li key={ii} className="outline-saved-item">{item}</li>
          ))}
        </ul>
      )}
    </div>
  ));
}

export function MeetingDetailModal({ meeting, onClose }) {
  const [tab, setTab] = useState('summary');
  const [copyTip, setCopyTip] = useState('');
  const [audioExists, setAudioExists] = useState(false);

  const hasOutline = meeting.outline?.sections?.length > 0;

  useEffect(() => {
    if (meeting.hasAudio) {
      fetch(getAudioUrl(meeting.id), { method: 'HEAD', headers: getAuthHeaders() })
        .then((r) => setAudioExists(r.ok))
        .catch(() => setAudioExists(false));
    }
  }, [meeting.id, meeting.hasAudio]);

  const handleCopy = () => {
    const text = tab === 'summary' ? meeting.summary : meeting.transcript;
    navigator.clipboard.writeText(text || '').then(() => {
      setCopyTip('已复制');
      setTimeout(() => setCopyTip(''), 1500);
    });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content large" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">{meeting.title}</h2>
            <div className="modal-meta">
              {formatDate(meeting.createdAt)} · {formatDuration(meeting.duration)}
            </div>
          </div>
          <div className="modal-actions">
            {tab !== 'outline' && (
              <button className="btn-copy" onClick={handleCopy}>{copyTip || '复制'}</button>
            )}
            <button className="modal-close" onClick={onClose}>✕</button>
          </div>
        </div>

        {audioExists && (
          <div className="audio-player-bar">
            <audio controls src={getAudioUrl(meeting.id)} />
          </div>
        )}

        <div className="detail-tabs-nav">
          <button
            className={`detail-tab${tab === 'summary' ? ' active' : ''}`}
            onClick={() => setTab('summary')}
          >
            会议纪要
          </button>
          {hasOutline && (
            <button
              className={`detail-tab${tab === 'outline' ? ' active' : ''}`}
              onClick={() => setTab('outline')}
            >
              实时大纲
            </button>
          )}
          <button
            className={`detail-tab${tab === 'transcript' ? ' active' : ''}`}
            onClick={() => setTab('transcript')}
          >
            原始转录
          </button>
        </div>

        <div className="modal-body">
          {tab === 'summary' && (
            <div className="summary-body">
              {meeting.summary ? renderMarkdown(meeting.summary) : <p className="summary-p">暂无纪要</p>}
            </div>
          )}
          {tab === 'outline' && (
            <div className="summary-body">
              {renderOutline(meeting.outline)}
            </div>
          )}
          {tab === 'transcript' && (
            <div className="transcript-raw">
              {meeting.transcript || '暂无转录文本'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
