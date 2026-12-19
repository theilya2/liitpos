import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { isNativeApp, shareCachedFile } from "@/lib/pos/native";

export type FileShareResult = "shared" | "saved" | "cancelled";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function cancelled(error: unknown): boolean {
  if (error instanceof DOMException && error.name === "AbortError") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /cancel/i.test(message);
}

export function downloadFile(bytes: Uint8Array, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * On the Android app the file goes to the share sheet (mail, WhatsApp, Drive).
 * In a browser it downloads, which is what a back-office computer expects.
 */
export async function shareOrDownloadFile(bytes: Uint8Array, filename: string, type: string, title: string): Promise<FileShareResult> {
  if (isNativeApp()) {
    const base64 = bytesToBase64(bytes);
    try {
      await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache });
      const file = await Filesystem.getUri({ path: filename, directory: Directory.Cache });
      await Share.share({ title, text: title, files: [file.uri], dialogTitle: title });
      return "shared";
    } catch (error) {
      if (cancelled(error)) return "cancelled";
      try {
        shareCachedFile(filename, base64, type, title, title);
        return "shared";
      } catch (nativeError) {
        if (cancelled(nativeError)) return "cancelled";
      }
    }
  }
  downloadFile(bytes, filename, type);
  return "saved";
}
