export function droppedFilePastes(paths: readonly string[]): string[] {
  return paths
    .filter((path) => path.startsWith('/') && !/[\x00-\x1f\x7f-\x9f]/.test(path))
    .map((path, index) => {
      const escaped = /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
      // A separate paste lets the CLI recognize each image while preserving argument spacing in a shell.
      return index === 0 ? escaped : ` ${escaped}`;
    });
}
