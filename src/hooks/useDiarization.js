import { useState, useCallback } from 'react';

function getAuthHeaders() {
  const token = localStorage.getItem('auth_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * 把 pyannote 返回的 SPEAKER_00/01/... 映射成 "说话人 1/2/..."
 * 按首次出现顺序编号，保持连贯
 */
function buildSpeakerMap(pySegments) {
  const map = {};
  let counter = 1;
  for (const s of pySegments) {
    if (s.speaker && !(s.speaker in map)) {
      map[s.speaker] = `说话人 ${counter++}`;
    }
  }
  return map;
}

/**
 * 将转录分段（有 rawTime）与 pyannote 分段（有 start/end）合并
 * 用 rawTime 找到最近的 pyannote 说话人
 */
function mergeSpeakers(transcriptSegments, pySegments) {
  if (!pySegments || pySegments.length === 0) return transcriptSegments;

  const speakerMap = buildSpeakerMap(pySegments);

  return transcriptSegments.map((seg) => {
    const t = seg.rawTime ?? 0;

    // 1. 找包含 rawTime 的 pyannote 段
    let best = null;
    for (const ps of pySegments) {
      if (ps.start <= t && t <= ps.end) {
        if (!best || ps.end - ps.start > best.end - best.start) best = ps;
      }
    }

    // 2. 若没有精确命中，找最近的段
    if (!best) {
      let minDist = Infinity;
      for (const ps of pySegments) {
        const mid = (ps.start + ps.end) / 2;
        const dist = Math.abs(mid - t);
        if (dist < minDist) { minDist = dist; best = ps; }
      }
    }

    const speakerLabel = best ? (speakerMap[best.speaker] ?? seg.speaker) : seg.speaker;
    return { ...seg, speaker: speakerLabel };
  });
}

export function useDiarization() {
  const [isDiarizing, setIsDiarizing] = useState(false);
  const [diarizedSegments, setDiarizedSegments] = useState(null);
  const [diarizeError, setDiarizeError] = useState(null);

  /**
   * @param {Blob} audioBlob
   * @param {Array}  transcriptSegments  — 来自 useFunASR 的 segments
   */
  const runDiarization = useCallback(async (audioBlob, transcriptSegments) => {
    if (!audioBlob || !transcriptSegments?.length) return;

    setIsDiarizing(true);
    setDiarizeError(null);
    setDiarizedSegments(null);

    try {
      const form = new FormData();
      // Use correct extension based on actual MIME type
      const ext = audioBlob.type.includes('mp4') ? '.mp4'
        : audioBlob.type.includes('ogg') ? '.ogg'
        : '.webm';
      form.append('audio', audioBlob, `audio${ext}`);

      const res = await fetch('/api/diarize', { method: 'POST', headers: { ...getAuthHeaders() }, body: form });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const merged = mergeSpeakers(transcriptSegments, data.segments ?? []);
      setDiarizedSegments(merged);
    } catch (err) {
      console.error('[diarization]', err.message);
      setDiarizeError(err.message);
    } finally {
      setIsDiarizing(false);
    }
  }, []);

  const resetDiarization = useCallback(() => {
    setDiarizedSegments(null);
    setDiarizeError(null);
    setIsDiarizing(false);
  }, []);

  return { isDiarizing, diarizedSegments, diarizeError, runDiarization, resetDiarization };
}
