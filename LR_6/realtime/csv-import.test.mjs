import assert from 'node:assert/strict';
import test from 'node:test';
import {createCsvExport} from './csv-export.mjs';
import {createImportSession, parseStudentsCsv} from './csv-import.mjs';

const header = 'isu,fio,group,dorm,room,date,isForeigner,notes';

test('reads CSV export with BOM, newlines, quotes and escaped text', () => {
  const students = [
    {isu: 100001, fio: 'Иванов Иван Иванович', group: 'M3301', notes: '=1,"строка"\r\nвторая строка'},
    {isu: 100002, fio: 'Петров Пётр Петрович', group: 'M3301', notes: "'апостроф"},
  ];
  const {text} = createCsvExport(students).next();
  const rows = parseStudentsCsv(Buffer.from(text), true);
  assert.deepEqual(rows.map(row => row.student.notes), students.map(student => student.notes));
  assert.deepEqual(rows.map(row => row.rowNumber), [2, 4]);
  assert.match(parseStudentsCsv(Buffer.from(text))[0].student.notes, /^'/);
});

test('reports duplicate ISUs and malformed rows without dropping valid rows', () => {
  const csv = header + '\n100001,Имя,M3301,,,,,\n+0100001,Имя,M3301,,,,,\n100002,Имя\n100003,Имя,M3301,,,,,';
  const rows = parseStudentsCsv(Buffer.from(csv));
  assert.match(rows[0].error, /повторяется/);
  assert.match(rows[1].error, /повторяется/);
  assert.match(rows[2].error, /восемь полей/);
  assert.equal(rows[3].error, null);
  assert.throws(() => parseStudentsCsv(Buffer.from(header + '\n100001,"незакрытая кавычка')), /Не закрыта/);
  assert.throws(() => parseStudentsCsv(Buffer.from([0xff])), /UTF-8/);
});

test('checks every page before writes and retries a batch with the same operation IDs', async () => {
  const operations = [];
  const session = createImportSession(async (path, rows) => {
    if (path === 'import-preview') {
      return rows.map(student => ({student, revision: student.isu === '100002' ? '1:2' : null}));
    }
    operations.push(rows.map(row => row.operationId));
    if (operations.length === 1) throw new Error('Temporary error');
    return rows.map(() => ({status: 'created'}));
  });
  const {jobId} = await session.run({command: 'csv.import.begin'});
  const run = (action, data) => session.run({command: 'csv.import.' + action, jobId, ...data});
  const base64 = Buffer.from(header + '\n100001,Имя,M3301,,,,,\n100002,Имя,M3301,,,,,').toString('base64');
  await run('chunk', {sequence: 0, base64});
  assert.deepEqual(await run('prepare'), {total: 2});
  await assert.rejects(run('apply', {offset: 0, mode: 'skip'}), /последовательность/);
  const preview = await run('preview', {offset: 0});
  assert.deepEqual(preview.rows.map(row => row.status), ['new', 'existing']);
  await assert.rejects(run('apply', {offset: 0, mode: 'skip'}), /Temporary error/);
  const result = await run('apply', {offset: 0, mode: 'skip'});
  assert.deepEqual(result.rows.map(row => row.status), ['created', 'skipped']);
  assert.deepEqual(await run('apply', {offset: 0, mode: 'skip'}), result);
  assert.deepEqual(operations, [[operations[0][0]], [operations[0][0]]]);
  session.close();
});
