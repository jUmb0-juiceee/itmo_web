import {requestRealtime} from './request-realtime';

interface ExportResponse {
  jobId: string;
  totalRows: number;
  sequence: number;
  rowsWritten: number;
  text: string;
  done: boolean;
}

export async function downloadStudentsCsv(
  channel: RTCDataChannel,
  signal: AbortSignal,
  onProgress: (rowsWritten: number, totalRows: number) => void,
): Promise<void> {
  const {jobId, totalRows} = await requestRealtime<ExportResponse>(channel, {command: 'csv.start'}, signal);
  onProgress(0, totalRows);
  const chunks: string[] = [];
  let rowsWritten = 0;
  for (let sequence = 0; ; sequence++) {
    const chunk = await requestRealtime<ExportResponse>(channel, {command: 'csv.next', jobId}, signal);
    if (chunk.jobId !== jobId || chunk.sequence !== sequence || typeof chunk.text !== 'string'
        || chunk.rowsWritten < rowsWritten || chunk.rowsWritten > totalRows
        || (chunk.done && chunk.rowsWritten !== totalRows)) {
      throw new Error('Сервер вернул неполный CSV. Запусти экспорт снова.');
    }
    chunks.push(chunk.text);
    rowsWritten = chunk.rowsWritten;
    onProgress(rowsWritten, totalRows);
    if (chunk.done) break;
  }
  signal.throwIfAborted();
  const file = new Blob(chunks, {type: 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'students.csv';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
