import { useState } from 'react';

function formatDate(isoStr) {
  const d = new Date(isoStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

export function HistoryModal({ history, onClose, onDelete }) {
  const [selected, setSelected] = useState(null);
  const [copyTip, setCopyTip] = useState('');

  const handleCopy = (text) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopyTip('已复制');
      setTimeout(() => setCopyTip(''), 1500);
    });
  };

  if (selected) {
    return (
      <div className="modal-overlay" onClick={() => setSelected(null)}>
        <div className="modal-content large" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <div>
              <h2 className="modal-title">{selected.title}</h2>
              <div className="modal-meta">{formatDate(selected.createdAt)} · {formatDuration(selected.duration)}</div>
            </div>
            <div className="modal-actions">
              <button
                className="btn-copy"
                onClick={() => handleCopy(selected.summary || selected.transcript)}
              >
                {copyTip || '复制'}
              </button>
              <button className="modal-close" onClick={() => setSelected(null)}>✕</button>
            </div>
          </div>
          <div className="modal-body">
            <div className="detail-tabs">
              <SummaryTab summary={selected.summary} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">历史纪要</h2>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {history.length === 0 ? (
            <div className="history-empty">
              <p>暂无历史纪要</p>
            </div>
          ) : (
            <div className="history-list">
              {history.map((m) => (
                <div key={m.id} className="history-item" onClick={() => setSelected(m)}>
                  <div className="history-item-main">
                    <div className="history-item-title">{m.title}</div>
                    <div className="history-item-meta">
                      {formatDate(m.createdAt)} · {formatDuration(m.duration)}
                    </div>
                    <div className="history-item-preview">
                      {m.summary ? m.summary.slice(0, 80) + '...' : m.transcript.slice(0, 80) + '...'}
                    </div>
                  </div>
                  <button
                    className="history-delete"
                    onClick={(e) => { e.stopPropagation(); onDelete(m.id); }}
                    title="删除"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SummaryTab({ summary }) {
  const renderMarkdown = (text) => {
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
  };

  return (
    <div className="summary-body">
      {summary ? renderMarkdown(summary) : <p className="summary-p">暂无总结</p>}
    </div>
  );
}
