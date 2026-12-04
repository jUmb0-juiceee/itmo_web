import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {RTCPeerConnection} from 'werift';
import {auditBatches, listEvents, saveEvent} from './audit.mjs';
import {createExportSession} from './csv-export.mjs';
import {createImportSession} from './csv-import.mjs';

const javaUrl = process.env.JAVA_API_URL ?? 'http://127.0.0.1:8084';
const advertisedAddress = process.env.WEBRTC_HOST ?? '127.0.0.1';
const icePortRange = [
  Number(process.env.WEBRTC_UDP_MIN ?? 46100),
  Number(process.env.WEBRTC_UDP_MAX ?? 46116),
];
const peers = new Set();
const channels = new Set();
const eventSecret = process.env.REALTIME_EVENT_SECRET;
const auditLimits = new Set([10, 20, 50, 100, 250]);

function respond(response, status, data) {
  response.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
  response.end(JSON.stringify(data));
}

async function readJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 32_768) throw new Error('Request exceeds size limit');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function readOffer(request) {
  const offer = await readJson(request);
  if (offer?.type !== 'offer' || typeof offer.sdp !== 'string'
      || !/^m=application /m.test(offer.sdp) || /^m=(audio|video) /m.test(offer.sdp)) {
    throw new Error('Expected a data channel offer');
  }
  return {type: offer.type, sdp: offer.sdp};
}

