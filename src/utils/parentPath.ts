/** Move up one URL segment, ignoring a trailing slash. */
export function parentPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, "");
  return path.slice(0, path.lastIndexOf("/")) || "/";
}