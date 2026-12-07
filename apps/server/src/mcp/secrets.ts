import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { decryptSecret, encryptSecret } from "../../../../packages/integrations/src/vault.ts";
import { readOrCreate } from "../auth.ts";
import type { Config } from "../config.ts";

/**
 * MCP 서버 헤더·환경 변수와 한국 서비스 API 키를 DB에 암호화해 둡니다. 라이브 모드는
 * TOKEN_ENCRYPTION_KEY를 쓰고, 그 키가 없는 로컬(sample) 설치는 DATA_DIR에 전용 키를 만듭니다.
 */
export class SecretBox {
  private key?: Promise<string>;
  constructor(private readonly config: Config) {}
  private material() {
    this.key ??= this.config.encryptionKey
      ? Promise.resolve(this.config.encryptionKey)
      : mkdir(this.config.dataDir, { recursive: true, mode: 0o700 }).then(() =>
          readOrCreate(join(this.config.dataDir, "secrets-key"), () =>
            randomBytes(32).toString("base64"),
          ),
        );
    return this.key;
  }
  async seal(value: unknown) {
    return encryptSecret(JSON.stringify(value), await this.material());
  }
  async open<T>(sealed: string | undefined, fallback: T): Promise<T> {
    if (!sealed) return fallback;
    try {
      return JSON.parse(decryptSecret(sealed, await this.material())) as T;
    } catch {
      return fallback;
    }
  }
}
