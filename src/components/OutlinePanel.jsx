import { useEffect, useRef } from 'react';

export function OutlinePanel({ outline, isExtracting }) {
  const contentRef = useRef(null);

  useEffect(() => {
    if (contentRef.current) {
      contentRef.current.scrollTop = contentRef.current.scrollHeight;
    }
  }, [outline]);

  const renderItemText = (text) => {
    const colonIndex = text.indexOf(':');
    const chineseColonIndex = text.indexOf('\uff1a');
    const idx =
      colonIndex === -1
        ? chineseColonIndex
        : chineseColonIndex === -1
          ? colonIndex
          : Math.min(colonIndex, chineseColonIndex);

    if (idx > 0 && idx < 20) {
      return (
        <>
          <strong>{text.slice(0, idx + 1)}</strong> {text.slice(idx + 1).trim()}
        </>
      );
    }
    return text;
  };

  return (
    <div className="outline-panel">
      <div className="outline-header">
        <h2>实时总结</h2>
        <div className="outline-actions">
          <button title="折叠">
            <span>&larr;</span>
          </button>
          <button title="列表视图">
            <span>&#9776;</span>
          </button>
        </div>
      </div>

      <div className="outline-content" ref={contentRef}>
        {outline.length === 0 && !isExtracting && (
          <div className="outline-empty">
            <div className="outline-empty-icon">&#9997;</div>
            <p>开始录音后，AI 将自动提取会议要点</p>
          </div>
        )}

        {outline.map((section, sectionIdx) => (
          <div key={sectionIdx} className="outline-section">
            <div className="section-title">{section.title}</div>
            {section.items.map((item, itemIdx) => (
              <div key={itemIdx} className="outline-item">
                {renderItemText(item)}
              </div>
            ))}
          </div>
        ))}

        {isExtracting && (
          <div className="outline-loading">
            <div className="loading-dots">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <span>正在分析中...</span>
          </div>
        )}
      </div>

      {outline.length > 0 && (
        <div className="new-content-indicator">
          <span>&#8681;</span> 新内容
        </div>
      )}
    </div>
  );
}
