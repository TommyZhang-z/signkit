// Different domain and format from legacy one-recipient tokens.
export async function partyToken(
  key: string,
  id: string,
  hash: string,
  party: string,
) {
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign(
    "HMAC",
    secret,
    encoder.encode(JSON.stringify(["signkit-participant-v1", id, hash, party])),
  );
  return (
    id +
    "." +
    party +
    "." +
    Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
  );
}
