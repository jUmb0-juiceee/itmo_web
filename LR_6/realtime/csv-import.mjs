import {randomUUID} from 'node:crypto';

const columns = ['isu', 'fio', 'group', 'dorm', 'room', 'date', 'isForeigner', 'notes'];
const maxBytes = 1_000_000;
const maxRows = 500;
const batchSize = 25;

function readRecords(text) {
  const records = [];
  let fields = [];
  let field = '';
  let state = 'start';
  let line = 1;
  let rowNumber = 1;

  function finishField() {
    fields.push(field);
    field = '';
    state = 'start';
  }

  function finishRecord() {
    finishField();
    if (fields.some(value => value !== '') || fields.length > 1) {
      records.push({rowNumber, fields});
      if (records.length > maxRows + 1) throw new Error('В файле больше 500 записей.');
    }
    fields = [];
  }

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (state === 'quoted') {
      if (character === '"') {
        state = 'closed';
      } else {
        field += character;
        if (character === '\n' || (character === '\r' && text[index + 1] !== '\n')) line++;
      }
    } else if (character === '"') {
      if (state === 'closed') field += '"';
      else if (state !== 'start') throw new Error(`Лишняя кавычка в строке ${line}.`);
      state = 'quoted';
    } else if (character === ',') {
      finishField();
    } else if (character === '\r' || character === '\n') {
      finishRecord();
      if (character === '\r' && text[index + 1] === '\n') index++;
      rowNumber = ++line;
    } else {
      if (state === 'closed') throw new Error(`Лишний символ после кавычек в строке ${line}.`);
      field += character;
      state = 'plain';
    }
  }
  if (state === 'quoted') throw new Error(`Не закрыта кавычка в записи со строки ${rowNumber}.`);
  finishRecord();
  return records;
}

export function parseStudentsCsv(bytes, decodeEscaped = false) {
  let text;
  try {
    text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw new Error('Сохрани CSV в кодировке UTF-8.');
  }
  const [header, ...records] = readRecords(text);
  if (!header || header.fields.length !== columns.length
      || !columns.every(column => header.fields.includes(column))) {
    throw new Error('Нужны столбцы isu, fio, group, dorm, room, date, isForeigner, notes.');
  }
  if (records.length === 0) throw new Error('В CSV нет записей.');
  const rows = records.map(({rowNumber, fields}) => {
    const student = Object.fromEntries(header.fields.map((column, index) => {
      const cell = fields[index];
      const escaped = decodeEscaped && cell?.startsWith("'") && /^(?:'|[\t\r\n]|\s*[=+\-@])/.test(cell.slice(1));
      return [column, (escaped ? cell.slice(1) : cell) || null];
    }));
    return {
      rowNumber,
      student,
      error: fields.length === columns.length ? null : 'В записи должно быть восемь полей.',
    };
  });
  const isuKeys = rows.map(({student}) => {
    const value = student.isu?.trim();
    return value && /^[+-]?\d+$/.test(value) ? String(BigInt(value)) : null;
  });
  const counts = new Map();
  for (const key of isuKeys) {
    if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  rows.forEach((row, index) => {
    if ((counts.get(isuKeys[index]) ?? 0) > 1) row.error ??= 'ИСУ повторяется в файле.';
  });
  return rows;
}

export function createImportSession(callJava) {
  const controller = new AbortController();
  let job;
  let busy = false;

  async function previewPage(current, page) {
    const candidates = page.filter(row => !row.error);
    const results = candidates.length ? await callJava('import-preview',
      candidates.map(row => row.student), controller.signal) : [];
    candidates.forEach((row, index) => {
      row.preview = results[index];
    });
    for (const row of page) {
      const error = row.error ?? row.preview?.error;
      row.status = error ? 'invalid' : row.preview.revision ? 'existing' : 'new';
    }
    current.previewed += page.length;
  }

  async function applyPage(current, page) {
    const candidates = page.filter(row =>
      row.status === 'new' || (row.status === 'existing' && current.mode === 'update'));
    const results = candidates.length ? await callJava('import-apply', candidates.map(row => ({
      operationId: row.operationId,
      student: row.preview.student,
      expectedRevision: row.preview.revision,
    })), controller.signal) : [];
    candidates.forEach((row, index) => {
      row.result = results[index];
    });
    for (const row of page) {
      row.result ??= row.status === 'invalid'
        ? {status: 'invalid', error: row.error ?? row.preview.error}
        : {status: 'skipped'};
    }
    current.applied += page.length;
  }

  return {
    close() {
      controller.abort();
      job = undefined;
    },
    async run(command) {
      controller.signal.throwIfAborted();
      if (busy) throw new Error('Дождись завершения текущего запроса импорта.');
      if (command.command === 'csv.import.begin') {
        job = {
          id: randomUUID(), chunks: [], bytes: 0, previewed: 0, applied: 0,
          decodeEscaped: command.decodeEscaped === true,
        };
        return {jobId: job.id};
      }
      if (!job || command.jobId !== job.id) throw new Error('Загрузи CSV заново.');
      if (command.command === 'csv.import.chunk') {
        if (!job.chunks || command.sequence !== job.chunks.length || typeof command.base64 !== 'string'
            || !/^[A-Za-z0-9+/]+={0,2}$/.test(command.base64)) {
          throw new Error('Некорректный блок CSV.');
        }
        const chunk = Buffer.from(command.base64, 'base64');
        if (chunk.length === 0 || chunk.length > 8192 || job.bytes + chunk.length > maxBytes) {
          throw new Error('Размер файла превышает 1 МБ или блок повреждён.');
        }
        job.chunks.push(chunk);
        job.bytes += chunk.length;
        return {};
      }
      if (command.command === 'csv.import.prepare') {
        if (!job.rows) {
          job.rows = parseStudentsCsv(Buffer.concat(job.chunks, job.bytes), job.decodeEscaped)
            .map(row => ({...row, operationId: randomUUID()}));
          job.chunks = undefined;
        }
        return {total: job.rows.length};
      }
      const {offset, mode} = command;
      if (!job.rows || !Number.isInteger(offset) || offset < 0 || offset >= job.rows.length
          || offset % batchSize !== 0) {
        throw new Error('Некорректная страница импорта.');
      }
      const current = job;
      const page = current.rows.slice(offset, offset + batchSize);
      busy = true;
      try {
        if (command.command === 'csv.import.preview' && offset <= current.previewed) {
          if (offset === current.previewed) await previewPage(current, page);
          return {rows: page.map(row => ({
            rowNumber: row.rowNumber, isu: row.preview?.student?.isu ?? row.student.isu?.slice(0, 40),
            status: row.status, error: row.error ?? row.preview?.error,
          }))};
        }
        if (command.command === 'csv.import.apply' && current.previewed === current.rows.length
            && offset <= current.applied && ['skip', 'update'].includes(mode)
            && (!current.mode || mode === current.mode)) {
          current.mode = mode;
          if (offset === current.applied) await applyPage(current, page);
          return {rows: page.map(row => ({
            rowNumber: row.rowNumber, isu: row.preview?.student?.isu ?? row.student.isu?.slice(0, 40),
            ...row.result,
          }))};
        }
        throw new Error('Нарушена последовательность импорта.');
      } finally {
        busy = false;
      }
    },
  };
}
