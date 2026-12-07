import * as FileSystem from "expo-file-system/legacy";

/** The server address and access key the phone app last connected with. */
export type SavedConnection = { server?: string; accessKey?: string };

// The app's private documents folder: other apps cannot read it, and uninstalling removes it.
const path = `${FileSystem.documentDirectory ?? ""}oi-connection.json`;

export async function loadConnection(): Promise<SavedConnection> {
  try {
    if (!(await FileSystem.getInfoAsync(path)).exists) return {};
    const value: unknown = JSON.parse(await FileSystem.readAsStringAsync(path));
    if (!value || typeof value !== "object") return {};
    const { server, accessKey } = value as Record<string, unknown>;
    return {
      server: typeof server === "string" ? server : undefined,
      accessKey: typeof accessKey === "string" ? accessKey : undefined,
    };
  } catch {
    return {};
  }
}

export async function saveConnection(value: SavedConnection) {
  await FileSystem.writeAsStringAsync(path, JSON.stringify(value));
}

/** The phone app talks to a server chosen at run time. */
export const choosesServer = true;
