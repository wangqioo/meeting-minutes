import { useCallback } from 'react';

function getAuthHeaders() {
  const token = localStorage.getItem('auth_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function saveAudioBlob(id, blob) {
  if (!blob) return;
  try {
    await fetch(`/api/meetings/${id}/audio`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'audio/webm', ...getAuthHeaders() },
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
  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/meetings', { headers: getAuthHeaders() });
      if (res.status === 401) return [];
      return await res.json();
    } catch {
      return [];
    }
  }, []);

  const saveMeeting = useCallback(async (meeting) => {
    try {
      await fetch('/api/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(meeting),
      });
    } catch (e) {
      console.warn('saveMeeting failed:', e);
    }
  }, []);

  const deleteMeeting = useCallback(async (id) => {
    try {
      await fetch(`/api/meetings/${id}`, { method: 'DELETE', headers: getAuthHeaders() });
    } catch (e) {
      console.warn('deleteMeeting failed:', e);
    }
  }, []);

  return { loadHistory, saveMeeting, deleteMeeting };
}
