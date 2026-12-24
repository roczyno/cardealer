import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";

// bcrypt only reads the first 72 bytes of its input, and passwords may be up to 128 characters.
// Pre-hashing with SHA-256 (base64, so no NUL bytes) makes every character count.
function prehash(password: string): string {
  return createHash("sha256").update(password, "utf8").digest("base64");
}

/** Hashes a password for storage (bcrypt). `rounds` is the cost factor from config. */
export function hashPassword(password: string, rounds: number): Promise<string> {
  return bcrypt.hash(prehash(password), rounds);
}

/** Whether `password` matches a hash made by `hashPassword`. */
export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(prehash(password), passwordHash);
}
