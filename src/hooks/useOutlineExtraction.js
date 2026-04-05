import { useState, useRef, useCallback } from 'react';

function getAuthHeaders() {
  const token = localStorage.getItem('auth_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function useOutlineExtraction() {
  const [outline, setOutline] = useState([]);
  const [isExtracting, setIsExtracting] = useState(false);
  const lastExtractedRef = useRef('');
  const extractionTimerRef = useRef(null);
  const pendingTranscriptRef = useRef(null); // stores latest transcript received while busy

  const extractOutline = useCallback(async (transcript) => {
    if (!transcript || transcript.trim().length < 20) return;
    if (transcript === lastExtractedRef.current) return;

    lastExtractedRef.current = transcript;
    setIsExtracting(true);

    try {
      const response = await fetch('/api/extract-outline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ transcript }),
      });

      if (!response.ok) throw new Error(`API error: ${response.status}`);

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content;

      if (content) {
        try {
          const jsonMatch = content.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.sections && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
              setOutline(parsed.sections);
            }
          }
        } catch (parseError) {
          console.error('Failed to parse outline JSON:', parseError);
        }
      }
    } catch (error) {
      console.error('Outline extraction failed:', error);
    } finally {
      setIsExtracting(false);
      // If a newer transcript arrived while we were busy, extract it now
      const pending = pendingTranscriptRef.current;
      if (pending && pending !== transcript) {
        pendingTranscriptRef.current = null;
        extractionTimerRef.current = setTimeout(() => extractOutline(pending), 1000);
      } else {
        pendingTranscriptRef.current = null;
      }
    }
  }, []);

  const scheduleExtraction = useCallback((transcript) => {
    if (extractionTimerRef.current) clearTimeout(extractionTimerRef.current);
    if (isExtracting) {
      // Save latest transcript; it will be extracted after current one finishes
      pendingTranscriptRef.current = transcript;
      return;
    }
    extractionTimerRef.current = setTimeout(() => extractOutline(transcript), 5000);
  }, [extractOutline, isExtracting]);

  const forceExtract = useCallback((transcript) => {
    if (extractionTimerRef.current) clearTimeout(extractionTimerRef.current);
    extractOutline(transcript);
  }, [extractOutline]);

  const resetOutline = useCallback(() => {
    setOutline([]);
    lastExtractedRef.current = '';
    pendingTranscriptRef.current = null;
    if (extractionTimerRef.current) clearTimeout(extractionTimerRef.current);
  }, []);

  return { outline, isExtracting, scheduleExtraction, forceExtract, resetOutline };
}
