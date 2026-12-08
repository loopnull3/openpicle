import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "./config.ts";
import type { Store } from "./db.ts";
import { AppError } from "./errors.ts";

const digest = (value: string) => createHash("sha256").update(value).digest();
const stretch = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, 32, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
/** The server's one account: whoever signs up first owns this Oi server. */
type Account = { id: "owner"; salt: string; hash: string; createdAt: string };
export class Auth {
  constructor(
    private readonly db: Store,
    private readonly config: Config,
    private readonly signingKey: string,
  ) {}
  async hasAccount() {
    return Boolean(await this.db.get<Account>("system", "account", "owner"));
  }
  /** Creates the account; only the first sign-up on a server succeeds. */
  async signup(password: string) {
    const salt = randomBytes(16);
    const hash = await stretch(password, salt);
    const created = await this.db.insertIfAbsent<Account>("system", "account", {
      id: "owner",
      salt: salt.toString("base64"),
      hash: hash.toString("base64"),
      createdAt: new Date().toISOString(),
    });
    if (!created) throw new AppError("이미 가입된 서버예요. 로그인해 주세요.", 409);
    return this.issue();
  }
  /**
   * With an account, its password or the server's access key (OI_ACCESS_KEY, the way back in
   * when the password is forgotten) opens a session. Without one, live mode needs the access key.
   */
  async session(...secrets: (string | undefined)[]) {
    const given = [...new Set(secrets.filter((s): s is string => !!s))];
    const key = this.config.accessKey;
    const isKey = (s: string) => !!key && timingSafeEqual(digest(s), digest(key));
    const account = await this.db.get<Account>("system", "account", "owner");
    if (account) {
      let valid = given.some(isKey);
      for (const secret of given) {
        if (valid) break;
        const hash = await stretch(secret, Buffer.from(account.salt, "base64"));
        valid = timingSafeEqual(hash, Buffer.from(account.hash, "base64"));
      }
      if (!valid) throw new AppError("비밀번호가 맞지 않아요", 401);
    } else if (this.config.mode === "live" && !given.some(isKey))
      throw new AppError("접근 키가 맞지 않아요", 401);
    return this.issue();
  }
  private async issue() {
    const token = randomBytes(32).toString("base64url");
    await this.db.put("system", "sessions", {
      id: digest(token).toString("hex"),
      owner: "local-user",
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    });
    return { token, mode: this.config.mode };
  }
  async owner(authorization?: string) {
    if (!authorization?.startsWith("Bearer ")) throw new AppError("오이에 로그인해 주세요", 401);
    const id = digest(authorization.slice(7)).toString("hex");
    const session = await this.db.get<{ owner: string; expiresAt: number }>(
      "system",
      "sessions",
      id,
    );
    if (!session || session.expiresAt < Date.now()) {
      // Expired sessions can never be valid again, so drop the row instead of keeping it forever.
      // Best-effort: a failed cleanup must not turn the rejection into a 5xx.
      if (session) await this.db.remove("system", "sessions", id).catch(() => {});
      throw new AppError("로그인이 만료됐어요. 다시 로그인해 주세요.", 401);
    }
    return session.owner;
  }
  async revoke(authorization?: string) {
    if (authorization?.startsWith("Bearer "))
      await this.db.remove("system", "sessions", digest(authorization.slice(7)).toString("hex"));
  }
  sign(owner: string, path: string) {
    const expires = String(Date.now() + 15 * 60 * 1000);
    const signature = createHmac("sha256", this.signingKey)
      .update(`${owner}\n${path}\n${expires}`)
      .digest("hex");
    return `${this.config.publicUrl}${path}?owner=${encodeURIComponent(owner)}&expires=${expires}&signature=${signature}`;
  }
  verify(url: URL) {
    const owner = url.searchParams.get("owner") ?? "";
    const expires = url.searchParams.get("expires") ?? "";
    const signature = url.searchParams.get("signature") ?? "";
    if (
      !owner ||
      !/^\d+$/.test(expires) ||
      Number(expires) < Date.now() ||
      !/^\w{64}$/.test(signature)
    )
      throw new AppError("문서 링크가 만료됐어요. 작업 공간을 새로고침해 주세요", 401);
    const expected = createHmac("sha256", this.signingKey)
      .update(`${owner}\n${url.pathname}\n${expires}`)
      .digest("hex");
    if (!timingSafeEqual(Buffer.from(expected), Buffer.from(signature)))
      throw new AppError("올바르지 않은 접근 링크예요", 403);
    return owner;
  }
}
export async function createAuth(db: Store, config: Config) {
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });
  const key = await readOrCreate(join(config.dataDir, "session-signing-key"), () =>
    randomBytes(32).toString("base64"),
  );
  return new Auth(db, config, key);
}
/** Reads a private file, or creates it without replacing another process's value. */
export async function readOrCreate(path: string, create: () => string) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  let value = create();
  const temporary = `${path}.${randomBytes(16).toString("hex")}.tmp`;
  await writeFile(temporary, value, { mode: 0o600, flag: "wx" });
  try {
    // Publish only complete bytes, without replacing another process's value.
    await link(temporary, path);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    value = await readFile(path, "utf8");
  } finally {
    await unlink(temporary);
  }
  return value;
}
