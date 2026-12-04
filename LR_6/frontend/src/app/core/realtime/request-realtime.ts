interface RealtimeResponse {
  type: 'response';
  requestId: string;
  error?: string;
}

export function requestRealtime<T>(
  channel: RTCDataChannel,
  command: {command: string; [key: string]: unknown},
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const timer = window.setTimeout(() => fail('Сервер не ответил на запрос WebRTC.'), 25_000);

    function cleanup() {
      window.clearTimeout(timer);
      channel.removeEventListener('message', onMessage);
      channel.removeEventListener('close', onClose);
      signal.removeEventListener('abort', onClose);
    }

    function fail(message: string) {
      cleanup();
      reject(new Error(message));
    }

    function onClose() {
      fail('Соединение WebRTC прервалось.');
    }

    function onMessage(event: MessageEvent<string>) {
      let response: RealtimeResponse & T;
      try {
        response = JSON.parse(event.data);
      } catch {
        return;
      }
      if (response?.type !== 'response' || response.requestId !== requestId) return;
      if (response.error) {
        fail(response.error);
        return;
      }
      cleanup();
      resolve(response);
    }

    channel.addEventListener('message', onMessage);
    channel.addEventListener('close', onClose, {once: true});
    signal.addEventListener('abort', onClose, {once: true});
    try {
      channel.send(JSON.stringify({...command, type: 'request', requestId}));
    } catch {
      onClose();
    }
  });
}
