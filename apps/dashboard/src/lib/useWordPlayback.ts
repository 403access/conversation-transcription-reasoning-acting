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
const MAX_CLIP_MS = 15_000;

type ClipTarget =
  | { kind: "word"; utteranceId: string; index: number }
  | { kind: "utterance"; utteranceId: string };

/**
 * Plays one transcript word or one complete utterance from the session recording.
 *
 * A single Audio element and blob URL are reused. Starting another clip aborts
 * the in-flight request and stops the previous clip, so rapid clicks never
 * stack playback. The recording is re-read from the backend for every click,
 * which keeps playback correct while a live session is still appending audio.
 * Playback progress is exposed as an absolute recording timestamp so transcript
 * rows can draw their waveform playhead.
 */
export function useWordPlayback(sessionId: string | undefined) {
  const [playing, setPlaying] = useState<PlayingWord | null>(null);
  const [playingUtteranceId, setPlayingUtteranceId] = useState<string | null>(null);
  const [playheadMs, setPlayheadMs] = useState<number | null>(null);
  const [clipRange, setClipRange] = useState<{
    startMs: number;
    endMs: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const frameRef = useRef<number | null>(null);

  const stopFrame = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const releaseAudio = useCallback(() => {
    stopFrame();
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
  }, [stopFrame]);

  const clearPlaying = useCallback(() => {
    setPlaying(null);
    setPlayingUtteranceId(null);
    setPlayheadMs(null);
    setClipRange(null);
  }, []);

  const stop = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    releaseAudio();
    clearPlaying();
  }, [clearPlaying, releaseAudio]);

  const playClip = useCallback(
    async (options: {
      startMs: number;
      endMs: number;
      target: ClipTarget;
    }) => {
      if (!sessionId) return;
      const { startMs, endMs, target } = options;

      stop();
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      setError(null);
      setPlayheadMs(startMs);
      setClipRange({ startMs, endMs });
      if (target.kind === "word") {
        setPlaying({ utteranceId: target.utteranceId, index: target.index });
        setPlayingUtteranceId(null);
      } else {
        setPlaying(null);
        setPlayingUtteranceId(target.utteranceId);
      }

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
          clearPlaying();
        };
        audio.onerror = () => {
          if (generation !== generationRef.current) return;
          releaseAudio();
          clearPlaying();
          setError("The audio clip could not be played.");
        };
        const tick = () => {
          if (generation !== generationRef.current) return;
          const current = audioRef.current;
          if (current) {
            setPlayheadMs(startMs + Math.max(0, current.currentTime || 0) * 1000);
          }
          frameRef.current = requestAnimationFrame(tick);
        };
        await audio.play();
        if (generation === generationRef.current) {
          stopFrame();
          frameRef.current = requestAnimationFrame(tick);
        }
      } catch (err) {
        if (controller.signal.aborted || generation !== generationRef.current) return;
        releaseAudio();
        clearPlaying();
        setError(
          err instanceof Error && err.message
            ? err.message
            : "The audio clip could not be loaded.",
        );
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [clearPlaying, releaseAudio, sessionId, stop, stopFrame],
  );

  const play = useCallback(
    async (utterance: Utterance, index: number) => {
      const word = transcriptWords(utterance)[index];
      if (!word) return;

      const startMs = Math.max(0, word.start_ms - LEAD_MS);
      const endMs = Math.max(startMs + MIN_CLIP_MS, word.end_ms + TAIL_MS);
      await playClip({
        startMs,
        endMs,
        target: { kind: "word", utteranceId: utterance.id, index },
      });
    },
    [playClip],
  );

  const playUtterance = useCallback(
    async (utterance: Utterance) => {
      const startMs = Math.max(0, utterance.start_ms);
      const endMs = Math.max(
        startMs + MIN_CLIP_MS,
        Math.min(utterance.end_ms + TAIL_MS, startMs + MAX_CLIP_MS),
      );
      await playClip({
        startMs,
        endMs,
        target: { kind: "utterance", utteranceId: utterance.id },
      });
    },
    [playClip],
  );

  useEffect(() => {
    setPlaying(null);
    setPlayingUtteranceId(null);
    setPlayheadMs(null);
    setClipRange(null);
    setError(null);
    return () => {
      generationRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      releaseAudio();
    };
  }, [releaseAudio, sessionId]);

  return {
    playing,
    playingUtteranceId,
    playheadMs,
    clipStartMs: clipRange?.startMs ?? null,
    clipEndMs: clipRange?.endMs ?? null,
    error,
    play,
    playUtterance,
    stop,
    clearError: () => setError(null),
  };
}
