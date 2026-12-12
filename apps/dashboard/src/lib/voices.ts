export type VoiceKind =
  | "female"
  | "male"
  | "character"
  | "novelty"
  | "robotic"
  | "neutral";

export const voiceKindEmoji: Record<VoiceKind, string> = {
  female: "♀",
  male: "♂",
  character: "🎭",
  novelty: "✨",
  robotic: "🤖",
  neutral: "🗣",
};

function normalizeVoiceName(name: string): string {
  return name
    .replace(/\s+\(.*\)$/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const kinds = new Map<string, VoiceKind>();

function register(kind: VoiceKind, names: string[]) {
  for (const name of names) kinds.set(normalizeVoiceName(name), kind);
}

// Names come from the Apple voice catalog. Gender follows the voice metadata
// exposed by AVSpeechSynthesisVoice; expressive and novelty voices are grouped
// separately so a gender filter stays meaningful.
register("female", [
  "Alice",
  "Alva",
  "Amira",
  "Amélie",
  "Anna",
  "Aru",
  "Carmit",
  "Damayanti",
  "Daria",
  "Ellen",
  "Geeta",
  "Ioana",
  "Joana",
  "Kanya",
  "Karen",
  "Kathy",
  "Kyoko",
  "Lana",
  "Laura",
  "Lekha",
  "Lesya",
  "Linh",
  "Luciana",
  "Meijia",
  "Melina",
  "Milena",
  "Moira",
  "Montse",
  "Mónica",
  "Nora",
  "Ona",
  "Paulina",
  "Piya",
  "Samantha",
  "Sara",
  "Satu",
  "Sinji",
  "Soumya",
  "Tara",
  "Tessa",
  "Tina",
  "Tingting",
  "Tünde",
  "Vani",
  "Voice 2",
  "Yelda",
  "Yuna",
  "Zosia",
  "Zuzana",
]);
register("male", [
  "Aman",
  "Daniel",
  "Jacques",
  "Majed",
  "Ralph",
  "Rishi",
  "Thomas",
  "Xander",
]);
register("character", [
  "Eddy",
  "Flo",
  "Grandma",
  "Grandpa",
  "Junior",
  "Reed",
  "Rocko",
  "Sandy",
  "Shelley",
]);
register("novelty", [
  "Bad News",
  "Bahh",
  "Bells",
  "Boing",
  "Bubbles",
  "Cellos",
  "Good News",
  "Jester",
  "Organ",
  "Superstar",
  "Whisper",
  "Wobble",
]);
register("robotic", ["Albert", "Fred", "Trinoids", "Zarvox"]);

export function voiceKind(name: string): VoiceKind {
  return kinds.get(normalizeVoiceName(name)) ?? "neutral";
}
