export function OperationToast({ status, message }) {
  // status: 'loading' | 'success' | null
  if (!status) return null;

  return (
    <div className={`op-toast op-toast--${status}`}>
      {status === 'loading' && (
        <div className="op-toast-spinner" />
      )}
      {status === 'success' && (
        <svg className="op-toast-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
      <span>{message}</span>
    </div>
  );
}
