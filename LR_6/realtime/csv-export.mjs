import {randomUUID} from 'node:crypto';

const columns = ['isu', 'fio', 'group', 'dorm', 'room', 'date', 'isForeigner', 'notes'];
const chunkLimit = 8192;

function encodeCell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^(?:'|[\t\r\n]|\s*[=+\-@])/.test(text)) {
    text = "'" + text;
  }
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function encodeRow(student) {
  return columns.map(column => encodeCell(student[column])).join(',') + '\r\n';
}

export function createCsvExport(students) {
  const jobId = randomUUID();
  let position = 0;
  let sequence = 0;

  return {
    jobId,
    totalRows: students.length,
    next() {
      let text = sequence === 0 ? '\uFEFF' + columns.join(',') + '\r\n' : '';
      let bytes = Buffer.byteLength(text);
      while (position < students.length) {
        const row = encodeRow(students[position]);
        const rowBytes = Buffer.byteLength(row);
        if (rowBytes > chunkLimit) throw new Error('CSV row exceeds chunk limit');
        if (bytes + rowBytes > chunkLimit) break;
        bytes += rowBytes;
        text += row;
        position++;
      }
      return {jobId, sequence: sequence++, text, rowsWritten: position, done: position === students.length};
    },
  };
}

export function createExportSession(loadSnapshot) {
  const controller = new AbortController();
  let loading = false;
  let job;
  let timer;

  function clearJob() {
    clearTimeout(timer);
    job = undefined;
  }

  return {
    async start() {
      if (loading) throw new Error('Export is already starting');
      loading = true;
      clearJob();
      try {
        const snapshot = await loadSnapshot(controller.signal);
        controller.signal.throwIfAborted();
        job = createCsvExport(snapshot);
        timer = setTimeout(clearJob, 60_000).unref();
        return {jobId: job.jobId, totalRows: job.totalRows};
      } finally {
        loading = false;
      }
    },
    next(jobId) {
      if (!job || job.jobId !== jobId) throw new Error('Export not found');
      const chunk = job.next();
      if (chunk.done) clearJob();
      return chunk;
    },
    close() {
      controller.abort();
      clearJob();
    },
  };
}
