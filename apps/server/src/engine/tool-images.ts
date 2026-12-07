import { type ContentPart, isContentPartArray, type ModelMessage } from "@tanstack/ai";

/**
 * Screenshots (use_desktop) and MCP images come back from tools as TanStack content parts.
 * The Chat Completions adapter stringifies a tool message's parts, so a 1280×800 screenshot
 * would reach an OpenAI-compatible server (llama.cpp, vLLM, LM Studio …) as several hundred
 * thousand characters of base64 text instead of an image. llama-server accepts image_url
 * parts in tool messages and puts them inside the tool response, so send them that way.
 *
 * OPENAI_TOOL_IMAGES=none drops tool images for text-only models.
 * OPENAI_KEEP_IMAGES (default 3, 0 = all) keeps only the newest tool images in the request;
 * older ones become a short note so a local model's context does not fill up.
 */
export type ToolImageSettings = { mode: "inline" | "none"; keep: number };

export function toolImageSettings(env: NodeJS.ProcessEnv = process.env): ToolImageSettings {
  const mode = env.OPENAI_TOOL_IMAGES?.trim().toLowerCase() === "none" ? "none" : "inline";
  const keep = Number.parseInt(env.OPENAI_KEEP_IMAGES?.trim() ?? "", 10);
  return { mode, keep: Number.isInteger(keep) && keep >= 0 ? keep : 3 };
}

const omittedImage = "[이전 스크린샷은 컨텍스트를 아끼려고 생략했어요]";
const unsupportedImage = "[이미지는 이 모델 설정(OPENAI_TOOL_IMAGES=none)에서 생략했어요]";

const isImage = (part: ContentPart) => part.type === "image";

/** Replace images in tool results beyond the newest `keep` with a text note. */
export function pruneToolImages(
  messages: ModelMessage[],
  settings: ToolImageSettings,
): ModelMessage[] {
  if (settings.mode === "inline" && settings.keep === 0) return messages;
  let kept = 0;
  const result = [...messages];
  for (let i = result.length - 1; i >= 0; i--) {
    const message = result[i];
    if (message.role !== "tool" || !isContentPartArray(message.content)) continue;
    if (!message.content.some(isImage)) continue;
    const parts = [...message.content]
      .reverse()
      .map((part): ContentPart => {
        if (!isImage(part)) return part;
        if (settings.mode === "inline" && kept < settings.keep) {
          kept++;
          return part;
        }
        return {
          type: "text",
          content: settings.mode === "none" ? unsupportedImage : omittedImage,
        };
      })
      .reverse();
    result[i] = { ...message, content: parts };
  }
  return result;
}

type ChatCompletionsInternals = {
  convertMessage(message: ModelMessage): unknown;
  convertContentPart(part: ContentPart): unknown;
  mapOptionsToRequest(options: { messages: ModelMessage[] }): unknown;
};

/** Patch a TanStack Chat Completions adapter instance to send tool images as image parts. */
export function withToolResultImages<T extends object>(
  adapter: T,
  settings: ToolImageSettings = toolImageSettings(),
): T {
  const target = adapter as unknown as ChatCompletionsInternals;
  const convertMessage = target.convertMessage.bind(target);
  const mapOptionsToRequest = target.mapOptionsToRequest.bind(target);
  target.convertMessage = (message) => {
    if (message.role !== "tool" || !isContentPartArray(message.content))
      return convertMessage(message);
    const toolCallId = message.toolCallId || "";
    if (!message.content.some(isImage))
      return {
        role: "tool",
        tool_call_id: toolCallId,
        content: message.content
          .flatMap((part) => (part.type === "text" ? [part.content] : []))
          .join("\n"),
      };
    return {
      role: "tool",
      tool_call_id: toolCallId,
      content: message.content.flatMap((part) => {
        const converted = target.convertContentPart(part);
        return converted ? [converted] : [];
      }),
    };
  };
  target.mapOptionsToRequest = (options) =>
    mapOptionsToRequest({ ...options, messages: pruneToolImages(options.messages, settings) });
  return adapter;
}
