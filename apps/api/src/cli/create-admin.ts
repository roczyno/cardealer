// Creates an Admin, or promotes an existing user to Admin. The only way to gain admin rights:
// no API route can set or change a role. Safe to re-run.
//
//   pnpm admin:create -- --email <email> [--first-name <name> --last-name <name>]
//
// The password for a new account is read from stdin (prompted on a terminal), never from arguments.
import { EmailSchema, PasswordSchema } from "@cardealer/contracts";
import { z } from "zod";
import { isUniqueViolation } from "../db/client.ts";
import { hashPassword } from "../modules/auth/password.ts";
import { CommandError, parseOptions, readSecret, runCommand, type CommandContext } from "./command.ts";

const USAGE = `Usage: pnpm admin:create -- --email <email> [--first-name <name> --last-name <name>]

Promotes the user with that email to Admin. If there is no such user, creates a verified Admin:
--first-name and --last-name are then required and the password is read from stdin.`;

const NameSchema = z.string().trim().min(1).max(100);

function parseInput<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new CommandError(`Invalid ${label}: ${result.error.issues.map((i) => i.message).join("; ")}`);
  return result.data;
}

async function createAdmin({ db, clock, config, print }: CommandContext) {
  const options = parseOptions(
    { email: { type: "string" }, "first-name": { type: "string" }, "last-name": { type: "string" } },
    USAGE,
  );
  if (options.email === undefined) throw new CommandError(`--email is required.\n\n${USAGE}`);
  const email = parseInput(EmailSchema, options.email, "email");

  const promote = async () => {
    const user = await db.user.findUnique({ where: { email } });
    if (!user) return false;
    if (user.role === "ADMIN") {
      print(`${email} is already an Admin; nothing changed.`);
    } else {
      await db.user.update({ where: { id: user.id }, data: { role: "ADMIN", updatedAt: clock.now() } });
      print(`Promoted ${email} to Admin.`);
    }
    if (!user.emailVerifiedAt) print("Note: this user has not verified their email address yet.");
    return true;
  };
  if (await promote()) return;

  if (options["first-name"] === undefined || options["last-name"] === undefined) {
    throw new CommandError(`No user has the email ${email}. To create one, give --first-name and --last-name.\n\n${USAGE}`);
  }
  const firstName = parseInput(NameSchema, options["first-name"], "first name");
  const lastName = parseInput(NameSchema, options["last-name"], "last name");
  const password = parseInput(PasswordSchema, await readSecret(`Password for ${email}`), "password");
  const passwordHash = await hashPassword(password, config.PASSWORD_HASH_ROUNDS);

  const now = clock.now();
  try {
    await db.user.create({
      data: { firstName, lastName, email, passwordHash, role: "ADMIN", emailVerifiedAt: now, createdAt: now, updatedAt: now },
    });
  } catch (error) {
    // Someone signed up with this email meanwhile: promote them instead.
    if (isUniqueViolation(error) && (await promote())) return;
    throw error;
  }
  print(`Created Admin ${email}.`);
}

await runCommand(createAdmin);
