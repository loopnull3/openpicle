import type { z } from "zod";
import type { KoreaKey, KoreaKeys } from "../keys.ts";

export interface KoreaToolContext {
  keys: KoreaKeys;
  signal?: AbortSignal;
}

/** 한 개의 한국 서비스 도구. MCP 서버와 오이 에이전트가 같은 정의를 씁니다. */
export interface KoreaTool<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** All of these keys must be set; an empty list means the API is keyless. */
  requires: KoreaKey[];
  readOnly: boolean;
  run(args: z.output<S>, context: KoreaToolContext): Promise<unknown>;
}

export const defineKoreaTool = <S extends z.ZodObject>(tool: KoreaTool<S>) =>
  tool as unknown as KoreaTool;

export function requireKey(context: KoreaToolContext, name: KoreaKey) {
  const value = context.keys[name];
  if (!value)
    throw new Error(
      `${name}가 설정되지 않았습니다. 오이 앱의 연결 → 한국 서비스에서 키를 넣거나 환경 변수 ${name}를 설정하세요.`,
    );
  return value;
}
