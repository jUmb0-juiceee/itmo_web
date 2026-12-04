import {requestRealtime} from './request-realtime';

export type ImportMode = 'skip' | 'update';
export type ImportStatus = 'new' | 'existing' | 'invalid' | 'created' | 'updated' | 'skipped' | 'conflict';

export interface ImportRowReport {
  rowNumber: number;
  isu?: string | number;
  status: ImportStatus;
  error?: string;
}

export class StudentCsvImport {
  readonly preview: ImportRowReport[] = [];
  readonly applied: ImportRowReport[] = [];

  private constructor(
    private readonly channel: RTCDataChannel,
    private readonly jobId: string,
    readonly total: number,
  ) {}

  get connected(): boolean {
    return this.channel.readyState === 'open';
  }

  static async upload(channel: RTCDataChannel, file: File, decodeEscaped: boolean, signal: AbortSignal) {
    if (file.size === 0 || file.size > 1_000_000) throw new Error('Выбери непустой CSV размером до 1 МБ.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const {jobId} = await requestRealtime<{jobId: string}>(channel, {
      command: 'csv.import.begin', decodeEscaped,
    }, signal);
    for (let offset = 0, sequence = 0; offset < bytes.length; offset += 8192, sequence++) {
      const base64 = btoa(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
      await requestRealtime(channel, {command: 'csv.import.chunk', jobId, sequence, base64}, signal);
    }
    const {total} = await requestRealtime<{total: number}>(channel, {command: 'csv.import.prepare', jobId}, signal);
    return new StudentCsvImport(channel, jobId, total);
  }

  async loadPreview(signal: AbortSignal, onPage: () => void): Promise<void> {
    await this.loadPages('csv.import.preview', this.preview, signal, onPage);
  }

  async apply(mode: ImportMode, signal: AbortSignal, onPage: () => void): Promise<void> {
    await this.loadPages('csv.import.apply', this.applied, signal, onPage, mode);
  }

  private async loadPages(
    command: string, report: ImportRowReport[], signal: AbortSignal, onPage: () => void, mode?: ImportMode,
  ): Promise<void> {
    while (report.length < this.total) {
      const {rows} = await requestRealtime<{rows: ImportRowReport[]}>(this.channel, {
        command, jobId: this.jobId, offset: report.length, mode,
      }, signal);
      if (rows?.length !== Math.min(25, this.total - report.length)) {
        throw new Error('Сервер вернул неполный отчёт по CSV.');
      }
      report.push(...rows);
      onPage();
    }
  }
}
