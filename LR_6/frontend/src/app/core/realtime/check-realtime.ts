import {HttpClient} from '@angular/common/http';
import {firstValueFrom, timeout} from 'rxjs';

function waitForIce(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      peer.removeEventListener('icegatheringstatechange', onStateChange);
      reject(new Error('ICE gathering timed out'));
    }, 5000);

    function onStateChange() {
      if (peer.iceGatheringState !== 'complete') return;
      window.clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', onStateChange);
      resolve();
    }

    peer.addEventListener('icegatheringstatechange', onStateChange);
  });
}

function exchangePing(channel: RTCDataChannel): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => finish(new Error('DataChannel timed out')), 8000);

    function finish(error?: Error) {
      window.clearTimeout(timer);
      channel.removeEventListener('open', sendPing);
      channel.removeEventListener('message', onMessage);
      channel.removeEventListener('close', onClose);
      if (error) reject(error);
      else resolve();
    }

    function sendPing() {
      try {
        channel.send('{"type":"ping"}');
      } catch {
        finish(new Error('DataChannel send failed'));
      }
    }

    function onMessage(event: MessageEvent) {
      if (event.data === '{"type":"pong"}') finish();
    }

    function onClose() {
      finish(new Error('DataChannel closed'));
    }

    channel.addEventListener('message', onMessage);
    channel.addEventListener('close', onClose);
    if (channel.readyState === 'open') sendPing();
    else channel.addEventListener('open', sendPing, {once: true});
  });
}

export async function connectRealtime(http: HttpClient, signal: AbortSignal) {
  signal.throwIfAborted();
  const peer = new RTCPeerConnection({iceServers: []});
  const cancel = () => peer.close();
  signal.addEventListener('abort', cancel, {once: true});
  try {
    const channel = peer.createDataChannel('lr6-realtime');
    await peer.setLocalDescription(await peer.createOffer());
    await waitForIce(peer);
    const answer = await firstValueFrom(
      http.post<RTCSessionDescriptionInit>('/api/realtime/offer', peer.localDescription).pipe(timeout(15_000)),
    );
    await peer.setRemoteDescription(answer);
    await exchangePing(channel);
    return {peer, channel};
  } catch (error) {
    peer.close();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
