import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

/** Photos waiting to be sent live in the app's private documents folder, out of the OS cache. */
export function receiptsDir(): Directory {
  const dir = new Directory(Paths.document, "receipts");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function deleteLocal(uri: string | null | undefined) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}

/** Copy a picked or captured photo into app storage and return the new URI. */
export async function persistPhoto(uri: string): Promise<string> {
  const dest = new File(receiptsDir(), `${Crypto.randomUUID()}.jpg`);
  await new File(uri).copy(dest);
  return dest.uri;
}