async function answerOffer(offer, expiresAt, authorization) {
  const peer = new RTCPeerConnection({
    iceServers: [],
    icePortRange,
    iceAdditionalHostAddresses: [advertisedAddress],
    iceUseIpv6: false,
  });
  peers.add(peer);
  const idleTimer = setTimeout(close, 30_000).unref();
  const expiryTimer = setTimeout(close, expiresAt - Date.now()).unref();
  const exports = createExportSession(async signal => {
    const snapshot = await fetch(javaUrl + '/api/students/export-snapshot', {
      headers: {authorization},
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    if (snapshot.status === 413) throw new Error('Список превышает лимит в 10 000 студентов.');
    if (!snapshot.ok) throw new Error('Java не смогла выдать снимок списка.');
    return snapshot.json();
  });
  const imports = createImportSession(async (path, rows, signal) => {
    const response = await fetch(javaUrl + '/api/students/' + path, {
      method: 'POST',
      headers: {authorization, 'Content-Type': 'application/json'},
      body: JSON.stringify(rows),
      signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    });
    if (response.status === 429) throw new Error('Слишком много запросов. Подожди и повтори импорт.');
    if (!response.ok) throw new Error('Java не обработал пакет. Повтори запрос.');
    const results = await response.json();
    if (!Array.isArray(results) || results.length !== rows.length) {
      throw new Error('Java вернул неполный отчёт по пакету.');
    }
    return results;
  });
  let activeChannel;

  function close() {
    if (!peers.delete(peer)) return;
    clearTimeout(idleTimer);
    clearTimeout(expiryTimer);
    channels.delete(activeChannel);
    exports.close();
    imports.close();
    void peer.close().catch(error => console.error(error));
  }

  peer.connectionStateChange.subscribe(state => {
    if (['closed', 'failed', 'disconnected'].includes(state)) close();
  });
  peer.onDataChannel.subscribe(channel => {
    if (channel.label !== 'lr6-realtime' || activeChannel) {
      channel.close();
      return;
    }
    activeChannel = channel;
    channel.onMessage.subscribe(message => {
      if (Date.now() >= expiresAt) {
        close();
        return;
      }
      void handleMessage(channel, message, exports, imports).catch(close);
    });
    channel.stateChange.subscribe(state => {
      if (state === 'open') {
        clearTimeout(idleTimer);
        channels.add(channel);
      }
      if (state === 'closed') close();
    });
  });

  try {
    await peer.setRemoteDescription(offer);
    await peer.setLocalDescription(await peer.createAnswer());
    const {type, sdp} = peer.localDescription;
    return {type, sdp};
  } catch (error) {
    close();
    throw error;
  }
}

function send(channel, data) {
  if (channel.readyState === 'open') channel.send(JSON.stringify(data));
}

async function handleMessage(channel, message, exports, imports) {
  if (typeof message !== 'string' || message.length > 12_000) return;
  let command;
  try {
    command = JSON.parse(message);
  } catch {
    return;
  }
  if (command?.type === 'ping') {
    send(channel, {type: 'pong'});
    return;
  }
  if (command?.type !== 'request'
      || typeof command.requestId !== 'string' || command.requestId.length > 64) return;
  const {requestId} = command;
  if (typeof command.command === 'string' && command.command.startsWith('csv.import.')) {
    try {
      const result = await imports.run(command);
      send(channel, {type: 'response', requestId, ...result});
    } catch (error) {
      send(channel, {type: 'response', requestId, error: error.message});
    }
    return;
  }
  if (command.command === 'csv.start' || command.command === 'csv.next') {
    try {
      if (channel.bufferedAmount > 131_072) return;
      const result = command.command === 'csv.start' ? await exports.start() : exports.next(command.jobId);
      send(channel, {type: 'response', requestId, ...result});
    } catch (error) {
      send(channel, {type: 'response', requestId, error: error.message});
    }
    return;
  }
  if (command.command !== 'audit.list') return;
  const limit = command.limit ?? 10;
  if (!auditLimits.has(limit)) {
    send(channel, {type: 'response', requestId, error: 'Invalid audit limit'});
    return;
  }
  try {
    for (const batch of auditBatches(await listEvents(limit))) {
      send(channel, {type: 'response', requestId, ...batch});
    }
  } catch {
    send(channel, {type: 'response', requestId, error: 'Audit unavailable'});
  }
}

async function receiveEvent(request, response) {
  const expected = Buffer.from('Bearer ' + eventSecret);
  const provided = Buffer.from(request.headers.authorization ?? '');
  if (!eventSecret || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return respond(response, 401, {error: 'Service authentication required'});
  }
  const eventId = request.headers['x-event-id'];
  let payload;
  try {
    payload = await readJson(request);
    if (typeof eventId !== 'string' || !/^\d{1,19}$/.test(eventId)
        || !['created', 'updated', 'deleted'].includes(payload?.action)) {
      return respond(response, 400, {error: 'Invalid event'});
    }
  } catch {
    return respond(response, 400, {error: 'Invalid event'});
  }
  try {
    if (await saveEvent(eventId, payload)) {
      for (const channel of channels) {
        try {
          send(channel, {type: 'event', eventId, eventType: payload.action});
        } catch {
          channel.close();
        }
      }
    }
    response.writeHead(204).end();
  } catch {
    respond(response, 503, {error: 'Audit unavailable'});
  }
}

const server = createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/healthz') {
    return respond(response, 200, {status: 'ok'});
  }
  if (request.method === 'POST' && request.url === '/internal/student-events') {
    return receiveEvent(request, response);
  }
  if (request.method !== 'POST' || request.url !== '/api/realtime/offer') {
    return respond(response, 404, {error: 'Not found'});
  }
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) {
    return respond(response, 401, {error: 'Authentication required'});
  }
  try {
    const identity = await fetch(javaUrl + '/api/auth/me', {
      headers: {authorization}, signal: AbortSignal.timeout(5000),
    });
    if (!identity.ok) {
      const retryAfter = identity.headers.get('Retry-After');
      if (retryAfter) response.setHeader('Retry-After', retryAfter);
      return respond(response, identity.status, {error: 'Java authentication failed'});
    }
    const user = await identity.json();
    if (user.role !== 'ADMIN') return respond(response, 403, {error: 'Administrator required'});
  } catch {
    return respond(response, 503, {error: 'Java API unavailable'});
  }
  let offer;
  let expiresAt;
  try {
    const claims = JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString('utf8'));
    expiresAt = Math.min(claims.exp * 1000, Date.now() + 15 * 60_000);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      return respond(response, 401, {error: 'Access token expired'});
    }
    offer = await readOffer(request);
  } catch {
    return respond(response, 400, {error: 'Invalid WebRTC offer'});
  }
  if (peers.size >= 16) return respond(response, 503, {error: 'WebRTC capacity reached'});
  try {
    return respond(response, 200, await answerOffer(offer, expiresAt, authorization));
  } catch {
    return respond(response, 422, {error: 'WebRTC negotiation failed'});
  }
});

server.listen(3001, '0.0.0.0');
