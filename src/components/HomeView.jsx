function formatDate(isoStr) {
  const d = new Date(isoStr);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

export function HomeView({ history, onNewMeeting, onOpenMeeting, onDeleteMeeting, user, onLogout }) {
  return (
    <div className="home-view">
      <div className="home-header">
        <div className="home-logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="home-logo-icon">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
          <span>会议纪要</span>
        </div>
        <div className="home-header-right">
          {user && (
            <div className="home-user-info">
              <span className="home-username">{user.username}</span>
              <button className="btn-logout" onClick={onLogout} title="退出登录">退出</button>
            </div>
          )}
          <button className="btn-new-meeting" onClick={onNewMeeting}>
            + 开始新会议
          </button>
        </div>
      </div>

      {history.length === 0 ? (
        <div className="home-empty">
          <div className="home-empty-icon">📋</div>
          <h2>还没有会议纪要</h2>
          <p>点击「开始新会议」开始录制，AI 将实时生成会议纪要</p>
          <button className="btn-new-meeting large" onClick={onNewMeeting}>
            开始新会议
          </button>
        </div>
      ) : (
        <div className="home-list-wrapper">
          <div className="home-list-header">
            <span>共 {history.length} 份纪要</span>
          </div>
          <div className="home-meeting-list">
            {history.map((m) => (
              <div
                key={m.id}
                className="home-meeting-card"
                onClick={() => onOpenMeeting(m)}
              >
                <div className="home-card-main">
                  <div className="home-card-title">{m.title}</div>
                  <div className="home-card-meta">
                    {formatDate(m.createdAt)} · {formatDuration(m.duration)}
                  </div>
                  <div className="home-card-preview">
                    {(m.summary || m.transcript || '').slice(0, 120).replace(/#+\s/g, '')}...
                  </div>
                </div>
                <button
                  className="home-card-delete"
                  onClick={(e) => { e.stopPropagation(); onDeleteMeeting(m.id); }}
                  title="删除"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
