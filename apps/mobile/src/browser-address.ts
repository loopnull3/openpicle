export function browserAddress(value: string): string {
  const input = value.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : `https://${input}`);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      /\s/.test(input)
    )
      throw new Error("잘못된 주소예요");
    return url.href;
  } catch {
    throw new Error(
      "웹사이트 주소를 입력해 주세요. 예: naver.com 또는 https://news.ycombinator.com",
    );
  }
}

export function browserSite(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "") || "브라우저";
  } catch {
    return "브라우저";
  }
}
