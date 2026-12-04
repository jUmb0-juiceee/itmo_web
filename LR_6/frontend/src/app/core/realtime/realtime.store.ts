import {HttpClient} from '@angular/common/http';
import {Injectable, afterNextRender, computed, effect, inject, signal} from '@angular/core';
import {AuthStore} from '../auth/auth.store';
import {StudentsStore} from '../students/students.store';
import {connectRealtime} from './check-realtime';
import {downloadStudentsCsv} from './download-students-csv';

interface AuditEvent {
  eventId: string;
  action: 'created' | 'updated' | 'deleted';
  actor: string;
  occurredAt: string;
  previousIsu: number | null;
  nextIsu: number | null;
}

@Injectable({providedIn: 'root'})
export class RealtimeStore {
  private readonly auth = inject(AuthStore);
  private readonly students = inject(StudentsStore);
  private readonly http = inject(HttpClient);
  private readonly browserReady = signal(false);
  private readonly adminToken = computed(() => {
    const session = this.auth.session();
    return session?.user.role === 'ADMIN' ? session.accessToken : '';
  });
  private readonly connectionAttempt = signal(0);
  private channel?: RTCDataChannel;
  private auditRequest?: {id: string; events: AuditEvent[]};
  private requestTimer?: number;
  private exportController?: AbortController;
  readonly connected = signal(false);
  readonly connectionFailed = signal(false);
  readonly auditLoading = signal(false);
  readonly events = signal<AuditEvent[]>([]);
  readonly auditLimits = [10, 20, 50, 100, 250] as const;
  readonly auditLimit = signal(10);
  readonly auditError = signal('');
  readonly exporting = signal(false);
  readonly exportFeedback = signal('');

  constructor() {
    afterNextRender(() => this.browserReady.set(true));
    effect(onCleanup => {
      if (!this.browserReady()) return;
      if (!this.adminToken()) return;
      this.connectionAttempt();
      this.connectionFailed.set(false);
      const controller = new AbortController();
      let peer: RTCPeerConnection | undefined;
      let retryTimer: number | undefined;

      const connect = async () => {
        try {
          const connection = await connectRealtime(this.http, controller.signal);
          if (controller.signal.aborted) {
            connection.peer.close();
            return;
          }
          peer = connection.peer;
          this.channel = connection.channel;
          this.connected.set(true);
          this.connectionFailed.set(false);
          this.students.invalidateViews();
          connection.channel.addEventListener('message', this.receive);
          this.loadAudit();
          connection.channel.addEventListener('close', () => {
            connection.peer.close();
            if (!controller.signal.aborted) {
              this.clearConnection();
              this.connectionFailed.set(true);
              retryTimer = window.setTimeout(connect, 3000);
            }
          }, {once: true});
        } catch {
          if (!controller.signal.aborted) {
            this.connectionFailed.set(true);
            retryTimer = window.setTimeout(connect, 5000);
          }
        }
      };

      void connect();
      onCleanup(() => {
        controller.abort();
        window.clearTimeout(retryTimer);
        peer?.close();
        this.clearConnection();
      });
    });
  }

  retryConnection(): void {
    this.connectionAttempt.update(attempt => attempt + 1);
  }

  importChannel(): RTCDataChannel {
    if (this.channel?.readyState !== 'open') throw new Error('Дождись подключения WebRTC.');
    return this.channel;
  }

  async exportStudents(): Promise<void> {
    if (this.channel?.readyState !== 'open' || this.exporting()) return;
    const controller = new AbortController();
    this.exportController = controller;
    this.exporting.set(true);
    this.exportFeedback.set('Готовим снимок списка…');
    try {
      await downloadStudentsCsv(this.channel, controller.signal, (completed, total) => {
        this.exportFeedback.set(`Передано ${completed} из ${total} записей.`);
      });
      this.exportFeedback.set('CSV готов к скачиванию.');
    } catch (error) {
      this.exportFeedback.set(error instanceof Error ? error.message : 'Экспорт не удался.');
    } finally {
      this.exportController = undefined;
      this.exporting.set(false);
    }
  }

  setAuditLimit(limit: number): void {
    if (limit === this.auditLimit()) return;
    this.auditLimit.set(limit);
    this.events.set([]);
    this.loadAudit();
  }

  private loadAudit(): void {
    if (this.channel?.readyState !== 'open') return;
    this.auditError.set('');
    this.auditLoading.set(true);
    const requestId = crypto.randomUUID();
    this.auditRequest = {id: requestId, events: []};
    this.channel.send(JSON.stringify({type: 'request', command: 'audit.list', requestId, limit: this.auditLimit()}));
    window.clearTimeout(this.requestTimer);
    this.requestTimer = window.setTimeout(() => {
      if (this.auditRequest?.id === requestId) {
        this.auditRequest = undefined;
        this.auditLoading.set(false);
        this.auditError.set('Журнал не ответил. Измени количество записей, чтобы повторить запрос.');
      }
    }, 5000);
  }

  private readonly receive = (message: MessageEvent<string>): void => {
    let data;
    try {
      data = JSON.parse(message.data);
    } catch {
      return;
    }
    if (data?.type === 'event') {
      this.students.invalidateViews();
      this.loadAudit();
    } else if (data?.type === 'response' && this.auditRequest && data.requestId === this.auditRequest.id) {
      if (!Array.isArray(data.events)) {
        this.finishAuditRequest();
        this.auditError.set('Не удалось загрузить журнал.');
        return;
      }
      this.auditRequest.events.push(...data.events);
      if (data.done) {
        this.events.set(this.auditRequest.events);
        this.finishAuditRequest();
      }
    }
  };

  private finishAuditRequest(): void {
    this.auditRequest = undefined;
    window.clearTimeout(this.requestTimer);
    this.auditLoading.set(false);
  }

  private clearConnection(): void {
    this.exportController?.abort();
    this.channel = undefined;
    this.finishAuditRequest();
    this.connected.set(false);
    this.auditError.set('');
    this.events.set([]);
  }
}
