type Entry = { name: string; id: string | null };
export type Bucket = {
  list(path: string, options: { limit: number }): PromiseLike<{ data: Entry[] | null; error: unknown }>;
  remove(paths: string[]): PromiseLike<{ error: unknown }>;
};

/**
 * Deletes every file under a folder. Throws on any failure, so an account is never
 * deleted while its documents remain.
 */
export async function removeFolder(bucket: Bucket, folder: string, depth = 0): Promise<void> {
  if (!folder || depth > 4) throw new Error("Refusing to clean up this folder");
  // Listings are paged, and each pass removes what it listed.
  for (let pass = 0; pass < 1000; pass++) {
    const { data, error } = await bucket.list(folder, { limit: 100 });
    if (error) throw new Error("Could not list files", { cause: error });
    if (!data?.length) return;
    const files = data.filter((e) => e.id !== null).map((e) => `${folder}/${e.name}`);
    for (const sub of data.filter((e) => e.id === null)) {
      await removeFolder(bucket, `${folder}/${sub.name}`, depth + 1);
    }
    if (files.length) {
      const removed = await bucket.remove(files);
      if (removed.error) throw new Error("Could not remove files", { cause: removed.error });
    }
  }
  throw new Error("Files are still present after cleanup");
}
