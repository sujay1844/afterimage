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

  constructor(folder: string) {
    this.folder = folder
  }

  /** Reads what a previous run left behind, and starts a new file. */
  async open(): Promise<Buffer[]> {
    await mkdir(this.folder, { recursive: true })
    const numbers = await this.listFiles()
    const records: Buffer[] = []
    for (const number of numbers) records.push(...parse(await readFile(this.path(number))))
    this.number = (numbers.at(-1) ?? 0) + 1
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

  /** Starts a new file, and returns the number that everything appended so far is below. */
  async rotate(): Promise<number> {
    while (this.writing) await this.writing
    await this.file?.close()
    this.number++
    await this.startFile()
    return this.number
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
    while (this.waiting.length > 0) {
      const batch = this.waiting
      this.waiting = []
      try {
        await this.file!.appendFile(Buffer.concat(batch.flatMap(({ record }) => [header(record), record])))
        await this.file!.datasync()
        for (const { done } of batch) done()
      } catch (error) {
        for (const { failed } of batch) failed(error)
      }
    }
    this.writing = null
  }

  private async startFile(): Promise<void> {
    this.file = await open(this.path(this.number), 'a')
    await syncFolder(this.folder)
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
    if (end > data.length || crc32(record) !== data.readUInt32LE(offset + 4)) break
    records.push(record)
    offset = end
  }
  return records
}
