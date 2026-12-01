import { createHash, randomBytes } from "node:crypto";

export const HOOK_KEY_PREFIX = "sb_";

export function hashHookKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

export function newHookKey() {
  const key = HOOK_KEY_PREFIX + randomBytes(24).toString("base64url");
  return { key, hash: hashHookKey(key), hint: key.slice(-4) };
}
