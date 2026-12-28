import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { parseEnv } from "node:util";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

const folder = join(homedir(), ".config", "signkit");
const pathFor = (origin) =>
  join(folder, createHash("sha256").update(origin).digest("hex") + ".env");
export const loginHint =
  "Run ~/.local/bin/signkit login in a private terminal. Never paste the key into chat.";

function validate(key) {
  if (!/^(sk_)?[a-f0-9]{64}$/.test(key ?? ""))
    throw Error("Enter a valid SignKit agent key.");
  return key;
}
export async function fromFile(origin, file) {
  const v = parseEnv(await readFile(file, "utf8"));
  if (v.SIGNKIT_URL !== origin)
    throw Error("Use the private SignKit TXT for " + origin + ".");
  return validate(v.SIGNKIT_MCP_KEY);
}
export async function credential(origin) {
  const explicit = process.env.SIGNKIT_MCP_KEY?.trim();
  if (explicit) return explicit;
  const file = pathFor(origin);
  try {
    const s = await lstat(file);
    if (!s.isFile() || (s.mode & 0o077) !== 0)
      throw Error("Check the permissions of your SignKit credential file.");
    return await fromFile(origin, file);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
}
async function prompt(origin) {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw Error(
      "Open an interactive terminal for login or use login --credentials /path/to/account.txt.",
    );
  const silent = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const rl = createInterface({
    input: process.stdin,
    output: silent,
    terminal: true,
    historySize: 0,
  });
  process.stderr.write("SignKit agent key for " + origin + " (hidden)  ");
  const controller = new AbortController();
  rl.once("SIGINT", () => controller.abort());
  try {
    return validate(
      (await rl.question("", { signal: controller.signal })).trim(),
    );
  } finally {
    rl.close();
    process.stderr.write("\n");
  }
}
export async function login(origin, file, verify) {
  const key = file ? await fromFile(origin, file) : await prompt(origin);
  const result = await verify(key);
  await mkdir(folder, { mode: 0o700, recursive: true });
  if (!(await lstat(folder)).isDirectory())
    throw Error("Check the SignKit configuration directory.");
  const dest = pathFor(origin),
    tmp = dest + "." + randomUUID();
  try {
    await writeFile(
      tmp,
      "SIGNKIT_URL=" + origin + "\nSIGNKIT_MCP_KEY=" + key + "\n",
      { flag: "wx", mode: 0o600 },
    );
    await rename(tmp, dest);
  } finally {
    await unlink(tmp).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
  return {
    ...result,
    saved: true,
    ...(process.env.SIGNKIT_MCP_KEY?.trim() &&
    process.env.SIGNKIT_MCP_KEY.trim() !== key
      ? {
          warning:
            "SIGNKIT_MCP_KEY overrides the saved login. Remove it from this process to use the new key.",
        }
      : {}),
  };
}
export async function logout(origin) {
  await unlink(pathFor(origin)).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  return {
    origin,
    saved: false,
    environmentKeySet: !!process.env.SIGNKIT_MCP_KEY?.trim(),
  };
}
