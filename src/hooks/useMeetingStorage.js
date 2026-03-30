// All meeting data is stored server-side.
// Audio blobs are uploaded to /api/meetings/:id/audio
// and served back from the same URL.

export async function saveAudioBlob(id, blob) {
  if (!blob) return;
  try {
    await fetch(`/api/meetings/${id}/audio`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'audio/webm' },
      body: blob,
    });
  } catch (e) {
    console.warn('saveAudioBlob failed:', e);
  }
}

export function getAudioUrl(id) {
  return `/api/meetings/${id}/audio`;
}

export function useMeetingStorage() {
  const loadHistory = async () => {
    try {
      const res = await fetch('/api/meetings');
      return await res.json();
    } catch {
      return [];
    }
  };

  const saveMeeting = async (meeting) => {
    try {
      await fetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(meeting),
      });
    } catch (e) {
      console.warn('saveMeeting failed:', e);
    }
  };

  const deleteMeeting = async (id) => {
    try {
      await fetch(`/api/meetings/${id}`, { method: 'DELETE' });
    } catch (e) {
      console.warn('deleteMeeting failed:', e);
    }
  };

  return { loadHistory, saveMeeting, deleteMeeting };
}
