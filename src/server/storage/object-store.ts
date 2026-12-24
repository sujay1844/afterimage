import { mkdir, open, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** The few operations we need from S3 or anything like it. */
export interface ObjectStore {
  put(key: string, data: Buffer): Promise<void>
  getRange(key: string, offset: number, length: number): Promise<Buffer>
  delete(key: string): Promise<void>
  list(): Promise<string[]>
}

export class FileStore implements ObjectStore {
  private readonly folder: string

  constructor(folder: string) {
    this.folder = folder
  }

  /** The object appears under its name only once it is complete and on disk. */
  async put(key: string, data: Buffer): Promise<void> {
    const path = join(this.folder, key)
    await mkdir(dirname(path), { recursive: true })
    const file = await open(`${path}.partial`, 'w')
    try {
      await file.writeFile(data)
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(`${path}.partial`, path)
    await syncFolder(dirname(path))
  }

  async getRange(key: string, offset: number, length: number): Promise<Buffer> {
    const file = await open(join(this.folder, key), 'r')
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, offset)
      if (bytesRead !== length) throw new Error(`${key} ends before byte ${offset + length}`)
      return buffer
    } finally {
      await file.close()
    }
  }

  async delete(key: string): Promise<void> {
    await rm(join(this.folder, key), { force: true })
  }

  async list(): Promise<string[]> {
    await mkdir(this.folder, { recursive: true })
    return (await readdir(this.folder)).filter((name) => !name.endsWith('.partial'))
  }
}

export async function syncFolder(path: string): Promise<void> {
  const folder = await open(path, 'r')
  try {
    await folder.sync()
  } finally {
    await folder.close()
  }
}
