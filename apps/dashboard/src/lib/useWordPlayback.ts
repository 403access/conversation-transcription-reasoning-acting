import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { transcriptWords } from "./words";
import type { Utterance } from "./protocol";

export type PlayingWord = {
  utteranceId: string;
  index: number;
};

const LEAD_MS = 40;
const TAIL_MS = 120;
const MIN_CLIP_MS = 180;

/**
 * Plays one transcript word from the session recording.
 *
 * A single Audio element and blob URL are reused. Starting another word aborts
 * the in-flight clip request and stops the previous clip, so rapid clicks never
 * stack playback. The recording is re-read from the backend for every click,
 * which keeps playback correct while a live session is still appending audio.
 */
export function useWordPlayback(sessionId: string | undefined) {
  const [playing, setPlaying] = useState<PlayingWord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);

  const releaseAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    audioRef.current = null;
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    releaseAudio();
    setPlaying(null);
  }, [releaseAudio]);

  const play = useCallback(
    async (utterance: Utterance, index: number) => {
      if (!sessionId) return;
      const word = transcriptWords(utterance)[index];
      if (!word) return;

      stop();
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      setError(null);
      setPlaying({ utteranceId: utterance.id, index });

      const startMs = Math.max(0, word.start_ms - LEAD_MS);
      const endMs = Math.max(startMs + MIN_CLIP_MS, word.end_ms + TAIL_MS);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const blob = await api.fetchAudioClip(sessionId, startMs, endMs, controller.signal);
        if (generation !== generationRef.current) return;

        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const audio = new Audio(url);
        audio.preload = "auto";
        audioRef.current = audio;
        audio.onended = () => {
          if (generation !== generationRef.current) return;
          releaseAudio();
          setPlaying(null);
        };
        audio.onerror = () => {
          if (generation !== generationRef.current) return;
          releaseAudio();
          setPlaying(null);
          setError("The audio clip could not be played.");
        };
        await audio.play();
      } catch (err) {
        if (controller.signal.aborted || generation !== generationRef.current) return;
        releaseAudio();
        setPlaying(null);
        setError(
          err instanceof Error && err.message
            ? err.message
            : "The audio clip could not be loaded.",
        );
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [releaseAudio, sessionId, stop],
  );

  useEffect(() => {
    setPlaying(null);
    setError(null);
    return () => {
      generationRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      releaseAudio();
    };
  }, [releaseAudio, sessionId]);

  return { playing, error, play, stop, clearError: () => setError(null) };
}
