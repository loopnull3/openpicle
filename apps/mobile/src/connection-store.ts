/** The server address and access key the phone app last connected with. */
export type SavedConnection = { server?: string; accessKey?: string };

// The web app is served by the Oi server itself (same origin) and does not keep the
// access key in browser storage.
export async function loadConnection(): Promise<SavedConnection> {
  return {};
}

export async function saveConnection(_value: SavedConnection) {}

/** The web app always uses the server it was opened from. */
export const choosesServer = false;
