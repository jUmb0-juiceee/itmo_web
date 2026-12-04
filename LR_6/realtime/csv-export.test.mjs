import assert from 'node:assert/strict';
import test from 'node:test';
import {createCsvExport, createExportSession} from './csv-export.mjs';

test('CSV preserves Cyrillic, newlines and quotes and escapes formulas', () => {
  const job = createCsvExport([{
    isu: 123456,
    fio: 'Иванов Иван Иванович',
    group: 'M3301',
    isForeigner: false,
    notes: '=1+2,"цитата"\nвторая строка',
  }]);
  const chunk = job.next();
  assert.equal(chunk.text, '\uFEFFisu,fio,group,dorm,room,date,isForeigner,notes\r\n'
    + '123456,Иванов Иван Иванович,M3301,,,,false,"\'=1+2,""цитата""\nвторая строка"\r\n');
  assert.equal(chunk.done, true);
});

test('the client pulls ordered UTF-8 chunks from a single snapshot', async () => {
  const students = Array.from({length: 100}, (_, index) => ({
    isu: 100000 + index,
    notes: 'я'.repeat(500),
  }));
  let calls = 0;
  const session = createExportSession(async () => {
    calls++;
    return [...students];
  });
  const {jobId, totalRows} = await session.start();
  assert.equal(totalRows, 100);
  students.push({isu: 123456, notes: 'new'});
  const chunks = [];
  do {
    const chunk = session.next(jobId);
    assert.equal(chunk.sequence, chunks.length);
    assert.ok(Buffer.byteLength(chunk.text) <= 8192);
    chunks.push(chunk);
  } while (!chunks.at(-1).done);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.at(-1).rowsWritten, totalRows);
  assert.equal(calls, 1);
  assert.throws(() => session.next(jobId), /Export not found/);
  session.close();
});
