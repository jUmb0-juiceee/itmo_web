import {Pool} from 'pg';

const database = new Pool({connectionTimeoutMillis: 2500, query_timeout: 3000});
database.on('error', error => console.error(error.message));

export async function saveEvent(eventId, payload) {
  const result = await database.query(
    'INSERT INTO student_audit.events(event_id, payload) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [eventId, payload],
  );
  return result.rowCount === 1;
}

export async function listEvents(limit) {
  const result = await database.query(
    `SELECT event_id AS "eventId",
            payload->>'action' AS action,
            payload->>'actor' AS actor,
            payload->>'occurredAt' AS "occurredAt",
            (payload->'before'->>'isu')::integer AS "previousIsu",
            (payload->'after'->>'isu')::integer AS "nextIsu"
     FROM student_audit.events
     ORDER BY event_id DESC
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

export function* auditBatches(events) {
  const batchSize = 25;
  for (let offset = 0; offset < events.length; offset += batchSize) {
    yield {events: events.slice(offset, offset + batchSize), done: offset + batchSize >= events.length};
  }
  if (events.length === 0) yield {events: [], done: true};
}
