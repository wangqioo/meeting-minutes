import { useRef, useEffect } from 'react';

export function SummaryPanel({ summary, isGenerating, isSaving, onSave, onDiscard }) {
  const contentRef = useRef(null);

  useEffect(() => {
    if (contentRef.current && summary) {
      contentRef.current.scrollTop = 0;
    }
  }, [summary]);

  const renderMarkdown = (text) => {
    // Simple markdown: headers, bold, lists
    return text
      .split('\n')
      .map((line, i) => {
        if (line.startsWith('## ')) {
          return <h3 key={i} className="summary-h2">{line.slice(3)}</h3>;
        }
        if (line.startsWith('### ')) {
          return <h4 key={i} className="summary-h3">{line.slice(4)}</h4>;
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          const content = line.slice(2).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
          return (
            <li key={i} className="summary-li" dangerouslySetInnerHTML={{ __html: content }} />
          );
        }
        if (line.match(/^\d+\.\s/)) {
          const content = line.replace(/^\d+\.\s/, '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
          return (
            <li key={i} className="summary-li" dangerouslySetInnerHTML={{ __html: content }} />
          );
        }
        if (line.trim() === '') return <div key={i} className="summary-spacer" />;
        const content = line.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        return <p key={i} className="summary-p" dangerouslySetInnerHTML={{ __html: content }} />;
      });
  };

  return (
    <div className="outline-panel">
      <div className="outline-header">
        <h2 className="summary-title">会议纪要</h2>
        <div className="outline-actions">
          {!isGenerating && summary && (
            <>
              <button className="btn-save-summary" onClick={onSave} disabled={isSaving} title="保存纪要">
                {isSaving ? '保存中...' : '保存'}
              </button>
              <button className="btn-discard-summary" onClick={onDiscard} title="不保存">
                丢弃
              </button>
            </>
          )}
        </div>
      </div>

      <div className="outline-content" ref={contentRef}>
        {isGenerating && (
          <div className="summary-generating">
            <div className="loading-dots">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <p>正在生成会议纪要，请稍候...</p>
          </div>
        )}

        {!isGenerating && summary && (
          <div className="summary-body">
            {renderMarkdown(summary)}
          </div>
        )}

        {!isGenerating && !summary && (
          <div className="outline-empty">
            <div className="outline-empty-icon">📋</div>
            <p>会议纪要生成失败，请重试</p>
          </div>
        )}
      </div>
    </div>
  );
}
