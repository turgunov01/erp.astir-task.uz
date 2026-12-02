import { prisma } from './prisma'
import { isAllowedMimeType } from './storage'

/**
 * The studio's file kinds (Settings → «Типы файлов»): what a production file
 * is, by its extension. Read on every upload, so kept in memory briefly.
 *
 * They also widen what may be uploaded: a Maya scene or a Nuke script comes
 * in as application/octet-stream, which the plain mime allowlist refuses, yet
 * these are exactly the files a studio exchanges. An extension the studio
 * has named as one of its kinds is accepted whatever the browser called it.
 */

export interface FileKindRow {
  id: string
  name: string
  extensions: string[]
  color: string | null
  order: number
}

const LIFETIME_MS = 30_000
let cache: FileKindRow[] | null = null
let loadedAt = 0

export async function fileKinds(): Promise<FileKindRow[]> {
  if (cache && Date.now() - loadedAt < LIFETIME_MS) return cache
  cache = await prisma.fileKind.findMany({
    select: { id: true, name: true, extensions: true, color: true, order: true },
    orderBy: [{ order: 'asc' }, { name: 'asc' }]
  })
  loadedAt = Date.now()
  return cache
}

export function forgetFileKinds() {
  cache = null
}

/** "scene_v003.MA" → "ma"; no dot → "". */
export function extensionOf(name: string | null | undefined): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? ''
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

/** Which kind a file name belongs to, from a loaded catalogue. */
export function kindOf(name: string | null | undefined, kinds: FileKindRow[]): string | null {
  const ext = extensionOf(name)
  if (!ext) return null
  return kinds.find(kind => kind.extensions.includes(ext))?.id ?? null
}

/** The mime allowlist, or an extension the studio named as one of its file kinds. */
export async function isAllowedUpload(mimeType: string, fileName: string | null | undefined): Promise<boolean> {
  if (isAllowedMimeType(mimeType)) return true
  const ext = extensionOf(fileName)
  if (!ext) return false
  return (await fileKinds()).some(kind => kind.extensions.includes(ext))
}
