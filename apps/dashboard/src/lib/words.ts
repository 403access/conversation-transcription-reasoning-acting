import type { Utterance, WordTiming } from "./protocol";

/**
 * Word spans for a transcript line. Newer utterances carry timings from the
 * backend; older rows fall back to a length-weighted split of the utterance.
 */
export function transcriptWords(utterance: Utterance): WordTiming[] {
  if (utterance.words?.length) return utterance.words;

  const tokens = utterance.text.split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const start = Math.max(0, utterance.start_ms);
  const end = Math.max(start, utterance.end_ms);
  const span = end - start;
  const weights = tokens.map((token) => token.length + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  let elapsed = 0;
  return tokens.map((text, index) => {
    const wordStart = start + Math.round((elapsed / total) * span);
    elapsed += weights[index];
    const wordEnd =
      index === tokens.length - 1
        ? end
        : start + Math.round((elapsed / total) * span);
    return { text, start_ms: wordStart, end_ms: Math.max(wordStart, wordEnd) };
  });
}
