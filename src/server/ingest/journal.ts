import { type FileHandle, mkdir, open, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { syncFolder } from '../storage/object-store.ts'

const HEADER_LENGTH = 8

/**
 * A write-ahead log. A batch is acknowledged once it is in here, and processed afterwards, so a crash loses nothing.
 *
 * Each record is its length, its checksum and its bytes. A crash in the middle of a write leaves a record whose
 * checksum does not match, which marks the end of the log.
 */
export class Journal {
  private readonly folder: string
  private file: FileHandle | null = null
  private number = 0
  private waiting: { record: Buffer; done: () => void; failed: (error: unknown) => void }[] = []
  private writing: Promise<void> | null = null
  private rotating: PromiseWithResolvers<number> | null = null
  /** A write that failed may have left half a record, and nothing after it could be read again. */
  private isTorn = false

  constructor(folder: string) {
    this.folder = folder
  }

  /** Reads what a previous run left behind, and starts a new file. */
  async open(): Promise<Buffer[]> {
    await mkdir(this.folder, { recursive: true })
    const numbers = await this.listFiles()
    const records: Buffer[] = []
    for (const number of numbers) records.push(...parse(await readFile(this.path(number))))
    this.number = numbers.at(-1) ?? 0
    await this.startFile()
    return records
  }

  /** Resolves once the record is on disk. Records that arrive during a write share the next one. */
  append(record: Buffer): Promise<void> {
    return new Promise((done, failed) => {
      this.waiting.push({ record, done, failed })
      this.writing ??= this.write()
    })
  }

  /** Starts a new file, and returns its number. Everything acknowledged so far is in older files. */
  rotate(): Promise<number> {
    this.rotating ??= Promise.withResolvers()
    const { promise } = this.rotating
    this.writing ??= this.write()
    return promise
  }

  async deleteBefore(number: number): Promise<void> {
    for (const old of await this.listFiles()) if (old < number) await rm(this.path(old), { force: true })
  }

  async close(): Promise<void> {
    while (this.writing) await this.writing
    await this.file?.close()
    this.file = null
  }

  private async write(): Promise<void> {
    while (this.waiting.length > 0 || this.rotating) {
      if (this.rotating) await this.finishRotating(this.rotating)
      const batch = this.waiting
      this.waiting = []
      if (batch.length === 0) continue
      try {
        if (this.isTorn) await this.startFile()
        this.isTorn = true
        await this.file!.appendFile(Buffer.concat(batch.flatMap(({ record }) => [header(record), record])))
        await this.file!.datasync()
        this.isTorn = false
        for (const { done } of batch) done()
      } catch (error) {
        for (const { failed } of batch) failed(error)
      }
    }
    this.writing = null
  }

  private async finishRotating({ resolve, reject }: PromiseWithResolvers<number>): Promise<void> {
    this.rotating = null
    await this.startFile().then(() => resolve(this.number), reject)
  }

  private async startFile(): Promise<void> {
    const old = this.file
    this.number++
    this.file = await open(this.path(this.number), 'a')
    this.isTorn = false
    await syncFolder(this.folder)
    await old?.close()
  }

  private async listFiles(): Promise<number[]> {
    const names = await readdir(this.folder)
    return names
      .filter((name) => name.endsWith('.log'))
      .map((name) => Number.parseInt(name, 10))
      .sort((a, b) => a - b)
  }

  private path(number: number): string {
    return join(this.folder, `${String(number).padStart(10, '0')}.log`)
  }
}

function header(record: Buffer): Buffer {
  const bytes = Buffer.alloc(HEADER_LENGTH)
  bytes.writeUInt32LE(record.length, 0)
  bytes.writeUInt32LE(crc32(record), 4)
  return bytes
}

function parse(data: Buffer): Buffer[] {
  const records: Buffer[] = []
  let offset = 0
  while (offset + HEADER_LENGTH <= data.length) {
    const start = offset + HEADER_LENGTH
    const end = start + data.readUInt32LE(offset)
    const record = data.subarray(start, end)
    // A power cut can leave zeros at the end, and the checksum of nothing is zero.
    if (start === end || end > data.length || crc32(record) !== data.readUInt32LE(offset + 4)) break
    records.push(record)
    offset = end
  }
  return records
}
