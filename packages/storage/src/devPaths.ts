/**
 * Dev-only helper: URL of the project root as the Vite dev server serves it.
 *
 * Modules outside `apps/web` are served as `/@fs/<absolute path>`, so this
 * module's own URL tells where the project folder is. Used to fetch files such
 * as `fixtures/…` in dev without making them build assets. Returns undefined
 * when the URL does not have the expected shape (production builds).
 */
export function devProjectRootUrl(): string | undefined {
  const url = import.meta.url
  const marker = '/packages/storage/src/'
  const i = url.indexOf(marker)
  if (i < 0 || !url.includes('/@fs/')) return undefined
  return url.slice(0, i)
}
