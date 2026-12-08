/** 받침이 있으면 "이에요", 없으면 "예요": "하루예요", "오이예요", "봄이에요"는 "봄" + "이에요". */
export function iyeyo(word: string) {
  const trimmed = word.trim();
  const code = trimmed.charCodeAt(trimmed.length - 1) - 0xac00;
  if (!(code >= 0 && code <= 11171)) return `${trimmed}예요`;
  return code % 28 ? `${trimmed}이에요` : `${trimmed}예요`;
}

/** 대화가 비어 있을 때 비서가 먼저 건네는 말. */
export function greeting(name: string, hour = new Date().getHours()) {
  const who = name ? `${name}님, ` : "";
  const hello =
    hour < 5
      ? `${who}늦게까지 계시네요.`
      : hour < 11
        ? `${who}좋은 아침이에요.`
        : hour < 18
          ? `${who}안녕하세요.`
          : `${who}좋은 저녁이에요.`;
  return [hello, "필요한 거 있으면 말씀하세요."];
}
